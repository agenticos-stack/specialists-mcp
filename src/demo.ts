import { McpServer, type Resource } from "@modelcontextprotocol/server";
import {
  SkillsExtension,
  skillEntry,
  type Skill,
  type SkillSource,
} from "@modelcontextprotocol/server/ext/skills";
import { z } from "zod";

export const DEMO_TOOL_NAMES = [
  "list_specialists",
  "list_my_agents",
  "hire_specialist",
  "call_specialist",
  "get_run_status",
  "list_skills",
  "get_skill",
  "memory_recall",
  "memory_store",
  "memory_delete",
  "list_schedules",
  "create_schedule",
  "update_schedule",
] as const;

export type DemoToolName = (typeof DEMO_TOOL_NAMES)[number];

export const DEMO_PROMPT_NAMES = [
  "draft-hk-quotation",
  "structure-bilingual-minutes",
] as const;

export type DemoPromptName = (typeof DEMO_PROMPT_NAMES)[number];

export const DEMO_HUB_SKILL_NAME = "agenticos-specialists";
export const DEMO_HUB_SKILL_URI = `skill://${DEMO_HUB_SKILL_NAME}/SKILL.md`;
export const DEMO_HUB_WORKFLOW_REF = "references/quick-workflow.md";

/**
 * Layer 1 (`McpServer.instructions`) returned during `initialize` in `--demo` mode.
 */
export const DEMO_MCP_INSTRUCTIONS = [
  "AgenticOS Specialists MCP (--demo local Hong Kong sandbox): 3 sample bilingual specialists (quotation, meeting-scribe, digital-marketer) with zero signup, zero billing, and zero network calls.",
  "Workflow: call list_my_agents or list_specialists, discover compact skill metadata via list_skills, then read full playbooks on demand with get_skill({ skill, role_id?, file? }) before calling call_specialist.",
  "All 4 Skills over MCP layers are active: server instructions (L1), list_skills + get_skill tools (L2), skill:// resources & workflow prompts (L3), and SEP-2640 skills/list + skills/get (L4).",
].join(" ");

const DEMO_HUB_SKILL_MD = `---
name: agenticos-specialists
description: "Local --demo operating guide for discovering Hong Kong specialists, reading progressive-disclosure skills, calling specialists, and testing memory and schedules."
---

# AgenticOS Specialists MCP (--demo Sandbox)

This local in-memory server mirrors the live AgenticOS Specialists Hub (\`https://mcp.agenticos.hk/specialists\`) with zero signup, zero credentials, and zero live charges.

## 4-Layer Skills over MCP

1. **L1 Server Instructions**: Returned on \`initialize\` to explain progressive disclosure and safe sandbox workflow.
2. **L2 Progressive-Disclosure Tools**: Call \`list_skills\` (compact metadata only) and then \`get_skill({ skill, role_id?, file? })\` to load one playbook on demand.
3. **L3 Standard MCP Resources & Prompts**: Inspect \`resources/list\` + \`resources/read\` on \`skill://...\` URIs, and invoke \`prompts/list\` + \`prompts/get\` workflow templates.
4. **L4 SEP-2640 Native Skills**: Clients supporting \`io.modelcontextprotocol/skills\` can call \`skills/list\` and \`skills/get\` with SHA-256 digests.

## Companion References

- \`references/quick-workflow.md\` — Step-by-step tool sequence for trying all 13 demo tools.
`;

const DEMO_HUB_WORKFLOW_REF_MD = `# Quick Demo Workflow

1. Call \`list_my_agents\` to see the 3 pre-hired Hong Kong demo specialists (\`quotation\`, \`meeting-scribe\`, \`digital-marketer\`).
2. Call \`list_skills({ role_id: "quotation" })\` to inspect compact skill metadata without dumping full bodies.
3. Call \`get_skill({ skill: "hkd-quotation-builder", role_id: "quotation" })\` to load the full playbook.
4. Call \`memory_recall({ role_id: "quotation" })\` to inspect pre-seeded HKD terms, then run \`call_specialist\`.
5. Poll the returned \`run_id\` with \`get_run_status\`, or test \`memory_store\`, \`memory_delete\`, \`create_schedule\`, and \`update_schedule\`.
`;

const SAFE_REF_FILE_RE = /^references\/[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const SKILL_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SPECIALIST_SLUG_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;

export type DemoSkill = {
  id: string;
  name: string;
  summary: string;
  tags: string[];
  body: string;
  references?: Record<string, string> | undefined;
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

function makeSpecialistSkillMd(id: string, description: string, body: string): string {
  return `---\nname: ${id}\ndescription: ${JSON.stringify(description)}\n---\n\n${body.trim()}\n`;
}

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
        body: makeSpecialistSkillMd(
          "hkd-quotation-builder",
          "Builds itemized HKD fee schedules with payment milestones and 30-day validity.",
          `# HKD Quotation Builder

## Checklist
1. Always quote in **HKD** with clear unit rates, quantities, and subtotals.
2. Separate confirmed scope from **To Confirm / Exclusions** (for example Saturday access fees or overtime permits).
3. Include **Option A (Standard)** and **Option B (Turnkey)** when scope flexibility helps procurement sign-off.
4. State 30-calendar-day validity and standard 50% deposit / 50% completion milestones unless memory overrides them.`,
        ),
      },
      {
        id: "tender-scope-matrix",
        name: "Tender Scope Matrix",
        summary: "Compares Option A vs Option B deliverables, exclusions, and lead times.",
        tags: ["tender", "comparison"],
        body: makeSpecialistSkillMd(
          "tender-scope-matrix",
          "Compares Option A vs Option B deliverables, exclusions, and lead times.",
          `# Tender Scope Matrix

## Structure
- Present a side-by-side matrix covering Deliverables, Lead Time, Warranty/Support, and Exclusions.
- Flag every unpriced dependency or client-supplied prerequisite before issuing a draft.`,
        ),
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
        body: makeSpecialistSkillMd(
          "bilingual-minutes",
          "Normalizes code-switched Cantonese/English transcripts into structured minutes.",
          `# Bilingual Minutes Structurer

## Output Order
1. **Executive Summary** (3 bullets max, EN + Traditional Chinese zh-HK).
2. **Decisions Confirmed** with rationale and effective date.
3. **Action Items** table with Owner, Deliverable, and HKT Deadline.`,
        ),
      },
      {
        id: "action-tracker",
        name: "Action Item Extractor",
        summary: "Extracts owners, deadlines, blockers, and follow-up reminders.",
        tags: ["actions", "follow-up"],
        body: makeSpecialistSkillMd(
          "action-tracker",
          "Extracts owners, deadlines, blockers, and follow-up reminders.",
          `# Action Item Extractor

## Extraction Rules
- Capture explicit owners and HKT dates; mark missing owners as **TBD (Needs Assignment)**.
- Separate hard blockers from informational notes so follow-up schedules can be created cleanly.`,
        ),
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
        body: makeSpecialistSkillMd(
          "hk-campaign-planner",
          "Builds channel mix, HKD budget splits, and KPI targets for local SME launches.",
          `# HK Campaign Planner

## Planning Steps
1. Define primary conversion event and HKD test budget split across Google Search, Meta, and retargeting.
2. Draft paired English and natural Hong Kong Traditional Chinese hooks before scaling spend.`,
        ),
      },
      {
        id: "seo-content-brief",
        name: "SEO Content Brief",
        summary: "Produces search-intent clusters and bilingual landing page outlines.",
        tags: ["seo", "content"],
        body: makeSpecialistSkillMd(
          "seo-content-brief",
          "Produces search-intent clusters and bilingual landing page outlines.",
          `# SEO Content Brief

## Outline Requirements
- Map primary intent, bilingual EN/zh-HK heading hierarchy, FAQ targets, and internal conversion links.`,
        ),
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
    specialists: DEMO_SPECIALISTS.map((s) => ({
      ...s,
      skills: s.skills.map((sk) => ({
        ...sk,
        tags: [...sk.tags],
        ...(sk.references ? { references: { ...sk.references } } : {}),
      })),
    })),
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
        memory_value:
          "Write executive summary first, then Decisions, then Owner/Due action table in EN + TC.",
        importance: 85,
        updated_at: now,
      },
      {
        role_id: "digital-marketer",
        scope_key: "default",
        memory_key: "target_market",
        memory_value:
          "Primary market is Hong Kong SMEs (bilingual English and Traditional Chinese copy).",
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

function serializeSkillMetadata(roleId: string, skill: DemoSkill) {
  const uri = `skill://specialists/${roleId}/${skill.id}/SKILL.md`;
  const refFiles = skill.references ? Object.keys(skill.references).sort() : [];
  return {
    slug: `specialists/${roleId}/${skill.id}`,
    id: skill.id,
    name: skill.name,
    uri,
    kind: "specialist" as const,
    role_id: roleId,
    title: skill.name,
    description: skill.summary,
    summary: skill.summary,
    tags: skill.tags,
    entitled: true,
    ...(refFiles.length > 0 ? { references: refFiles } : {}),
  };
}

type ParsedDemoSkillUri =
  | { kind: "platform"; file: string }
  | { kind: "specialist"; roleId: string; skillId: string; file: string };

function parseDemoSkillUri(uri: string): ParsedDemoSkillUri | null {
  if (!uri.startsWith("skill://")) return null;
  const rest = uri.slice("skill://".length);
  if (rest.startsWith(`${DEMO_HUB_SKILL_NAME}/`)) {
    const file = rest.slice(`${DEMO_HUB_SKILL_NAME}/`.length);
    if (file === "SKILL.md" || SAFE_REF_FILE_RE.test(file)) {
      return { kind: "platform", file };
    }
    return null;
  }
  if (rest.startsWith("specialists/")) {
    const parts = rest.slice("specialists/".length).split("/");
    if (parts.length < 3) return null;
    const [roleId, skillId, ...fileParts] = parts;
    const file = fileParts.join("/");
    if (
      !roleId ||
      !skillId ||
      !SPECIALIST_SLUG_RE.test(roleId) ||
      !SKILL_SLUG_RE.test(skillId)
    ) {
      return null;
    }
    if (file === "SKILL.md" || SAFE_REF_FILE_RE.test(file)) {
      return { kind: "specialist", roleId, skillId, file };
    }
  }
  return null;
}

function normalizeRequestedFile(raw: string | undefined): string | null {
  if (raw === undefined || raw.trim() === "" || raw.trim() === "SKILL.md") return "SKILL.md";
  const cleaned = raw.trim().replace(/^\/+/, "");
  return SAFE_REF_FILE_RE.test(cleaned) ? cleaned : null;
}

function mimeTypeForFile(file: string): string {
  if (file.endsWith(".json")) return "application/json";
  return "text/markdown";
}

interface DemoSkillSource extends SkillSource {
  list(): Promise<{ skills: Skill[] }>;
  listResources(): Promise<Resource[]>;
  get(uri: string): Promise<Skill | undefined>;
  read(uri: string): Promise<{ text: string; mimeType: string } | undefined>;
}

function createDemoSkillSource(state: SpecialistsDemoState): DemoSkillSource {
  const buildHubSkillEntry = () =>
    skillEntry(DEMO_HUB_SKILL_NAME, {
      "SKILL.md": DEMO_HUB_SKILL_MD,
      [DEMO_HUB_WORKFLOW_REF]: DEMO_HUB_WORKFLOW_REF_MD,
    });

  const buildSpecialistSkillEntry = (roleId: string, sk: DemoSkill) =>
    skillEntry(`specialists/${roleId}/${sk.id}`, {
      "SKILL.md": sk.body,
      ...(sk.references ?? {}),
    });

  const listAllSkills = async (): Promise<Skill[]> => {
    const entries: Skill[] = [await buildHubSkillEntry()];
    for (const spec of state.specialists) {
      for (const sk of spec.skills) {
        entries.push(await buildSpecialistSkillEntry(spec.role_id, sk));
      }
    }
    entries.sort((a, b) => (a.uri < b.uri ? -1 : a.uri > b.uri ? 1 : 0));
    return entries;
  };

  return {
    async list() {
      const skills = await listAllSkills();
      return { skills };
    },

    async listResources() {
      const skills = await listAllSkills();
      const resources: Resource[] = [];
      for (const skill of skills) {
        resources.push({
          uri: skill.uri,
          name: skill.frontmatter.name,
          description: skill.frontmatter.description,
          mimeType: "text/markdown",
        });
        if (Array.isArray(skill.resources)) {
          for (const file of skill.resources) {
            if (file.uri === skill.uri) continue;
            resources.push({
              uri: file.uri,
              name: file.uri.slice("skill://".length),
              description: `Companion reference for ${skill.frontmatter.name}`,
              mimeType: mimeTypeForFile(file.uri),
            });
          }
        }
      }
      return resources;
    },

    async get(uri) {
      const parsed = parseDemoSkillUri(uri);
      if (!parsed || parsed.file !== "SKILL.md") return undefined;
      if (parsed.kind === "platform") return buildHubSkillEntry();
      const spec = findSpecialist(state, parsed.roleId);
      const sk = spec?.skills.find((item) => item.id === parsed.skillId);
      if (!spec || !sk) return undefined;
      return buildSpecialistSkillEntry(spec.role_id, sk);
    },

    async read(uri) {
      const parsed = parseDemoSkillUri(uri);
      if (!parsed) return undefined;
      if (parsed.kind === "platform") {
        if (parsed.file === "SKILL.md") {
          return { text: DEMO_HUB_SKILL_MD, mimeType: "text/markdown" };
        }
        if (parsed.file === DEMO_HUB_WORKFLOW_REF) {
          return { text: DEMO_HUB_WORKFLOW_REF_MD, mimeType: "text/markdown" };
        }
        return undefined;
      }
      const spec = findSpecialist(state, parsed.roleId);
      const sk = spec?.skills.find((item) => item.id === parsed.skillId);
      if (!spec || !sk) return undefined;
      if (parsed.file === "SKILL.md") {
        return { text: sk.body, mimeType: "text/markdown" };
      }
      const refText = sk.references?.[parsed.file];
      if (refText === undefined) return undefined;
      return { text: refText, mimeType: mimeTypeForFile(parsed.file) };
    },
  };
}

function resolveDemoSkillUri(
  state: SpecialistsDemoState,
  rawSkill: string,
  requestedFile: string,
  roleIdArg?: string,
): { ok: true; uri: string } | { ok: false; code: string; message: string } {
  const trimmed = rawSkill.trim();
  if (trimmed.startsWith("skill://")) {
    const parsed = parseDemoSkillUri(trimmed);
    if (!parsed) {
      return { ok: false, code: "validation_failed", message: "Invalid skill:// URI." };
    }
    if (requestedFile === "SKILL.md" || parsed.file === requestedFile) {
      return { ok: true, uri: trimmed };
    }
    if (parsed.file !== "SKILL.md") {
      return {
        ok: false,
        code: "validation_failed",
        message: "Do not pass file when the skill:// URI already specifies a reference file.",
      };
    }
    const base = trimmed.slice(0, trimmed.length - "/SKILL.md".length);
    return { ok: true, uri: `${base}/${requestedFile}` };
  }

  const lowered = trimmed.toLowerCase();
  if (lowered === DEMO_HUB_SKILL_NAME) {
    return { ok: true, uri: `skill://${DEMO_HUB_SKILL_NAME}/${requestedFile}` };
  }
  if (lowered.startsWith("specialists/")) {
    const basePath = lowered.replace(/\/skill\.md$/i, "");
    const candidate = `skill://${basePath}/${requestedFile}`;
    if (!parseDemoSkillUri(candidate)) {
      return { ok: false, code: "validation_failed", message: `Invalid skill path "${rawSkill}".` };
    }
    return { ok: true, uri: candidate };
  }

  if (!SKILL_SLUG_RE.test(lowered)) {
    return { ok: false, code: "validation_failed", message: `Invalid skill slug "${rawSkill}".` };
  }

  if (roleIdArg) {
    const spec = findSpecialist(state, roleIdArg);
    if (!spec) {
      return { ok: false, code: "specialist_not_found", message: `Unknown demo specialist "${roleIdArg}".` };
    }
    return { ok: true, uri: `skill://specialists/${spec.role_id}/${lowered}/${requestedFile}` };
  }

  const matches: string[] = [];
  for (const spec of state.specialists) {
    if (spec.skills.some((sk) => sk.id === lowered)) {
      matches.push(`skill://specialists/${spec.role_id}/${lowered}/${requestedFile}`);
    }
  }
  if (matches.length === 1) {
    return { ok: true, uri: matches[0]! };
  }
  if (matches.length > 1) {
    return {
      ok: false,
      code: "validation_failed",
      message: `Multiple specialists expose skill "${lowered}". Pass role_id or a full skill:// URI.`,
    };
  }
  return {
    ok: false,
    code: "skill_not_found",
    message: `Skill "${rawSkill}" was not found. Call list_skills to inspect available demo skills.`,
  };
}

/**
 * Create the zero-signup local `--demo` AgenticOS Specialists Hub MCP server
 * implementing all 13 demo tools and all 4 layers of Skills over MCP in memory:
 * - L1: `McpServer({ instructions })`
 * - L2: metadata-only `list_skills` + progressive-disclosure `get_skill`
 * - L3: `resources/list` + `resources/read` (`skill://...`) + `prompts/list` + `prompts/get`
 * - L4: SEP-2640 `skills/list` + `skills/get`
 */
export function createSpecialistsDemoMcpServer(options?: {
  version?: string | undefined;
  state?: SpecialistsDemoState | undefined;
}): McpServer {
  const state = options?.state ?? createSpecialistsDemoState();
  const server = new McpServer(
    {
      name: "agenticos-specialists-demo",
      version: options?.version ?? "1.3.0",
    },
    {
      instructions: DEMO_MCP_INSTRUCTIONS,
    },
  );

  // Layer 3 (resources/*) & Layer 4 (SEP-2640 skills/list + skills/get)
  const skillSource = createDemoSkillSource(state);
  new SkillsExtension({
    source: skillSource,
    cacheHint: { ttlMs: 0, cacheScope: "private" },
  }).attach(server);

  // Layer 3 (MCP Prompts: prompts/list + prompts/get)
  server.registerPrompt(
    "draft-hk-quotation",
    {
      title: "Draft Hong Kong HKD Quotation",
      description:
        "Progressive-disclosure workflow for drafting a bilingual HKD quotation using the demo Quotation Specialist.",
      argsSchema: z.object({
        scope: z
          .string()
          .trim()
          .min(1)
          .max(400)
          .describe("Project or service scope to quote (for example 'Wan Chai office acoustic panels')."),
        budget_hkd: z
          .string()
          .trim()
          .min(1)
          .max(60)
          .optional()
          .describe("Optional target HKD budget range."),
      }),
    },
    ({ scope, budget_hkd }) => ({
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text: [
              `Draft an itemized Hong Kong HKD quotation for: ${scope}${budget_hkd ? ` (target budget: ${budget_hkd})` : ""}.`,
              "",
              '1. Call `get_skill({ skill: "hkd-quotation-builder", role_id: "quotation" })` (or read `skill://specialists/quotation/hkd-quotation-builder/SKILL.md`).',
              '2. Call `memory_recall({ role_id: "quotation" })` to inspect saved currency and validity defaults.',
              '3. Call `call_specialist({ role_id: "quotation", message: ... })` with the structured scope and review Option A vs Option B before sending.',
            ].join("\n"),
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    "structure-bilingual-minutes",
    {
      title: "Structure Bilingual Meeting Minutes",
      description:
        "Progressive-disclosure workflow for converting Cantonese/English meeting notes into executive minutes and action items.",
      argsSchema: z.object({
        notes: z
          .string()
          .trim()
          .min(1)
          .max(2_000)
          .describe("Raw meeting notes or transcript excerpt."),
        language: z
          .enum(["en", "zh-HK", "bilingual"])
          .optional()
          .describe("Preferred output language (defaults to 'bilingual')."),
      }),
    },
    ({ notes, language }) => ({
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text: [
              `Structure meeting minutes (${language ?? "bilingual"}) from the following notes:`,
              "",
              notes,
              "",
              '1. Call `get_skill({ skill: "bilingual-minutes", role_id: "meeting-scribe" })` and `get_skill({ skill: "action-tracker", role_id: "meeting-scribe" })`.',
              '2. Call `call_specialist({ role_id: "meeting-scribe", message: ... })` to generate Executive Summary, Decisions, and Owner/Due action items.',
            ].join("\n"),
          },
        },
      ],
    }),
  );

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

  // Layer 2a: Metadata-only skill index (NEVER dumps full SKILL.md bodies)
  server.registerTool(
    "list_skills",
    {
      title: "List Available Skills",
      description:
        "List compact metadata (slug, uri, kind, title, description, tags) for platform guides and demo specialist playbooks without dumping full SKILL.md bodies. Pass role_id to filter to one specialist, then call get_skill to read a body on demand.",
      inputSchema: z.object({
        role_id: z
          .string()
          .min(1)
          .max(100)
          .optional()
          .describe(
            "Optional specialist role identifier from list_specialists or list_my_agents (for example 'quotation'). Omit to list the platform guide and all demo specialist skills.",
          ),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    },
    async ({ role_id }) => {
      if (role_id) {
        const spec = findSpecialist(state, role_id);
        if (!spec) {
          return errorResult("specialist_not_found", `Unknown demo specialist "${role_id}".`);
        }
        return okResult({
          demo: true,
          role_id: spec.role_id,
          specialist_id: spec.specialist_id,
          entitled: true,
          skills: spec.skills.map((sk) => serializeSkillMetadata(spec.role_id, sk)),
        });
      }

      const skills = [
        {
          slug: DEMO_HUB_SKILL_NAME,
          id: DEMO_HUB_SKILL_NAME,
          name: DEMO_HUB_SKILL_NAME,
          uri: DEMO_HUB_SKILL_URI,
          kind: "platform" as const,
          title: "AgenticOS Specialists Hub Demo Guide",
          description:
            "Local --demo operating guide for discovering Hong Kong specialists, reading progressive-disclosure skills, calling specialists, and testing memory and schedules.",
          summary:
            "Local --demo operating guide for discovering Hong Kong specialists, reading progressive-disclosure skills, calling specialists, and testing memory and schedules.",
          tags: ["guide", "mcp", "skills"],
          entitled: true,
          references: [DEMO_HUB_WORKFLOW_REF],
        },
        ...state.specialists.flatMap((spec) =>
          spec.skills.map((sk) => serializeSkillMetadata(spec.role_id, sk)),
        ),
      ];
      return okResult({
        demo: true,
        mode: "demo",
        entitled: true,
        skills,
      });
    },
  );

  // Layer 2b: Progressive-disclosure on-demand reader backed by the unified SkillSource
  server.registerTool(
    "get_skill",
    {
      title: "Read Skill Document",
      description:
        "Read one skill's full SKILL.md body or a companion references/<file> document on demand through the unified Skills provider. Use list_skills first to discover slugs and skill:// URIs. Read-only and idempotent.",
      inputSchema: z.object({
        skill: z
          .string()
          .min(1)
          .max(240)
          .describe(
            "Skill slug from list_skills (for example 'agenticos-specialists', 'hkd-quotation-builder', 'specialists/quotation/hkd-quotation-builder') or full skill:// URI.",
          ),
        role_id: z
          .string()
          .min(1)
          .max(100)
          .optional()
          .describe(
            "Optional specialist role_id when reading a specialist skill by bare slug (for example 'quotation').",
          ),
        file: z
          .string()
          .min(1)
          .max(120)
          .optional()
          .describe(
            "Optional file path inside the skill bundle: defaults to 'SKILL.md', or pass a companion reference such as 'references/quick-workflow.md'.",
          ),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    },
    async ({ skill, role_id, file }) => {
      const requestedFile = normalizeRequestedFile(file);
      if (!requestedFile) {
        return errorResult(
          "validation_failed",
          'Invalid file path. Omit file for "SKILL.md" or pass a safe "references/<filename>" path.',
        );
      }
      const resolved = resolveDemoSkillUri(state, skill, requestedFile, role_id);
      if (!resolved.ok) {
        return errorResult(resolved.code, resolved.message);
      }
      const doc = await skillSource.read(resolved.uri);
      if (!doc) {
        return errorResult(
          "skill_not_found",
          `Skill document "${resolved.uri}" was not found in the demo sandbox.`,
        );
      }
      return okResult({
        demo: true,
        uri: resolved.uri,
        file: requestedFile,
        mime_type: doc.mimeType,
        content: doc.text,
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
      return okResult({
        demo: true,
        deleted,
        role_id: spec.role_id,
        scope_key: scope,
        key: memory_key,
      });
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
