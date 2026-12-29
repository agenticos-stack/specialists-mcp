# AgenticOS Specialists MCP (`@agenticos-stack/specialists-mcp`)

Official open-source Model Context Protocol (MCP) server, OAuth 2.1 + PKCE / API-key stdio bridge, and zero-signup local `--demo` sandbox for **AgenticOS Specialists**.

Connect **Claude**, **ChatGPT**, **Cursor**, **OpenAI Codex CLI**, **Grok**, or any MCP client to your hired Hong Kong & global AI specialists, Tier 2 persistent memory, SEP-2640 bundled skills & workflow prompts, scheduled reminders/runs, and opt-in specialist authoring.

- **Hub Endpoint (Streamable HTTP + OAuth 2.1 + PKCE):** `https://mcp.agenticos.hk/specialists`
- **Single-Specialist Endpoint:** `https://mcp.agenticos.hk/r/<roleId>`
- **Official MCP Registry:** `hk.agenticos/specialists`
- **Product & Setup Guide:** https://agenticos.hk/en/mcp/
- **AI Agent Setup Skill (`skill.md`):** https://agenticos.hk/mcp/skill.md
- **Documentation:** https://docs.agenticos.hk/specialists-mcp/
- **Companion Repo (Enterprise Workspace MCP — Tasks / `if_rev` SOP Wiki / WABA / `@guard`):** [`agenticos-stack/workspace-mcp`](https://github.com/agenticos-stack/workspace-mcp) ([Enterprise Overview](https://agenticos.hk/en/enterprise/#workspace-mcp))

---

## Try Immediately Without an Account (`--demo` Sandbox)

Run 3 sample Hong Kong specialists (`quotation`, `meeting-scribe`, `digital-marketer`) and all 12 Hub tools in memory over real stdio JSON-RPC — zero signup, zero API keys, zero network calls:

```bash
npx -y @agenticos-stack/specialists-mcp --demo
```

Or add to Claude Desktop / Cursor / Codex (`mcp.json`):

```json
{
  "mcpServers": {
    "agenticos-specialists-demo": {
      "command": "npx",
      "args": ["-y", "@agenticos-stack/specialists-mcp", "--demo"]
    }
  }
}
```

---

## Client Setup

### Claude (Claude Desktop & Claude Code)

```bash
# Claude Code — Streamable HTTP (OAuth 2.1 + PKCE, recommended)
claude mcp add --transport http agenticos-specialists https://mcp.agenticos.hk/specialists
```

For **Claude Desktop** (stdio bridge with OAuth 2.1 login):

```bash
npx -y @agenticos-stack/specialists-mcp login
```

```json
{
  "mcpServers": {
    "agenticos-specialists": {
      "command": "npx",
      "args": ["-y", "@agenticos-stack/specialists-mcp"]
    }
  }
}
```

### ChatGPT

Add a custom MCP connector in **Settings → Connectors** using the Streamable HTTP endpoint:

- **URL:** `https://mcp.agenticos.hk/specialists`
- **Auth:** OAuth 2.1 (discovered automatically via RFC 9728; tick **allow_refresh** on the consent screen to keep the connection active for up to 30 days)

### Cursor

Add to `.cursor/mcp.json` (or Cursor Settings → MCP):

```json
{
  "mcpServers": {
    "agenticos-specialists": {
      "url": "https://mcp.agenticos.hk/specialists"
    }
  }
}
```

Or use the stdio bridge with `--role` and `AGENTICOS_API_KEY` (see below).

### OpenAI Codex CLI

```bash
codex mcp add agenticos-specialists --url https://mcp.agenticos.hk/specialists
```

### Grok

Add a remote MCP server in your Grok connector settings pointing to:

- **Streamable HTTP URL:** `https://mcp.agenticos.hk/specialists` (or `https://mcp.agenticos.hk/r/<roleId>` for a single specialist)
- **Auth:** OAuth 2.1 + PKCE, or Bearer token using an `aosk_...` API key

---

## Single-Specialist Mode (`--role` + `AGENTICOS_API_KEY`)

For headless automations, CI, or pinning an MCP client to a single specialist endpoint (`https://mcp.agenticos.hk/r/<roleId>`), pass `--role <roleId>` with `AGENTICOS_API_KEY` (`aosk_...`):

```bash
AGENTICOS_API_KEY=aosk_... npx -y @agenticos-stack/specialists-mcp --role quotation
```

Or configure in `mcp.json`:

```json
{
  "mcpServers": {
    "agenticos-quotation": {
      "command": "npx",
      "args": ["-y", "@agenticos-stack/specialists-mcp", "--role", "quotation"],
      "env": {
        "AGENTICOS_API_KEY": "aosk_your_key_here"
      }
    }
  }
}
```

---

## OAuth 2.1, 30-Day `allow_refresh` & No `offline_access`

AgenticOS Specialists MCP uses **OAuth 2.1 + PKCE (`S256`)** with RFC 9728 protected-resource discovery and RFC 7591 Dynamic Client Registration:

- **No `offline_access` scope:** AgenticOS deliberately does **not** advertise or accept `offline_access`. This CLI strips `offline_access` if ever encountered and never requests it.
- **30-day `allow_refresh` renewal:** Public clients register with `grant_types: ["authorization_code", "refresh_token"]`. When the user ticks `allow_refresh` on the AgenticOS consent screen, the server issues an opt-in, rotating `mcp_rt_` refresh token capped at 30 days.
- **Automatic rotation & retry:** Credentials are stored at `~/.config/agenticos-specialists-mcp/credentials.json` (`chmod 600`). The stdio bridge automatically rotates `mcp_rt_` before access-token expiry and retries once on HTTP `401`.

### OAuth 2.1 Scopes

| Scope | Availability | Capability |
| --- | --- | --- |
| `specialists.read` | Consumer (default) | List specialists, inspect skills, and view schedules. |
| `specialists.run` | Consumer (default) | Run specialist tasks and hire free-hire specialists. |
| `memory.read` | Consumer (default) | Recall persistent Tier 2 memories for a specialist. |
| `memory.write` | Consumer (default) | Store or delete persistent Tier 2 memories. |
| `schedules.read` | Consumer (default) | List reminders and recurring runs across authorized specialists. |
| `schedules.write` | Consumer (default) | Create, pause, resume, edit, or delete schedules. |
| `specialists.author.read` | Hub opt-in (`--author` / `--scopes`) | List owned specialists/drafts, read draft bundles, inspect secret metadata, validate drafts, list preview links, and read draft SEP-2640 skills. |
| `specialists.author.write` | Hub opt-in (`--author` / `--scopes`) | Create/update drafts, upsert/delete bundled `functions[]` and Canvas `templates[]`, configure `miniApp`, and create/revoke preview links (all mutations require signed-in confirmation). |
| `specialists.author.test` | Hub opt-in (`--author` / `--scopes`) | Execute bundled functions (`test_specialist_function`), run trainer proposals (`train_specialist`), and run regression evals (`evaluate_specialist`) or draft calls (`call_specialist(draft: true)`). |

Default consumer logins (`agenticos-specialists-mcp login`) stay least-privilege and omit `specialists.author.*` even when advertised by the Hub metadata. Opt in explicitly only when you intend to author specialists:

```bash
# Opt in to all three Hub authoring scopes (specialists.author.read/.write/.test)
npx -y @agenticos-stack/specialists-mcp login --author

# Or request an exact comma- or space-separated scope list (e.g. read-only authoring)
npx -y @agenticos-stack/specialists-mcp login --scopes specialists.read,specialists.author.read
```

> Authoring scopes are Hub-only (`https://mcp.agenticos.hk/specialists`) and are not available on single-specialist `/r/<roleId>` endpoints.

---

## CLI Commands

```bash
agenticos-specialists-mcp --demo                                        # Zero-signup HK sandbox over stdio
agenticos-specialists-mcp login [--author] [--scopes <list>] [--role <id> | --url <url>]
                                                                        # OAuth 2.1 + PKCE browser login
agenticos-specialists-mcp status [--role <id> | --url <url>]            # Inspect saved OAuth / API-key status
agenticos-specialists-mcp logout [--role <id> | --url <url>]            # Remove saved OAuth credentials
agenticos-specialists-mcp [--role <id> | --url <url>]                   # Bridge stdio JSON-RPC to remote HTTP
```

---

## Hub Tools Reference (12 Consumer Tools)

<!-- BEGIN TOOL TABLE -->
| Tool | Effect | Summary |
| --- | --- | --- |
| `list_specialists` | read | List available specialists (optionally filtered by category or limit). |
| `list_my_agents` | read | List specialists currently hired in the account or demo sandbox. |
| `hire_specialist` | write | Activate or request an entitlement pass for a specialist. |
| `call_specialist` | write | Ask or run a task on any specialist (sync reply or async `run_id`). |
| `get_run_status` | read | Poll the status and deliverable summary of a specialist run by `run_id`. |
| `list_skills` | read | List bundled skills and playbooks exposed by a specialist. |
| `memory_recall` | read | Recall persistent Tier 2 memories for a specialist. |
| `memory_store` | write | Store or update a persistent Tier 2 memory entry for a specialist. |
| `memory_delete` | write | Delete a persistent Tier 2 memory entry for a specialist. |
| `list_schedules` | read | List reminders and recurring runs across hired specialists. |
| `create_schedule` | write | Create a reminder or recurring scheduled run for a specialist. |
| `update_schedule` | write | Pause, resume, edit, or delete an existing specialist schedule. |
<!-- END TOOL TABLE -->

> **Single-specialist endpoint (`/r/<roleId>`):** Dedicated role endpoints expose `ask`, `run_task`, `get_run_status`, `list_skills`, `memory_recall`, `memory_store`, `memory_delete`, `list_schedules`, `create_schedule`, and `update_schedule`.

---

## SEP-2640 Skills & Workflow Prompts over MCP

The live remote endpoints (`https://mcp.agenticos.hk/specialists` and `https://mcp.agenticos.hk/r/<roleId>`) expose machine-readable skills via **SEP-2640** (`skills/list`, `skills/get`) and standard MCP resources (`resources/list`, `resources/templates/list`, `resources/read`):

| Skill URI | Endpoint & Scope | Contents |
| --- | --- | --- |
| `skill://agenticos-specialists/SKILL.md` | Hub (always readable) | Consumer Hub guide: discovering, hiring, calling specialists, schedules, Tier 2 memory, and reading bundled skills. |
| `skill://agenticos-specialist-dev/SKILL.md` | Hub (always readable) | Specialist authoring guide + companion references (`references/chat-surfaces.md`, `references/visual-standards.md`, `references/tool-architecture.md`, `references/sandbox-and-miniapp.md`). |
| `skill://specialists/<slug>/<skill>/SKILL.md` | Hub & `/r/<slug>` (hired/entitled) | Bundled skills and playbooks for each hired/entitled specialist visible to your account. |
| `skill://drafts/<slug>/<skill>/SKILL.md` | Hub (`specialists.author.read`) | Bundled skills from your owned specialist drafts. |

The Hub also registers two MCP workflow prompts (`prompts/list`, `prompts/get`):

- **`design-specialist`** (`goal`, optional `vertical`): Guides an AI coding agent step-by-step using `skill://agenticos-specialist-dev/SKILL.md` — choosing Tier 1/2 bundled capabilities over platform custom tools, respecting the Chat Portal Chrome Freeze, applying Option A visual tokens, and building via MCP authoring tools.
- **`review-specialist-bundle`** (`slug`): Audits an owned draft for sandbox CSP violations, Option A visual compliance, bilingual EN/`zh-HK` coverage, eval cases, and Chat Chrome boundaries.

---

## Specialist Authoring over MCP (17 Tools, Opt-In Hub)

Sign in with `--author` (or authorize `specialists.author.read`, `specialists.author.write`, and `specialists.author.test` via OAuth on `https://mcp.agenticos.hk/specialists`) to build, test, validate, and preview private specialist drafts directly from your MCP client. All write operations and credit/sandbox executions require signed-in confirmation and optimistic `revision` matching; draft edits are refused while active preview links exist (revoke preview links first).

| Tool | Scope | Summary |
| --- | --- | --- |
| `list_my_specialists` | `specialists.author.read` | List specialists owned by the account, including drafts. |
| `get_specialist_draft` | `specialists.author.read` | Read effective draft, revision, instructions, skills, knowledge, evals, capabilities, canvas config, functions, templates, mini-app, external tool metadata, and secret names (never values). |
| `create_specialist_draft` | `specialists.author.write` | Create a private specialist draft (EN + `zh-HK` summaries, optional `capabilities` and `canvas` config). |
| `update_specialist_draft` | `specialists.author.write` | Patch instructions, skills, knowledge, evals, `capabilities`, or `canvas` config on the current revision. |
| `upsert_specialist_function` | `specialists.author.write` | Add or replace a Tier 2 bundled JS/TS function (up to 8/specialist, 256 KiB/fn, 512 KiB total, up to 4 public `allowedHosts`). |
| `delete_specialist_function` | `specialists.author.write` | Remove a bundled function by name. |
| `test_specialist_function` | `specialists.author.test` | Execute a bundled function from the exact draft revision in the isolated sandbox loader (resolving host-pinned Partner Secrets server-side). |
| `upsert_specialist_template` | `specialists.author.write` | Add or replace a bundled Canvas template (`html`, `md`, or `css`); HTML is validated against sandbox CSP and Option A rules. |
| `delete_specialist_template` | `specialists.author.write` | Remove a bundled Canvas template by `id`. |
| `set_specialist_mini_app` | `specialists.author.write` | Set, update, or clear (`clear: true`) the bundled `miniApp` (`app/*.html`, <= 200 KiB), validated against zero-CDN sandbox CSP and bridge rules. |
| `list_specialist_secrets` | `specialists.author.read` | List configured Partner Secret metadata (`name`, `pinnedHost`, `headerName`, `last4`) — never returns plaintext values. |
| `validate_specialist` | `specialists.author.read` | Static validation of the draft, including sandbox HTML/CSP checks, tool-policy warnings, and CLI graduation steps. |
| `train_specialist` | `specialists.author.test` | Ask the trainer to propose prompt/skill/routing revisions from feedback (save explicitly via `update_specialist_draft`). |
| `evaluate_specialist` | `specialists.author.test` | Run static or confirmed live regression evaluations against the exact draft revision (never publishes). |
| `create_specialist_preview` | `specialists.author.write` | Create a private draft preview link (`label`, `expiresInHours`, `maxRedemptions`, `guest`). |
| `list_specialist_previews` | `specialists.author.read` | List active and recent preview links for an owned specialist. |
| `revoke_specialist_preview` | `specialists.author.write` | Revoke an existing private preview link. |

### Architecture Guardrails & Graduating to `@agenticos-stack/cli`

- **Strict 3-Tier Agent-Bundled Tool Policy:** Prefer (1) existing horizontal `capabilities.*`, then (2) **Tier 2 agent-bundled** `functions[]`, `miniApp`, and Canvas `templates[]`, and use (3) external `tools[]` (`http_get`/`mcp`) only when private backends or compute exceed sandbox limits. Never add specialist-specific custom tools to platform code.
- **Chat Portal Chrome Freeze & Option A Visual Standard:** Specialist controls stay inside the sandboxed `miniApp` or Canvas deliverable (via `window.agenticosCanvas`) — never in Chat header/composer/canvas chrome. Use the Option A cool-zinc tokens injected by `/canvas-tokens.css` (`#fafafa` paper, `#ffffff` panel, `#18181b` ink, `#52525b` soft ink, `#e7e7ea` line, `#f5b544` accent) with zero external CDN links, bilingual EN/`zh-HK`, and `360px`-to-desktop responsive layout.
- **Graduate to `@agenticos-stack/cli` (`agenticos pull <slug>`):** MCP authoring never accepts plaintext secrets, never uploads raster avatars (`512×512` PNG/WebP) or binary `miniApp.assets[]`, and never publishes drafts. Pull your draft into a local workspace with [`@agenticos-stack/cli`](https://www.npmjs.com/package/@agenticos-stack/cli) to finish release steps:

```bash
npx -y @agenticos-stack/cli pull <slug>
# Configure host-pinned Partner Secrets (`agenticos secrets set`), add raster avatars or binary mini-app assets,
# iterate locally (`agenticos dev`), and submit/publish (`agenticos publish`).
```

---

## Glama Listing & Online Inspector

Browse all 12 tools, inspect the tool quality score (**TDQS Grade A**), and test the server online with [MCP Inspector](https://glama.ai/mcp/inspector) before installing:

- **Glama Server Listing:** [agenticos-stack/specialists-mcp](https://glama.ai/mcp/servers/agenticos-stack/specialists-mcp)
- **Glama Remote Connector:** [hk.agenticos/specialists](https://glama.ai/mcp/connectors/hk.agenticos/specialists)

[![agenticos-stack/specialists-mcp MCP server](https://glama.ai/mcp/servers/agenticos-stack/specialists-mcp/badges/score.svg)](https://glama.ai/mcp/servers/agenticos-stack/specialists-mcp)

---

## Development & Verification

```bash
npm install
npm run typecheck
npm run build
npm test
npm run verify:readme
```

## License

[MIT](./LICENSE) — DeepWork Limited / AgenticOS
