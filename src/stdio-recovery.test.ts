import { describe, expect, it, vi } from "vitest";
import { startSpecialistsMcpRemoteStdio } from "./stdio.js";

type Rpc = { id?: number; method: string; params?: { name?: string; arguments?: Record<string, unknown>; requestId?: number } };
const response = (id: number, result: unknown, sse = false) => new Response(
  sse ? `data: ${JSON.stringify({ jsonrpc: "2.0", id, result })}\n\n` : JSON.stringify({ jsonrpc: "2.0", id, result }),
  { headers: { "content-type": sse ? "text/event-stream" : "application/json" } },
);
const toolResult = (data: unknown) => ({ content: [{ type: "text", text: JSON.stringify(data) }] });
const catalog = { tools: [
  ...["ask", "run_task"].map((name) => ({ name, inputSchema: { properties: { idempotency_key: {}, wait_seconds: {} } } })),
  { name: "get_run_status" },
] };

function setup(handler: (rpc: Rpc, init: RequestInit) => Promise<Response> | Response, server = "agenticos-specialist-growth") {
  const output: Array<{ result: { content: Array<{ text: string }> }; error: { message: string; data: { idempotency_key: string } } }> = [];
  const fetchFn = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    const rpc = JSON.parse(String(init!.body)) as Rpc;
    if (rpc.method === "initialize") return response(rpc.id!, { serverInfo: { name: server } });
    if (rpc.method === "tools/list") return response(rpc.id!, catalog);
    return handler(rpc, init!);
  });
  const bridge = startSpecialistsMcpRemoteStdio({ url: "https://example.test/r/growth", token: "secret", fetchFn: fetchFn as typeof fetch, writeLineFn: (line) => output.push(JSON.parse(line)) });
  const call = (rpc: Rpc) => bridge.forwardLine(JSON.stringify(rpc));
  const discover = async () => { await call({ id: 1, method: "initialize" }); await call({ id: 2, method: "tools/list" }); output.length = 0; };
  return { bridge, call, discover, output, fetchFn };
}

describe("single-role bridge recovery", () => {
  it.each(["ask", "run_task"])("recovers an interrupted %s with one key and returns the full status", async (name) => {
    const seen: Rpc[] = [];
    const text = "full answer ".repeat(200);
    const t = setup((rpc) => {
      seen.push(rpc);
      if (seen.length === 1) throw new Error("connection reset");
      if (rpc.params?.name === name) return response(rpc.id!, toolResult({ status: "running", run_id: "run_1" }), true);
      return response(rpc.id!, toolResult({ status: "done", run_id: "run_1", result_summary: text.slice(0, 1000), text }));
    });
    try {
      await t.discover();
      await t.call({ id: 3, method: "tools/call", params: { name, arguments: { [name === "ask" ? "message" : "task"]: "hello", wait_seconds: 2 } } });
      expect(seen.map((r) => r.params?.name)).toEqual([name, name, "get_run_status"]);
      expect(seen[0]!.params!.arguments!.idempotency_key).toEqual(seen[1]!.params!.arguments!.idempotency_key);
      expect(seen[0]!.params!.arguments!.wait_seconds).toBe(0.1);
      expect(JSON.parse(t.output[0]!.result.content[0]!.text).text).toBe(text);
    } finally { t.bridge.close(); }
  });

  it("recovers when an SSE response body breaks before its receipt", async () => {
    const seen: Rpc[] = [];
    const t = setup((rpc) => {
      seen.push(rpc);
      if (seen.length === 1) {
        return new Response(new ReadableStream({ start(controller) { controller.error(new Error("stream broken")); } }), {
          headers: { "content-type": "text/event-stream" },
        });
      }
      return response(rpc.id!, toolResult({ status: "running", run_id: "r" }), true);
    });
    try {
      await t.discover();
      await t.call({ id: 3, method: "tools/call", params: { name: "ask", arguments: { message: "hi", wait_seconds: 0.01 } } });
      expect(seen).toHaveLength(2);
      expect(seen[0]!.params!.arguments!.idempotency_key).toBe(seen[1]!.params!.arguments!.idempotency_key);
      expect(JSON.parse(t.output[0]!.result.content[0]!.text).run_id).toBe("r");
    } finally { t.bridge.close(); }
  });

  it("returns an explicit unknown outcome and the original key after bounded failures", async () => {
    const t = setup(() => { throw new Error("offline"); });
    try {
      await t.discover();
      await t.call({ id: 3, method: "tools/call", params: { name: "ask", arguments: { message: "hi", idempotency_key: "my-key" } } });
      expect(t.fetchFn).toHaveBeenCalledTimes(4);
      expect(t.output[0]!.error.data.idempotency_key).toBe("my-key");
      expect(t.output[0]!.error.message).toContain("unknown");
    } finally { t.bridge.close(); }
  });

  it("keeps short asynchronous waits and returns the server receipt", async () => {
    const t = setup((rpc) => response(rpc.id!, toolResult({ status: "running", run_id: "r" })));
    try {
      await t.discover();
      await t.call({ id: 3, method: "tools/call", params: { name: "ask", arguments: { message: "hi", wait_seconds: 0.01 } } });
      expect(t.fetchFn).toHaveBeenCalledTimes(3);
      expect(JSON.parse(t.output[0]!.result.content[0]!.text).run_id).toBe("r");
    } finally { t.bridge.close(); }
  });

  it("does not rewrite or retry an unsupported server", async () => {
    const seen: Rpc[] = [];
    const t = setup((rpc) => { seen.push(rpc); throw new Error("offline"); }, "another-server");
    try {
      await t.discover();
      await t.call({ id: 3, method: "tools/call", params: { name: "ask", arguments: { message: "hi" } } });
      expect(seen).toHaveLength(1);
      expect(seen[0]!.params!.arguments).toEqual({ message: "hi" });
    } finally { t.bridge.close(); }
  });

  it("returns the running receipt if status access fails without resubmitting", async () => {
    const names: string[] = [];
    const t = setup((rpc) => {
      names.push(rpc.params!.name!);
      if (rpc.params!.name === "get_run_status") return new Response("forbidden", { status: 403 });
      return response(rpc.id!, toolResult({ status: "running", run_id: "r" }));
    });
    try {
      await t.discover();
      await t.call({ id: 3, method: "tools/call", params: { name: "ask", arguments: { message: "hi", wait_seconds: 2 } } });
      expect(names).toEqual(["ask", "get_run_status"]);
      expect(JSON.parse(t.output[0]!.result.content[0]!.text).run_id).toBe("r");
    } finally { t.bridge.close(); }
  });

  it("does not replay a server-side error or reuse generated keys across invocations", async () => {
    const keys: unknown[] = [];
    const t = setup((rpc) => {
      keys.push(rpc.params!.arguments!.idempotency_key);
      return new Response("denied", { status: 403 });
    });
    try {
      await t.discover();
      for (const id of [3, 4]) await t.call({ id, method: "tools/call", params: { name: "ask", arguments: { message: "hi" } } });
      expect(keys).toHaveLength(2);
      expect(keys[0]).not.toBe(keys[1]);
      expect(t.output[0]!.error.message).toContain("403");
    } finally { t.bridge.close(); }
  });

  it("does not retry after explicit cancellation", async () => {
    const t = setup((rpc, init) => {
      if (rpc.method === "notifications/cancelled") return new Response(null, { status: 202 });
      return new Promise<Response>((_resolve, reject) => {
        init.signal!.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
      });
    });
    try {
      await t.discover();
      const running = t.call({ id: 3, method: "tools/call", params: { name: "ask", arguments: { message: "hi" } } });
      await Promise.resolve();
      await t.call({ method: "notifications/cancelled", params: { requestId: 3 } });
      await running;
      expect(t.fetchFn).toHaveBeenCalledTimes(4);
      expect(t.output).toEqual([]);
    } finally { t.bridge.close(); }
  });
});
