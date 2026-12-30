import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  DEMO_HUB_SKILL_URI,
  DEMO_HUB_WORKFLOW_REF,
  DEMO_MCP_INSTRUCTIONS,
  DEMO_PROMPT_NAMES,
  DEMO_SPECIALISTS,
  DEMO_TOOL_NAMES,
} from "./demo.js";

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

describe("specialists-mcp --demo sandbox (all 13 Hub tools + 4-layer Skills over MCP)", () => {
  it("exposes 3 HK specialists, all 13 tools, and full 4-layer Skills over MCP end-to-end", async () => {
    expect(DEMO_SPECIALISTS.map((s) => s.role_id)).toEqual([
      "quotation",
      "meeting-scribe",
      "digital-marketer",
    ]);

    const client = startDemoClient();
    try {
      // Layer 1: McpServer({ instructions }) returned on initialize
      const initResp = await client.send("initialize", {
        protocolVersion: "2025-11-25",
        capabilities: {
          extensions: {
            "io.modelcontextprotocol/skills": {},
          },
        },
        clientInfo: { name: "demo-test", version: "1.0.0" },
      });
      const initResult = initResp.result as {
        instructions?: string;
        capabilities?: Record<string, unknown>;
      };
      expect(initResult.instructions).toBe(DEMO_MCP_INSTRUCTIONS);
      expect(initResult.instructions).toContain("list_skills");
      expect(initResult.instructions).toContain("get_skill");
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

      // 6. Layer 2a: metadata-only list_skills (with and without role_id)
      const allSkillsRes = await client.callTool("list_skills");
      const allSkills = allSkillsRes.structuredContent?.skills as Array<Record<string, unknown>>;
      expect(allSkills.length).toBe(7); // 1 platform guide + 6 specialist skills
      expect(allSkills.every((sk) => !("body" in sk) && !("content" in sk))).toBe(true);
      expect(allSkills.some((sk) => sk.uri === DEMO_HUB_SKILL_URI)).toBe(true);

      const skillsRes = await client.callTool("list_skills", {
        role_id: "meeting-scribe",
      });
      const scribeSkills = skillsRes.structuredContent?.skills as Array<Record<string, unknown>>;
      expect(scribeSkills).toHaveLength(2);
      expect(scribeSkills[0]).toMatchObject({
        id: "bilingual-minutes",
        uri: "skill://specialists/meeting-scribe/bilingual-minutes/SKILL.md",
        entitled: true,
      });
      expect("body" in scribeSkills[0]!).toBe(false);

      // 7. Layer 2b: progressive-disclosure get_skill (bare slug, role_id, URI, and companion ref)
      const hubSkillDoc = await client.callTool("get_skill", {
        skill: "agenticos-specialists",
      });
      expect(hubSkillDoc.structuredContent?.ok).toBe(true);
      expect(hubSkillDoc.structuredContent?.uri).toBe(DEMO_HUB_SKILL_URI);
      expect(String(hubSkillDoc.structuredContent?.content)).toContain("4-Layer Skills over MCP");

      const hubRefDoc = await client.callTool("get_skill", {
        skill: "agenticos-specialists",
        file: DEMO_HUB_WORKFLOW_REF,
      });
      expect(hubRefDoc.structuredContent?.ok).toBe(true);
      expect(hubRefDoc.structuredContent?.file).toBe(DEMO_HUB_WORKFLOW_REF);
      expect(String(hubRefDoc.structuredContent?.content)).toContain("Quick Demo Workflow");

      const quoteSkillDoc = await client.callTool("get_skill", {
        skill: "hkd-quotation-builder",
        role_id: "quotation",
      });
      expect(quoteSkillDoc.structuredContent?.ok).toBe(true);
      expect(String(quoteSkillDoc.structuredContent?.content)).toContain("# HKD Quotation Builder");

      const byUriDoc = await client.callTool("get_skill", {
        skill: "skill://specialists/meeting-scribe/bilingual-minutes/SKILL.md",
      });
      expect(byUriDoc.structuredContent?.ok).toBe(true);
      expect(String(byUriDoc.structuredContent?.content)).toContain("Bilingual Minutes Structurer");

      const badRef = await client.callTool("get_skill", {
        skill: "agenticos-specialists",
        file: "../secrets.txt",
      });
      expect(badRef.isError).toBe(true);
      expect(badRef.structuredContent?.code).toBe("validation_failed");

      // Layer 3a: Standard MCP resources/list + resources/read (skill://...)
      const resourcesListResp = await client.send("resources/list");
      const resources = (
        resourcesListResp.result as { resources?: Array<{ uri: string }> }
      )?.resources ?? [];
      const resourceUris = resources.map((r) => r.uri);
      expect(resourceUris).toContain(DEMO_HUB_SKILL_URI);
      expect(resourceUris).toContain(`skill://agenticos-specialists/${DEMO_HUB_WORKFLOW_REF}`);
      expect(resourceUris).toContain("skill://specialists/quotation/hkd-quotation-builder/SKILL.md");

      const readResResp = await client.send("resources/read", {
        uri: "skill://specialists/quotation/hkd-quotation-builder/SKILL.md",
      });
      const readContents = (
        readResResp.result as { contents?: Array<{ uri: string; text?: string }> }
      )?.contents ?? [];
      expect(readContents[0]?.text).toContain("# HKD Quotation Builder");

      // Layer 3b: Standard MCP prompts/list + prompts/get
      const promptsListResp = await client.send("prompts/list");
      const promptNames = (
        (promptsListResp.result as { prompts?: Array<{ name: string }> })?.prompts ?? []
      )
        .map((p) => p.name)
        .sort();
      expect(promptNames).toEqual([...DEMO_PROMPT_NAMES].sort());

      const promptGetResp = await client.send("prompts/get", {
        name: "draft-hk-quotation",
        arguments: { scope: "Wan Chai office acoustic panels", budget_hkd: "HK$50,000" },
      });
      const promptMessages = (
        promptGetResp.result as {
          messages?: Array<{ role: string; content: { type: string; text: string } }>;
        }
      )?.messages ?? [];
      expect(promptMessages[0]?.content.text).toContain("hkd-quotation-builder");
      expect(promptMessages[0]?.content.text).toContain("HK$50,000");

      // Layer 4: SEP-2640 skills/list + skills/get
      const sepListResp = await client.send("skills/list");
      const sepSkills = (
        sepListResp.result as {
          skills?: Array<{
            uri: string;
            frontmatter?: { name: string };
            resources?: Array<{ uri: string; digest?: string; size?: number }>;
          }>;
        }
      )?.skills ?? [];
      expect(sepSkills.length).toBe(7);
      expect(
        sepSkills.some(
          (sk) =>
            sk.uri === DEMO_HUB_SKILL_URI &&
            Boolean(sk.resources?.some((r) => r.uri === DEMO_HUB_SKILL_URI && r.digest?.startsWith("sha256:"))),
        ),
      ).toBe(true);

      const sepGetResp = await client.send("skills/get", {
        uri: "skill://specialists/quotation/hkd-quotation-builder/SKILL.md",
      });
      const sepSkill = (
        sepGetResp.result as {
          skill?: {
            uri: string;
            frontmatter?: { name: string };
            resources?: Array<{ uri: string; digest?: string; size?: number }>;
          };
        }
      )?.skill;
      expect(sepSkill?.uri).toBe("skill://specialists/quotation/hkd-quotation-builder/SKILL.md");
      expect(sepSkill?.frontmatter?.name).toBe("hkd-quotation-builder");
      expect(sepSkill?.resources?.[0]?.digest).toMatch(/^sha256:/);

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
