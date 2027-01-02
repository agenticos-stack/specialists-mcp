import { serveStdio, type StdioServerHandle } from "@modelcontextprotocol/server/stdio";
import { randomUUID } from "node:crypto";
import { createSpecialistsDemoMcpServer } from "./demo.js";
import type { ResolvedAuth } from "./oauth.js";

export type DemoStdioOptions = {
  version?: string | undefined;
};

/** Start the local zero-signup `--demo` Specialists Hub MCP server over stdio. */
export function startSpecialistsMcpDemoStdio(options?: DemoStdioOptions): StdioServerHandle {
  return serveStdio(() =>
    createSpecialistsDemoMcpServer({
      version: options?.version ?? "1.4.0",
    }),
  );
}

export type RemoteStdioBridgeOptions = {
  url: string;
  token?: string | undefined;
  authProvider?: (() => Promise<ResolvedAuth | undefined>) | undefined;
  refreshTokenProvider?: (() => Promise<string | undefined>) | undefined;
  fetchFn?: typeof fetch | undefined;
  writeLineFn?: ((line: string) => void) | undefined;
};

function jsonRpcError(id: string | number | null, code: number, message: string, data?: unknown) {
  return {
    jsonrpc: "2.0",
    id,
    error: {
      code,
      message,
      ...(data === undefined ? {} : { data }),
    },
  };
}

async function emitStreamableHttpResponse(
  response: Response,
  requestId: string | number | null,
  writeJsonLine: (payload: unknown) => void,
): Promise<void> {
  const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
  if (contentType.includes("text/event-stream") && response.body) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let dataLines: string[] = [];
    const flushEvent = () => {
      if (dataLines.length === 0) return;
      const raw = dataLines.join("\n").trim();
      dataLines = [];
      if (!raw || raw === "[DONE]") return;
      try {
        writeJsonLine(JSON.parse(raw));
      } catch {
        // Ignore non-JSON SSE comments or keepalives.
      }
    };
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      buffer += decoder.decode(chunk.value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        if (line === "") flushEvent();
        else if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
      }
    }
    buffer += decoder.decode();
    if (buffer.startsWith("data:")) dataLines.push(buffer.slice(5).trimStart());
    flushEvent();
    return;
  }

  const text = (await response.text()).trim();
  if (!text) return;
  try {
    const parsed: unknown = JSON.parse(text);
    if (Array.isArray(parsed)) {
      for (const item of parsed) writeJsonLine(item);
    } else {
      writeJsonLine(parsed);
    }
  } catch {
    if (requestId !== null) {
      writeJsonLine(jsonRpcError(requestId, -32603, "Invalid JSON from remote MCP endpoint"));
    }
  }
}

/**
 * Bridge line-delimited JSON-RPC over stdin/stdout to a remote Streamable HTTP
 * AgenticOS Specialists MCP endpoint (`https://mcp.agenticos.hk/specialists`,
 * `https://mcp.agenticos.hk/r/<roleId>`, or `https://mcp.agenticos.hk/author`).
 *
 * Supports:
 * - OAuth 2.1 Bearer tokens with auto-refresh before expiry and one retry on HTTP 401
 * - `AGENTICOS_API_KEY` (`aosk_...`) static Bearer tokens
 */
export function startSpecialistsMcpRemoteStdio(options: RemoteStdioBridgeOptions): {
  forwardLine(rawLine: string): Promise<void>;
  close(): void;
} {
  const fetchImpl = options.fetchFn ?? fetch;
  const writeLine = options.writeLineFn ?? ((line: string) => process.stdout.write(`${line}\n`));
  const writeJsonLine = (payload: unknown) => writeLine(JSON.stringify(payload));

  let sessionId: string | null = null;
  let buffer = "";
  let inFlight: Promise<void> = Promise.resolve();
  let singleRoleServer = false;
  let recoverableTools = new Set<string>();
  const activeRuns = new Map<string | number, AbortController>();
  const pendingCancellations = new Set<string | number>();
  const queuedRequests = new Set<string | number>();

  const sendRequest = async (body: string, token: string, signal?: AbortSignal): Promise<Response> => {
    const headers: Record<string, string> = {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${token}`,
    };
    if (sessionId) headers["mcp-session-id"] = sessionId;
    return fetchImpl(options.url, {
      method: "POST",
      headers,
      body,
      ...(signal ? { signal } : {}),
    });
  };

  const recoverableCall = async (
    message: Record<string, unknown>,
    params: Record<string, unknown>,
    args: Record<string, unknown>,
    id: string | number,
    initialToken: string,
    source: ResolvedAuth["source"],
    cancelled: AbortSignal,
  ) => {
    const key = typeof args.idempotency_key === "string" ? args.idempotency_key : randomUUID();
    const requestedWait = typeof args.wait_seconds === "number" ? args.wait_seconds : 25;
    const body = JSON.stringify({
      ...message,
      params: { ...params, arguments: { ...args, idempotency_key: key, wait_seconds: Math.min(requestedWait, 0.1) } },
    });
    const deadline = Date.now() + requestedWait * 1000;
    let token = initialToken;

    const exchange = async (payload: string, timeoutMs: number) => {
      const signal = AbortSignal.any([cancelled, AbortSignal.timeout(Math.max(1, timeoutMs))]);
      const response = await sendRequest(payload, token, signal);
      const returnedSession = response.headers.get("mcp-session-id");
      if (returnedSession) sessionId = returnedSession;
      if (!response.ok || response.status === 202 || response.status === 204) {
        return { response, reply: undefined as Record<string, unknown> | undefined };
      }
      let reply: Record<string, unknown> | undefined;
      await emitStreamableHttpResponse(response, id, (value) => {
        if (value && typeof value === "object" && !Array.isArray(value)) {
          const rpc = value as Record<string, unknown>;
          if (rpc.id === id && ("result" in rpc || "error" in rpc)) {
            reply = rpc;
            return;
          }
        }
        writeJsonLine(value);
      });
      if (reply && (reply.error as Record<string, unknown> | undefined)?.message === "Invalid JSON from remote MCP endpoint") {
        reply = undefined;
      }
      return { response, reply };
    };

    let receipt: Record<string, unknown> | undefined;
    let lastError = "The remote response was interrupted.";
    for (let attempt = 0; attempt < 2 && !cancelled.aborted; attempt++) {
      try {
        let received = await exchange(body, 8_000);
        if (received.response.status === 401 && attempt === 0 && source === "oauth" && options.refreshTokenProvider) {
          // A refresh is only safe before a request is accepted; pin the returned token
          // for every subsequent recovery and status call.
          const refreshed = await options.refreshTokenProvider();
          if (refreshed) {
            token = refreshed;
            received = await exchange(body, 8_000);
          }
        }
        if (!received.response.ok) {
          const detail = await received.response.text().catch(() => "");
          writeJsonLine(jsonRpcError(id, -32001, `Remote MCP HTTP ${received.response.status}`, {
            ...(received.response.headers.get("www-authenticate")
              ? { www_authenticate: received.response.headers.get("www-authenticate") } : {}),
            ...(detail ? { body: detail.slice(0, 500) } : {}),
          }));
          return;
        }
        receipt = received.reply;
        if (receipt) break;
      } catch (error) {
        lastError = error instanceof Error ? error.message : String(error);
      }
    }
    if (cancelled.aborted) return;
    if (!receipt) {
      writeJsonLine(jsonRpcError(id, -32603, "Specialist run outcome is unknown; do not start a new run.", {
        idempotency_key: key,
        detail: lastError,
      }));
      return;
    }

    const runData = (rpc: Record<string, unknown>): Record<string, unknown> | undefined => {
      const result = rpc.result as Record<string, unknown> | undefined;
      if (result?.isError || !Array.isArray(result?.content)) return undefined;
      for (const content of result.content) {
        if (!content || typeof content !== "object") continue;
        const part = content as Record<string, unknown>;
        if (part.type !== "text" || typeof part.text !== "string") continue;
        try {
          const data: unknown = JSON.parse(part.text);
          if (data && typeof data === "object" && !Array.isArray(data)) return data as Record<string, unknown>;
        } catch { /* Other content is not a run receipt. */ }
      }
      return undefined;
    };
    let data = runData(receipt);
    while (requestedWait > 0.1 && data?.status === "running" && typeof data.run_id === "string" && Date.now() < deadline && !cancelled.aborted) {
      const delay = Math.min(1000, deadline - Date.now());
      if (delay <= 0) break;
      try {
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(done, delay);
          function done() { cancelled.removeEventListener("abort", abort); resolve(); }
          function abort() { clearTimeout(timer); reject(new Error("Cancelled")); }
          cancelled.addEventListener("abort", abort, { once: true });
          if (cancelled.aborted) abort();
        });
        if (Date.now() >= deadline) break;
        const statusRequest = JSON.stringify({
          jsonrpc: "2.0", id, method: "tools/call",
          params: { name: "get_run_status", arguments: { run_id: data.run_id } },
        });
        const status = await exchange(statusRequest, Math.min(8_000, deadline - Date.now()));
        if (!status.response.ok || !status.reply || !runData(status.reply)) break;
        receipt = status.reply;
        data = runData(receipt);
      } catch {
        break;
      }
    }
    if (!cancelled.aborted) writeJsonLine(receipt);
  };

  const forwardLine = async (rawLine: string) => {
    const trimmed = rawLine.trim();
    if (!trimmed) return;
    let message: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        writeJsonLine(jsonRpcError(null, -32600, "Invalid JSON-RPC request"));
        return;
      }
      message = parsed as Record<string, unknown>;
    } catch {
      writeJsonLine(jsonRpcError(null, -32700, "Parse error"));
      return;
    }

    const requestId =
      typeof message.id === "string" || typeof message.id === "number" ? message.id : null;
    if (message.method === "notifications/cancelled" && message.params && typeof message.params === "object") {
      const cancelledId = (message.params as Record<string, unknown>).requestId;
      if (typeof cancelledId === "string" || typeof cancelledId === "number") {
        activeRuns.get(cancelledId)?.abort();
      }
    }

    const resolvedAuth: ResolvedAuth | undefined = options.token
      ? { token: options.token, source: "api_key" }
      : options.authProvider
        ? await options.authProvider()
        : undefined;

    if (!resolvedAuth) {
      if (requestId !== null) {
        writeJsonLine(
          jsonRpcError(
            requestId,
            -32001,
            `Not authenticated for ${options.url}. Run \`npx @agenticos-stack/specialists-mcp login\`, set AGENTICOS_API_KEY (aosk_...), or pass --demo for the local no-auth sandbox.`,
          ),
        );
      }
      return;
    }

    const params = message.params && typeof message.params === "object" && !Array.isArray(message.params)
      ? message.params as Record<string, unknown> : undefined;
    const args = params?.arguments && typeof params.arguments === "object" && !Array.isArray(params.arguments)
      ? params.arguments as Record<string, unknown> : undefined;
    const name = params?.name;
    const eligible = requestId !== null && message.method === "tools/call" &&
      typeof name === "string" && recoverableTools.has(name) && args !== undefined &&
      (args.idempotency_key === undefined || typeof args.idempotency_key === "string") &&
      (args.wait_seconds === undefined || (typeof args.wait_seconds === "number" &&
        args.wait_seconds >= 0.01 && args.wait_seconds <= 55));
    const cancelledWhileQueued = requestId !== null && pendingCancellations.delete(requestId);
    if (requestId !== null) queuedRequests.delete(requestId);
    if (eligible) {
      if (cancelledWhileQueued) return;
      const controller = new AbortController();
      activeRuns.set(requestId, controller);
      try {
        await recoverableCall(message, params!, args!, requestId, resolvedAuth.token, resolvedAuth.source, controller.signal);
      } finally {
        activeRuns.delete(requestId);
      }
      return;
    }

    let response: Response;
    try {
      response = await sendRequest(trimmed, resolvedAuth.token);
      if (
        response.status === 401 &&
        resolvedAuth.source === "oauth" &&
        options.refreshTokenProvider
      ) {
        const refreshedToken = await options.refreshTokenProvider();
        if (refreshedToken) {
          response = await sendRequest(trimmed, refreshedToken);
        }
      }
    } catch (error) {
      if (requestId !== null) {
        writeJsonLine(
          jsonRpcError(
            requestId,
            -32603,
            `Remote MCP request failed: ${error instanceof Error ? error.message : String(error)}`,
          ),
        );
      }
      return;
    }

    const returnedSession = response.headers.get("mcp-session-id");
    if (returnedSession) sessionId = returnedSession;

    if (response.status === 202 || response.status === 204) return;

    if (!response.ok) {
      const wwwAuth = response.headers.get("www-authenticate");
      const detail = await response.text().catch(() => "");
      if (requestId !== null) {
        writeJsonLine(
          jsonRpcError(requestId, -32001, `Remote MCP HTTP ${response.status}`, {
            ...(wwwAuth ? { www_authenticate: wwwAuth } : {}),
            ...(detail ? { body: detail.slice(0, 500) } : {}),
          }),
        );
      }
      return;
    }

    await emitStreamableHttpResponse(response, requestId, (payload) => {
      if (payload && typeof payload === "object" && !Array.isArray(payload)) {
        const rpc = payload as Record<string, unknown>;
        const result = rpc.result as Record<string, unknown> | undefined;
        if (rpc.id === requestId && message.method === "initialize") {
          const server = result?.serverInfo as Record<string, unknown> | undefined;
          singleRoleServer = typeof server?.name === "string" && server.name.startsWith("agenticos-specialist-");
          recoverableTools.clear();
        }
        if (rpc.id === requestId && message.method === "tools/list" && singleRoleServer && Array.isArray(result?.tools)) {
          for (const item of result.tools) {
            if (!item || typeof item !== "object") continue;
            const tool = item as Record<string, unknown>;
            const schema = tool.inputSchema as Record<string, unknown> | undefined;
            const properties = schema?.properties as Record<string, unknown> | undefined;
            if ((tool.name === "ask" || tool.name === "run_task") && properties?.idempotency_key && properties?.wait_seconds) {
              recoverableTools.add(tool.name);
            }
            if (tool.name === "get_run_status") recoverableTools.add("get_run_status");
          }
          if (!recoverableTools.has("get_run_status")) recoverableTools.clear();
          recoverableTools.delete("get_run_status");
        }
      }
      writeJsonLine(payload);
    });
  };

  const utf8Decoder = new TextDecoder();
  const onData = (chunk: Uint8Array | string) => {
    buffer += typeof chunk === "string" ? chunk : utf8Decoder.decode(chunk, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      try {
        const notification = JSON.parse(line) as { id?: string | number; method?: string; params?: { requestId?: string | number } };
        if (notification.method === "notifications/cancelled" && notification.params?.requestId !== undefined) {
          const running = activeRuns.get(notification.params.requestId);
          if (running) running.abort();
          else if (queuedRequests.has(notification.params.requestId)) pendingCancellations.add(notification.params.requestId);
          void forwardLine(line);
          continue;
        }
        if (typeof notification.id === "string" || typeof notification.id === "number") queuedRequests.add(notification.id);
      } catch {
        // Invalid input is reported by forwardLine in order.
      }
      inFlight = inFlight.then(() => forwardLine(line));
    }
  };

  const onEnd = () => {
    if (buffer.trim()) {
      const trailing = buffer;
      buffer = "";
      inFlight = inFlight.then(() => forwardLine(trailing));
    }
  };

  process.stdin.on("data", onData);
  process.stdin.on("end", onEnd);
  process.stdin.resume();

  return {
    forwardLine,
    close() {
      for (const controller of activeRuns.values()) controller.abort();
      pendingCancellations.clear();
      queuedRequests.clear();
      process.stdin.off("data", onData);
      process.stdin.off("end", onEnd);
    },
  };
}
