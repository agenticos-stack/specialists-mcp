import { serveStdio, type StdioServerHandle } from "@modelcontextprotocol/server/stdio";
import { createSpecialistsDemoMcpServer } from "./demo.js";
import type { ResolvedAuth } from "./oauth.js";

export type DemoStdioOptions = {
  version?: string | undefined;
};

/** Start the local zero-signup `--demo` Specialists Hub MCP server over stdio. */
export function startSpecialistsMcpDemoStdio(options?: DemoStdioOptions): StdioServerHandle {
  return serveStdio(() =>
    createSpecialistsDemoMcpServer({
      version: options?.version ?? "1.2.0",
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

  const sendRequest = async (body: string, token: string): Promise<Response> => {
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
    });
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

    await emitStreamableHttpResponse(response, requestId, writeJsonLine);
  };

  const utf8Decoder = new TextDecoder();
  const onData = (chunk: Uint8Array | string) => {
    buffer += typeof chunk === "string" ? chunk : utf8Decoder.decode(chunk, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? "";
    for (const line of lines) {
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
      process.stdin.off("data", onData);
      process.stdin.off("end", onEnd);
    },
  };
}
