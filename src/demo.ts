import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

export const DEMO_TOOL_NAMES = [
  "list_specialists",
  "list_my_agents",
  "hire_specialist",
  "call_specialist",
  "get_run_status",
  "list_skills",
  "memory_recall",
  "memory_store",
  "memory_delete",
  "list_schedules",
  "create_schedule",
  "update_schedule",
] as const;

export type DemoToolName = (typeof DEMO_TOOL_NAMES)[number];

export type DemoSkill = {
  id: string;
  name: string;
  summary: string;
  tags: string[];
};

export type DemoSpecialist = {
  specialist_id: string;
  role_id: string;
  name: string;
  category: string;
  location: string;
  languages: string[];
  pricing_mode: "free_hire" | "per_task" | "per_month";
  rate_hkd: number;
  hired: boolean;
  summary: string;
  skills: DemoSkill[];
  sampleReply: (task: string) => string;
};

export type DemoMemory = {
  role_id: string;
  scope_key: string;
  memory_key: string;
  memory_value: string;
  importance: number;
  updated_at: string;
};

export type DemoSchedule = {
  schedule_id: string;
  role_id: string;
  title: string;
  prompt: string;
  kind: "reminder" | "autonomous_run";
  schedule_spec: string;
  utc_offset_minutes: number;
  delivery_channel: "in_app" | "email" | "both";
  notify_only_on_change: boolean;
  status: "active" | "paused";
  updated_at: string;
};

export const DEMO_SPECIALISTS: readonly DemoSpecialist[] = [
  {
    specialist_id: "sp_demo_quotation",
    role_id: "quotation",
    name: "Quotation & Tender Specialist (HK)",
    category: "operations",
    location: "Wan Chai, Hong Kong",
    languages: ["en", "zh-HK"],
    pricing_mode: "free_hire",
    rate_hkd: 0,
    hired: true,
    summary:
      "Drafts bilingual English/Traditional Chinese quotations, HKD line-item fee schedules, and Option A/B tender comparisons with clear assumptions and validity terms.",
    skills: [
      {
        id: "hkd-quotation-builder",
        name: "HKD Quotation Builder",
        summary: "Builds itemized HKD fee schedules with payment milestones and 30-day validity.",
        tags: ["hkd", "quotation", "bilingual"],
      },
      {
        id: "tender-scope-matrix",
        name: "Tender Scope Matrix",
        summary: "Compares Option A vs Option B deliverables, exclusions, and lead times.",
        tags: ["tender", "comparison"],
      },
    ],
    sampleReply: (task) =>
      `[Demo: quotation] Drafted HKD quotation outline for "${task}":\n- Option A (Standard): HK$48,000 — 2-week delivery, 50% deposit / 50% on sign-off\n- Option B (Turnkey): HK$72,000 — 3-week delivery, includes bilingual handover pack\n- Validity: 30 calendar days (no live billing or external send in --demo mode).`,
  },
  {
    specialist_id: "sp_demo_meeting_scribe",
    role_id: "meeting-scribe",
    name: "Meeting Scribe & Minutes Specialist",
    category: "productivity",
    location: "Central, Hong Kong",
    languages: ["en", "zh-HK"],
    pricing_mode: "per_task",
    rate_hkd: 18,
    hired: true,
    summary:
      "Converts Cantonese/English meeting notes and call transcripts into crisp executive summaries, decision logs, and dated owner action items.",
    skills: [
      {
        id: "bilingual-minutes",
        name: "Bilingual Minutes Structurer",
        summary: "Normalizes code-switched Cantonese/English transcripts into structured minutes.",
        tags: ["minutes", "cantonese", "english"],
      },
      {
        id: "action-tracker",
        name: "Action Item Extractor",
        summary: "Extracts owners, deadlines, blockers, and follow-up reminders.",
        tags: ["actions", "follow-up"],
      },
    ],
    sampleReply: (task) =>
      `[Demo: meeting-scribe] Structured minutes for "${task}":\n- Summary: Aligned on milestone scope and Friday client review.\n- Decision: Proceed with pilot rollout before scaling across teams.\n- Actions: (1) Confirm revised schedule — Owner: Alex (Fri HKT); (2) Circulate bilingual summary — Owner: Mei (Wed HKT).`,
  },
  {
    specialist_id: "sp_demo_digital_marketer",
    role_id: "digital-marketer",
    name: "Digital Marketer (HK/APAC)",
    category: "marketing",
    location: "Causeway Bay, Hong Kong",
    languages: ["en", "zh-HK"],
    pricing_mode: "per_month",
    rate_hkd: 680,
    hired: true,
    summary:
      "Plans localized Hong Kong and APAC acquisition campaigns across Meta, Google Search, SEO landing pages, and bilingual social calendars.",
    skills: [
      {
        id: "hk-campaign-planner",
        name: "HK Campaign Planner",
        summary: "Builds channel mix, HKD budget splits, and KPI targets for local SME launches.",
        tags: ["meta-ads", "google-ads", "hk"],
      },
      {
        id: "seo-content-brief",
        name: "SEO Content Brief",
        summary: "Produces search-intent clusters and bilingual landing page outlines.",
        tags: ["seo", "content"],
      },
    ],
    sampleReply: (task) =>
      `[Demo: digital-marketer] Campaign brief for "${task}":\n- Channels: 50% Google Search (high-intent EN/TC), 35% Meta Lead Ads, 15% retargeting.\n- Target audience: Hong Kong SME founders and operations leads.\n- Next step: A/B test two bilingual hooks before scaling weekly budget.`,
  },
];

export type DemoRun = {
  run_id: string;
  thread_id: string;
  role_id: string;
  specialist_name: string;
  status: "completed";
  message: string;
  reply: string;
  created_at: string;
};

export type SpecialistsDemoState = {
  specialists: DemoSpecialist[];
  memories: DemoMemory[];
  schedules: DemoSchedule[];
  runs: Map<string, DemoRun>;
  nextScheduleSeq: number;
  nextRunSeq: number;
};

/** Create isolated in-memory state seeded with Hong Kong demo specialists, memories, and schedules. */
export function createSpecialistsDemoState(): SpecialistsDemoState {
  const now = "2026-12-22T04:00:00.000Z";
  return {
    specialists: DEMO_SPECIALISTS.map((s) => ({ ...s, skills: s.skills.map((sk) => ({ ...sk, tags: [...sk.tags] })) })),
    memories: [
      {
        role_id: "quotation",
        scope_key: "default",
        memory_key: "currency_and_validity",
        memory_value: "Quote in HKD by default with 30-day validity and 50/50 payment milestones.",
        importance: 90,
        updated_at: now,
      },
      {
        role_id: "meeting-scribe",
        scope_key: "default",
        memory_key: "minutes_format",
        memory_value: "Write executive summary first, then Decisions, then Owner/Due action table in EN + TC.",
        importance: 85,
        updated_at: now,
      },
      {
        role_id: "digital-marketer",
        scope_key: "default",
        memory_key: "target_market",
        memory_value: "Primary market is Hong Kong SMEs (bilingual English and Traditional Chinese copy).",
        importance: 80,
        updated_at: now,
      },
    ],
    schedules: [
      {
        schedule_id: "sch_demo_1",
        role_id: "meeting-scribe",
        title: "Friday HKT weekly recap",
        prompt: "Summarize this week's open action items and overdue owners.",
        kind: "reminder",
        schedule_spec: "0 17 * * 5",
        utc_offset_minutes: 480,
        delivery_channel: "in_app",
        notify_only_on_change: false,
        status: "active",
        updated_at: now,
      },
    ],
    runs: new Map<string, DemoRun>(),
    nextScheduleSeq: 2,
    nextRunSeq: 1,
  };
}

function okResult(data: Record<string, unknown>) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify({ ok: true, data }, null, 2) }],
    structuredContent: { ok: true, ...data },
  };
}

function errorResult(code: string, message: string) {
  return {
    isError: true as const,
    content: [{ type: "text" as const, text: JSON.stringify({ ok: false, code, message }, null, 2) }],
    structuredContent: { ok: false, code, message },
  };
}

function findSpecialist(state: SpecialistsDemoState, roleId: string): DemoSpecialist | undefined {
  const normalized = roleId.trim().toLowerCase();
  return state.specialists.find((s) => s.role_id === normalized);
}

function serializeSpecialist(s: DemoSpecialist) {
  return {
    specialist_id: s.specialist_id,
    role_id: s.role_id,
    name: s.name,
    category: s.category,
    location: s.location,
    languages: s.languages,
    pricing_mode: s.pricing_mode,
    rate_hkd: s.rate_hkd,
    hired: s.hired,
    summary: s.summary,
  };
}

/**
 * Create the zero-signup local `--demo` AgenticOS Specialists Hub MCP server
 * implementing all 12 live Hub tools in memory.
 */
export function createSpecialistsDemoMcpServer(options?: {
  version?: string | undefined;
  state?: SpecialistsDemoState | undefined;
}): McpServer {
  const state = options?.state ?? createSpecialistsDemoState();
  const server = new McpServer({
    name: "agenticos-specialists-demo",
    version: options?.version ?? "1.0.1",
  });

  server.registerTool(
    "list_specialists",
    {
      title: "List Available Specialists",
      description:
        "Browse the catalog of available AgenticOS demo specialists (filter optionally by category). Read-only. Returns specialist metadata such as role_id, name, category, and pricing_mode. Use list_my_agents instead to list only specialists already hired in the sandbox.",
      inputSchema: z.object({
        category: z
          .string()
          .optional()
          .describe(
            "Optional category slug or label to filter specialists (for example 'marketing', 'operations', or 'productivity'). Omit to list all categories.",
          ),
        limit: z
          .number()
          .int()
          .min(1)
          .max(100)
          .optional()
          .describe("Maximum number of specialists to return (integer from 1 to 100)."),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    },
    async ({ category, limit }) => {
      let items = state.specialists;
      if (category) {
        const needle = category.trim().toLowerCase();
        items = items.filter((s) => s.category.toLowerCase() === needle);
      }
      if (limit !== undefined) items = items.slice(0, limit);
      return okResult({
        demo: true,
        specialists: items.map(serializeSpecialist),
      });
    },
  );

  server.registerTool(
    "list_my_agents",
    {
      title: "List Hired Agents",
      description:
        "List the specialists currently hired in the local demo sandbox. Returns role_id, pricing_mode, endpoint, and status for each hired agent. Use list_specialists instead to browse the full catalog including unhired specialists.",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    },
    async () => {
      const agents = state.specialists.filter((s) => s.hired).map((s) => ({
        ...serializeSpecialist(s),
        endpoint: `https://mcp.agenticos.hk/r/${s.role_id}`,
        status: "active",
      }));
      return okResult({ demo: true, agents });
    },
  );

  server.registerTool(
    "hire_specialist",
    {
      title: "Hire a Specialist",
      description:
        "Activate a simulated specialist entitlement pass (free_hire, per_task, per_hour, per_day, per_week, per_month) in the local --demo sandbox. No live charge occurs in demo mode; on live OAuth connections, users hire specialists from the AgenticOS Chat web app.",
      inputSchema: z.object({
        role_id: z
          .string()
          .min(1)
          .max(100)
          .describe(
            "Specialist role identifier from list_specialists (for example 'quotation' or 'digital-marketer').",
          ),
        pricing_mode: z
          .enum(["free_hire", "per_task", "per_hour", "per_day", "per_week", "per_month"])
          .optional()
          .describe("Optional pricing mode to simulate for the entitlement pass."),
        tasks_count: z
          .number()
          .int()
          .min(1)
          .max(100)
          .optional()
          .describe("Optional task pack count (1 to 100) when simulating a per_task specialist."),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async ({ role_id, pricing_mode, tasks_count }) => {
      const spec = findSpecialist(state, role_id);
      if (!spec) {
        return errorResult("specialist_not_found", `Unknown demo specialist "${role_id}".`);
      }
      spec.hired = true;
      return okResult({
        demo: true,
        specialist_id: spec.specialist_id,
        role_id: spec.role_id,
        entitlement: {
          status: "active",
          pricing_mode: pricing_mode ?? spec.pricing_mode,
          ...(tasks_count !== undefined ? { tasks_remaining: tasks_count } : {}),
          note: "Simulated entitlement in --demo mode (no live charge).",
        },
      });
    },
  );

  server.registerTool(
    "call_specialist",
    {
      title: "Call a Specialist",
      description:
        "Send a prompt or task to any demo specialist. Returns a simulated reply and recorded run_id that can be polled via get_run_status. Pass the same thread_id to continue a conversation.",
      inputSchema: z.object({
        role_id: z
          .string()
          .min(1)
          .max(100)
          .describe("Specialist role identifier from list_my_agents (for example 'quotation')."),
        message: z
          .string()
          .min(1)
          .max(16_000)
          .describe(
            "Task instructions, question, or context sent to the specialist (1 to 16,000 characters).",
          ),
        thread_id: z
          .string()
          .min(1)
          .max(128)
          .optional()
          .describe("Optional conversation thread ID to continue multi-turn context."),
        wait_seconds: z
          .number()
          .min(0.01)
          .max(55)
          .optional()
          .describe(
            "Optional maximum seconds to wait synchronously (0.01 to 55) on live endpoints before async fallback.",
          ),
        model: z
          .string()
          .min(1)
          .max(120)
          .optional()
          .describe("Optional model override identifier on live endpoints."),
        draft: z
          .boolean()
          .optional()
          .describe("Optional flag for specialist owners to run the unpublished draft version."),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async ({ role_id, message, thread_id }) => {
      const spec = findSpecialist(state, role_id);
      if (!spec) {
        return errorResult("specialist_not_found", `Unknown demo specialist "${role_id}".`);
      }
      const runId = `run_demo_${state.nextRunSeq++}`;
      const threadId = thread_id ?? `thr_demo_${spec.role_id}`;
      const run: DemoRun = {
        run_id: runId,
        thread_id: threadId,
        role_id: spec.role_id,
        specialist_name: spec.name,
        status: "completed",
        message,
        reply: spec.sampleReply(message),
        created_at: new Date().toISOString(),
      };
      state.runs.set(runId, run);
      return okResult({
        demo: true,
        ...run,
      });
    },
  );

  server.registerTool(
    "get_run_status",
    {
      title: "Get Specialist Run Status",
      description:
        "Poll the current status and deliverable summary of a demo specialist run started by call_specialist. Read-only and idempotent.",
      inputSchema: z.object({
        run_id: z
          .string()
          .min(1)
          .max(120)
          .describe("Run identifier returned by a call_specialist response."),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    },
    async ({ run_id }) => {
      const run = state.runs.get(run_id);
      if (!run) {
        return errorResult("run_not_found", `Unknown demo run "${run_id}".`);
      }
      return okResult({
        demo: true,
        ...run,
      });
    },
  );

  server.registerTool(
    "list_skills",
    {
      title: "List Specialist Skills",
      description:
        "List the bundled skills and playbooks exposed by a specific demo specialist. Discover valid role_id values via list_specialists or list_my_agents.",
      inputSchema: z.object({
        role_id: z
          .string()
          .min(1)
          .max(100)
          .describe(
            "Specialist role identifier from list_specialists or list_my_agents (for example 'quotation').",
          ),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    },
    async ({ role_id }) => {
      const spec = findSpecialist(state, role_id);
      if (!spec) {
        return errorResult("specialist_not_found", `Unknown demo specialist "${role_id}".`);
      }
      return okResult({
        demo: true,
        role_id: spec.role_id,
        specialist_id: spec.specialist_id,
        skills: spec.skills,
      });
    },
  );

  server.registerTool(
    "memory_recall",
    {
      title: "Recall Specialist Memory",
      description:
        "Search and recall persistent Tier 2 memories saved for a demo specialist. Returns matching entries ordered by importance without modifying state.",
      inputSchema: z.object({
        role_id: z
          .string()
          .min(1)
          .max(100)
          .describe("Specialist role_id from list_my_agents (or 'shared' on live endpoints)."),
        scope_key: z
          .string()
          .min(1)
          .max(128)
          .optional()
          .describe("Optional namespace partition (such as a client or project slug)."),
        query: z
          .string()
          .min(1)
          .max(200)
          .optional()
          .describe("Optional keyword or phrase filter matched against keys and values."),
        limit: z
          .number()
          .int()
          .min(1)
          .max(50)
          .optional()
          .describe("Maximum number of memory entries to return (integer from 1 to 50)."),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    },
    async ({ role_id, scope_key, query, limit }) => {
      const spec = findSpecialist(state, role_id);
      if (!spec) {
        return errorResult("specialist_not_found", `Unknown demo specialist "${role_id}".`);
      }
      let items = state.memories.filter((m) => m.role_id === spec.role_id);
      if (scope_key) items = items.filter((m) => m.scope_key === scope_key);
      if (query) {
        const needle = query.trim().toLowerCase();
        items = items.filter(
          (m) =>
            m.memory_key.toLowerCase().includes(needle) ||
            m.memory_value.toLowerCase().includes(needle),
        );
      }
      items = [...items].sort((a, b) => b.importance - a.importance);
      if (limit !== undefined) items = items.slice(0, limit);
      return okResult({ demo: true, role_id: spec.role_id, memories: items });
    },
  );

  server.registerTool(
    "memory_store",
    {
      title: "Store Specialist Memory",
      description:
        "Create or update (upsert) an in-memory Tier 2 memory entry for a demo specialist. Idempotent per (role_id, scope_key, memory_key): storing an existing key overwrites its value.",
      inputSchema: z.object({
        role_id: z
          .string()
          .min(1)
          .max(100)
          .describe("Specialist role_id from list_my_agents (or 'shared' on live endpoints)."),
        memory_key: z
          .string()
          .min(1)
          .max(160)
          .describe("Stable key identifying the memory entry; reused keys overwrite values."),
        memory_value: z
          .string()
          .min(1)
          .max(4_000)
          .describe("Content to persist for future specialist turns (1 to 4,000 characters)."),
        scope_key: z
          .string()
          .min(1)
          .max(128)
          .optional()
          .describe("Optional namespace partition. Defaults to 'default'."),
        importance: z
          .number()
          .int()
          .min(1)
          .max(100)
          .optional()
          .describe("Optional priority weight from 1 (low) to 100 (critical)."),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    async ({ role_id, memory_key, memory_value, scope_key, importance }) => {
      const spec = findSpecialist(state, role_id);
      if (!spec) {
        return errorResult("specialist_not_found", `Unknown demo specialist "${role_id}".`);
      }
      const scope = scope_key ?? "default";
      const now = new Date().toISOString();
      const entry: DemoMemory = {
        role_id: spec.role_id,
        scope_key: scope,
        memory_key,
        memory_value,
        importance: importance ?? 70,
        updated_at: now,
      };
      const idx = state.memories.findIndex(
        (m) => m.role_id === spec.role_id && m.scope_key === scope && m.memory_key === memory_key,
      );
      if (idx >= 0) state.memories[idx] = entry;
      else state.memories.push(entry);
      return okResult({ demo: true, memory: entry });
    },
  );

  server.registerTool(
    "memory_delete",
    {
      title: "Delete Specialist Memory",
      description:
        "Permanently delete an in-memory Tier 2 memory entry for a demo specialist. Destructive and irreversible, though idempotent if the key is already absent.",
      inputSchema: z.object({
        role_id: z
          .string()
          .min(1)
          .max(100)
          .describe("Specialist role_id from list_my_agents (or 'shared' on live endpoints)."),
        memory_key: z
          .string()
          .min(1)
          .max(160)
          .describe("Exact memory_key of the entry to permanently delete."),
        scope_key: z
          .string()
          .min(1)
          .max(128)
          .optional()
          .describe("Optional namespace partition where the memory was stored."),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    },
    async ({ role_id, memory_key, scope_key }) => {
      const spec = findSpecialist(state, role_id);
      if (!spec) {
        return errorResult("specialist_not_found", `Unknown demo specialist "${role_id}".`);
      }
      const scope = scope_key ?? "default";
      const before = state.memories.length;
      state.memories = state.memories.filter(
        (m) => !(m.role_id === spec.role_id && m.scope_key === scope && m.memory_key === memory_key),
      );
      const deleted = state.memories.length < before;
      return okResult({ demo: true, deleted, role_id: spec.role_id, scope_key: scope, key: memory_key });
    },
  );

  server.registerTool(
    "list_schedules",
    {
      title: "List Specialist Schedules",
      description:
        "List reminders and recurring autonomous runs across demo specialists, or filter to a single role_id. Read-only and returns schedule IDs, status, and cadence.",
      inputSchema: z.object({
        role_id: z
          .string()
          .min(1)
          .max(100)
          .optional()
          .describe("Optional specialist role_id to filter schedules."),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    },
    async ({ role_id }) => {
      let items = state.schedules;
      if (role_id) {
        const spec = findSpecialist(state, role_id);
        if (!spec) {
          return errorResult("specialist_not_found", `Unknown demo specialist "${role_id}".`);
        }
        items = items.filter((s) => s.role_id === spec.role_id);
      }
      return okResult({ demo: true, schedules: items });
    },
  );

  server.registerTool(
    "create_schedule",
    {
      title: "Create Specialist Schedule",
      description:
        "Create a one-off or recurring schedule for a demo specialist. Choose kind 'reminder' (0 LLM tokens) or 'autonomous_run' (executes autonomously using Chat credits on live endpoints).",
      inputSchema: z.object({
        role_id: z
          .string()
          .min(1)
          .max(100)
          .describe("Specialist role_id from list_my_agents that owns this schedule."),
        title: z
          .string()
          .min(1)
          .max(120)
          .describe("Short display label for the schedule (1 to 120 characters)."),
        prompt: z
          .string()
          .min(1)
          .max(500)
          .describe("Reminder message or task instruction (1 to 500 characters)."),
        kind: z
          .enum(["reminder", "autonomous_run"])
          .optional()
          .describe("Defaults to 'reminder' (0 LLM tokens)."),
        schedule_spec: z
          .string()
          .min(1)
          .max(120)
          .describe(
            "Schedule expression: 'once:YYYY-MM-DDTHH:mm', 'every_hours:<1-168>', 'daily HH:MM', or 'weekly mon,thu HH:MM'.",
          ),
        utc_offset_minutes: z
          .number()
          .int()
          .min(-720)
          .max(840)
          .optional()
          .describe("Timezone offset in minutes from UTC (-720 to 840). Defaults to 480 (UTC+8)."),
        delivery_channel: z
          .enum(["in_app", "email", "both"])
          .optional()
          .describe("Where outputs are delivered: 'in_app' (default), 'email', or 'both'."),
        notify_only_on_change: z
          .boolean()
          .optional()
          .describe("When true, suppresses notifications if output has not changed materially."),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async (input) => {
      const spec = findSpecialist(state, input.role_id);
      if (!spec) {
        return errorResult("specialist_not_found", `Unknown demo specialist "${input.role_id}".`);
      }
      const schedule: DemoSchedule = {
        schedule_id: `sch_demo_${state.nextScheduleSeq++}`,
        role_id: spec.role_id,
        title: input.title,
        prompt: input.prompt,
        kind: input.kind ?? "reminder",
        schedule_spec: input.schedule_spec,
        utc_offset_minutes: input.utc_offset_minutes ?? 480,
        delivery_channel: input.delivery_channel ?? "in_app",
        notify_only_on_change: input.notify_only_on_change ?? false,
        status: "active",
        updated_at: new Date().toISOString(),
      };
      state.schedules.push(schedule);
      return okResult({ demo: true, schedule });
    },
  );

  server.registerTool(
    "update_schedule",
    {
      title: "Update or Delete Specialist Schedule",
      description:
        "Pause, resume, edit, or permanently delete an existing demo specialist schedule. Marked destructive because action 'delete' permanently removes the schedule.",
      inputSchema: z.object({
        role_id: z
          .string()
          .min(1)
          .max(100)
          .describe("Specialist role_id that owns the schedule."),
        schedule_id: z
          .string()
          .min(1)
          .max(120)
          .describe("Schedule identifier returned by list_schedules or create_schedule."),
        action: z
          .enum(["pause", "resume", "edit", "delete"])
          .describe(
            "Operation to perform: 'pause', 'resume', 'edit', or 'delete' (permanently removes the schedule).",
          ),
        title: z
          .string()
          .min(1)
          .max(120)
          .optional()
          .describe("Optional new display title when action is 'edit'."),
        prompt: z
          .string()
          .min(1)
          .max(500)
          .optional()
          .describe("Optional new reminder text or task prompt when action is 'edit'."),
        schedule_spec: z
          .string()
          .min(1)
          .max(120)
          .optional()
          .describe("Optional new schedule expression when action is 'edit'."),
        utc_offset_minutes: z
          .number()
          .int()
          .min(-720)
          .max(840)
          .optional()
          .describe("Optional new UTC timezone offset in minutes (-720 to 840)."),
        delivery_channel: z
          .enum(["in_app", "email", "both"])
          .optional()
          .describe("Optional new delivery channel when action is 'edit'."),
        notify_only_on_change: z
          .boolean()
          .optional()
          .describe("Optional flag to notify only on material output changes."),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    },
    async (input) => {
      const spec = findSpecialist(state, input.role_id);
      if (!spec) {
        return errorResult("specialist_not_found", `Unknown demo specialist "${input.role_id}".`);
      }
      const idx = state.schedules.findIndex(
        (s) => s.schedule_id === input.schedule_id && s.role_id === spec.role_id,
      );
      if (idx < 0) {
        return errorResult(
          "schedule_not_found",
          `Schedule "${input.schedule_id}" not found for specialist "${spec.role_id}".`,
        );
      }
      const current = state.schedules[idx]!;
      if (input.action === "delete") {
        state.schedules.splice(idx, 1);
        return okResult({ demo: true, deleted: true, schedule_id: current.schedule_id });
      }
      const updated: DemoSchedule = {
        ...current,
        status:
          input.action === "pause"
            ? "paused"
            : input.action === "resume"
              ? "active"
              : current.status,
        title: input.title ?? current.title,
        prompt: input.prompt ?? current.prompt,
        schedule_spec: input.schedule_spec ?? current.schedule_spec,
        utc_offset_minutes: input.utc_offset_minutes ?? current.utc_offset_minutes,
        delivery_channel: input.delivery_channel ?? current.delivery_channel,
        notify_only_on_change: input.notify_only_on_change ?? current.notify_only_on_change,
        updated_at: new Date().toISOString(),
      };
      state.schedules[idx] = updated;
      return okResult({ demo: true, schedule: updated });
    },
  );

  return server;
}
