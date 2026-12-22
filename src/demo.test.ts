import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { DEMO_SPECIALISTS, DEMO_TOOL_NAMES } from "./demo.js";

const DIST_CLI = resolve(new URL("..", import.meta.url).pathname, "dist", "cli.js");

function startDemoClient() {
  const child = spawn("node", [DIST_CLI, "--demo"], { stdio: ["pipe", "pipe", "pipe"] });
  const responses = new Map<number, Record<string, unknown>>();
  let stdoutBuf = "";
  let stderrBuf = "";
  let nextId = 1;

  child.stdout.on("data", (chunk: Buffer) => {
    stdoutBuf += chunk.toString("utf8");
    const lines = stdoutBuf.split(/\r?\n/);
    stdoutBuf = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.trim()) continue;
      const parsed = JSON.parse(line) as Record<string, unknown>;
      if (typeof parsed.id === "number") {
        responses.set(parsed.id, parsed);
      }
    }
  });
  child.stderr.on("data", (chunk: Buffer) => {
    stderrBuf += chunk.toString("utf8");
  });

  const send = async (method: string, params: Record<string, unknown> = {}) => {
    const id = nextId++;
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    const deadline = Date.now() + 8_000;
    while (!responses.has(id)) {
      if (Date.now() > deadline) {
        throw new Error(`Timed out waiting for id=${id} (${method}); stderr=${stderrBuf}`);
      }
      await new Promise((r) => setTimeout(r, 15));
    }
    return responses.get(id)!;
  };

  const notify = (method: string, params?: Record<string, unknown>) => {
    child.stdin.write(
      `${JSON.stringify({ jsonrpc: "2.0", method, ...(params ? { params } : {}) })}\n`,
    );
  };

  const callTool = async (name: string, args: Record<string, unknown> = {}) => {
    const res = await send("tools/call", { name, arguments: args });
    return res.result as {
      isError?: boolean;
      structuredContent?: Record<string, unknown>;
      content?: Array<{ type: string; text: string }>;
    };
  };

  const close = async () => {
    child.stdin.end();
    return new Promise<number | null>((resolveExit) => {
      child.on("close", resolveExit);
    });
  };

  return { send, notify, callTool, close };
}

describe("specialists-mcp --demo sandbox (all 12 Hub tools)", () => {
  it("exposes 3 HK specialists and runs all 12 tools end-to-end", async () => {
    expect(DEMO_SPECIALISTS.map((s) => s.role_id)).toEqual([
      "quotation",
      "meeting-scribe",
      "digital-marketer",
    ]);

    const client = startDemoClient();
    try {
      await client.send("initialize", {
        protocolVersion: "2025-11-25",
        capabilities: {},
        clientInfo: { name: "demo-test", version: "1.0.0" },
      });
      client.notify("notifications/initialized");

      const listToolsResp = await client.send("tools/list");
      const registeredNames = (
        (listToolsResp.result as { tools?: Array<{ name: string }> })?.tools ?? []
      )
        .map((t) => t.name)
        .sort();
      expect(registeredNames).toEqual([...DEMO_TOOL_NAMES].sort());

      // 1. list_specialists
      const listed = await client.callTool("list_specialists");
      expect(listed.structuredContent?.ok).toBe(true);
      expect(listed.structuredContent?.specialists as unknown[]).toHaveLength(3);

      // Filter by category
      const opsOnly = await client.callTool("list_specialists", { category: "operations" });
      expect(opsOnly.structuredContent?.specialists as Array<{ role_id: string }>).toEqual([
        expect.objectContaining({ role_id: "quotation" }),
      ]);

      // 2. list_my_agents
      const myAgents = await client.callTool("list_my_agents");
      expect(myAgents.structuredContent?.agents as unknown[]).toHaveLength(3);

      // 3. hire_specialist
      const hireRes = await client.callTool("hire_specialist", {
        role_id: "quotation",
        pricing_mode: "free_hire",
      });
      expect(hireRes.structuredContent?.ok).toBe(true);
      expect(
        (hireRes.structuredContent?.entitlement as { status: string }).status,
      ).toBe("active");

      // 4. call_specialist
      const runRes = await client.callTool("call_specialist", {
        role_id: "quotation",
        message: "Wan Chai office acoustic panel fit-out",
      });
      expect(runRes.structuredContent?.status).toBe("completed");
      expect(String(runRes.structuredContent?.reply)).toContain("HK$");
      const runId = String(runRes.structuredContent?.run_id);

      const missingRun = await client.callTool("call_specialist", {
        role_id: "nonexistent",
        message: "hello",
      });
      expect(missingRun.isError).toBe(true);
      expect(missingRun.structuredContent?.code).toBe("specialist_not_found");

      // 5. get_run_status
      const statusRes = await client.callTool("get_run_status", { run_id: runId });
      expect(statusRes.structuredContent?.run_id).toBe(runId);
      expect(statusRes.structuredContent?.status).toBe("completed");

      const unknownRun = await client.callTool("get_run_status", { run_id: "run_missing" });
      expect(unknownRun.isError).toBe(true);
      expect(unknownRun.structuredContent?.code).toBe("run_not_found");

      // 6. list_skills
      const skillsRes = await client.callTool("list_skills", {
        role_id: "meeting-scribe",
      });
      expect(skillsRes.structuredContent?.skills as unknown[]).toHaveLength(2);

      // 7. memory_recall (pre-seeded)
      const initialMem = await client.callTool("memory_recall", { role_id: "quotation" });
      expect(initialMem.structuredContent?.memories as unknown[]).toHaveLength(1);

      // 8. memory_store
      const storedMem = await client.callTool("memory_store", {
        role_id: "quotation",
        memory_key: "default_deposit",
        memory_value: "50% deposit upon PO acceptance.",
        importance: 95,
      });
      expect(storedMem.structuredContent?.ok).toBe(true);

      const recalledAfterStore = await client.callTool("memory_recall", {
        role_id: "quotation",
        query: "deposit",
      });
      expect(
        recalledAfterStore.structuredContent?.memories as Array<{ memory_key: string }>,
      ).toEqual([expect.objectContaining({ memory_key: "default_deposit" })]);

      // 9. memory_delete
      const deletedMem = await client.callTool("memory_delete", {
        role_id: "quotation",
        memory_key: "default_deposit",
      });
      expect(deletedMem.structuredContent?.deleted).toBe(true);

      const afterDelete = await client.callTool("memory_recall", {
        role_id: "quotation",
        query: "deposit",
      });
      expect(afterDelete.structuredContent?.memories as unknown[]).toHaveLength(0);

      // 10. list_schedules (pre-seeded)
      const initialSchedules = await client.callTool("list_schedules");
      expect(initialSchedules.structuredContent?.schedules as unknown[]).toHaveLength(1);

      // 11. create_schedule
      const createdSchedule = await client.callTool("create_schedule", {
        role_id: "digital-marketer",
        title: "Monday ad spend check",
        prompt: "Review HK Meta & Google Search CPL vs target.",
        kind: "autonomous_run",
        schedule_spec: "0 9 * * 1",
        delivery_channel: "email",
      });
      const schId = (createdSchedule.structuredContent?.schedule as { schedule_id: string })
        .schedule_id;
      expect(schId).toMatch(/^sch_demo_/);

      // 12. update_schedule (pause -> edit -> resume -> delete)
      const paused = await client.callTool("update_schedule", {
        role_id: "digital-marketer",
        schedule_id: schId,
        action: "pause",
      });
      expect((paused.structuredContent?.schedule as { status: string }).status).toBe("paused");

      const edited = await client.callTool("update_schedule", {
        role_id: "digital-marketer",
        schedule_id: schId,
        action: "edit",
        title: "Tuesday ad spend check",
      });
      expect((edited.structuredContent?.schedule as { title: string }).title).toBe(
        "Tuesday ad spend check",
      );

      const resumed = await client.callTool("update_schedule", {
        role_id: "digital-marketer",
        schedule_id: schId,
        action: "resume",
      });
      expect((resumed.structuredContent?.schedule as { status: string }).status).toBe("active");

      const removed = await client.callTool("update_schedule", {
        role_id: "digital-marketer",
        schedule_id: schId,
        action: "delete",
      });
      expect(removed.structuredContent?.deleted).toBe(true);
    } finally {
      const exitCode = await client.close();
      expect(exitCode).toBe(0);
    }
  });
});
