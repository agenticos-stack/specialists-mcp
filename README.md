# AgenticOS Specialists MCP (`@agenticos-stack/specialists-mcp`)

Official open-source Model Context Protocol (MCP) server, OAuth 2.1 + PKCE / API-key stdio bridge, and zero-signup local `--demo` sandbox for **AgenticOS Specialists**.

Connect **Claude**, **ChatGPT**, **Cursor**, **OpenAI Codex CLI**, **Grok**, or any MCP client to your hired Hong Kong & global AI specialists, Tier 2 persistent memory, **4-layer Skills over MCP** (instructions, progressive-disclosure `list_skills`/`get_skill`, MCP resources & prompts, and SEP-2640), scheduled reminders/runs, bundled specialist functions, Linked WhatsApp workflows, and dedicated specialist authoring.

- **Canonical Consumer Hub Endpoint (OAuth 2.1 + PKCE):** `https://mcp.agenticos.hk/specialists`
- **Canonical Single-Specialist Endpoint (OAuth 2.1 + PKCE or `aosk_` API key):** `https://mcp.agenticos.hk/r/<roleId>` *(compatibility proxy: `https://chat.agenticos.hk/r/<roleId>`)*
- **Canonical Authoring Endpoint (OAuth 2.1 + PKCE, `--author`):** `https://mcp.agenticos.hk/author`
- **Official MCP Registry:** `hk.agenticos/specialists`
- **Product & Setup Guide:** https://agenticos.hk/en/mcp/
- **AI Agent Setup Skill (`skill.md`):** https://agenticos.hk/mcp/skill.md
- **Documentation:** https://docs.agenticos.hk/specialists-mcp/
- **Companion Repo (Enterprise Workspace MCP — Tasks / `if_rev` SOP Wiki / WABA / `@guard`):** [`agenticos-stack/workspace-mcp`](https://github.com/agenticos-stack/workspace-mcp) ([Enterprise Overview](https://agenticos.hk/en/enterprise/#workspace-mcp))

---

## Try Immediately Without an Account (`--demo` Sandbox)

Run 3 sample Hong Kong specialists (`quotation`, `meeting-scribe`, `digital-marketer`), all **13 demo tools**, and **all 4 layers of Skills over MCP** (`instructions`, metadata-only `list_skills` + progressive-disclosure `get_skill`, `skill://` `resources/*` + `prompts/*`, and SEP-2640 `skills/list` + `skills/get`) in memory over real stdio JSON-RPC — zero signup, zero API keys, zero network calls:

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

## 3 Canonical Endpoints

| Endpoint | CLI Flag | Auth | Purpose |
| --- | --- | --- | --- |
| `https://mcp.agenticos.hk/specialists` | *(default)* | OAuth 2.1 + PKCE (or unrestricted `aosk_`) | Consumer Hub: discover & hire specialists, onboarding/top-ups (`get_account_status`, `create_topup_checkout_link`), call any hired specialist, manage memory/schedules, and inspect/call exposed bundled functions (`list_specialist_functions`, `call_specialist_function`). |
| `https://mcp.agenticos.hk/r/<roleId>` | `--role <roleId>` | OAuth 2.1 + PKCE **or** scoped `aosk_` API key | Dedicated Single-Specialist Server: role-focused `ask`/`run_task`, direct `fn_<name>` tools for `mcpExpose: true` bundled functions, Linked WhatsApp pairing/read/triage/safe-draft tools (when enabled), and role-scoped skills & prompts. Pasting `https://chat.agenticos.hk/r/<roleId>` also proxies cleanly to this MCP endpoint. |
| `https://mcp.agenticos.hk/author` | `--author` | OAuth 2.1 + PKCE (`specialists.author.*`) | Dedicated Partner Authoring Server: all **19** authoring tools, owned draft skills (`skill://drafts/...`), `skill://agenticos-specialist-dev/SKILL.md`, and `design-specialist` / `review-specialist-bundle` prompts. |

---

## Client Setup

### Claude (Claude Desktop & Claude Code)

```bash
# Consumer Hub — Streamable HTTP (OAuth 2.1 + PKCE, recommended)
claude mcp add --transport http agenticos-specialists https://mcp.agenticos.hk/specialists

# Single Specialist — Streamable HTTP (OAuth 2.1 + PKCE)
claude mcp add --transport http agenticos-quotation https://mcp.agenticos.hk/r/quotation

# Specialist Authoring — Streamable HTTP (OAuth 2.1 + PKCE)
claude mcp add --transport http agenticos-author https://mcp.agenticos.hk/author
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

Add a custom MCP connector in **Settings → Connectors** using any canonical Streamable HTTP endpoint:

- **URL:** `https://mcp.agenticos.hk/specialists` (or `https://mcp.agenticos.hk/r/<roleId>` for one specialist)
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

Or use the stdio bridge with `--role` or `--author` (see below).

### OpenAI Codex CLI

```bash
codex mcp add agenticos-specialists --url https://mcp.agenticos.hk/specialists
```

### Grok

Add a remote MCP server in your Grok connector settings pointing to:

- **Streamable HTTP URL:** `https://mcp.agenticos.hk/specialists` (or `https://mcp.agenticos.hk/r/<roleId>` for a single specialist)
- **Auth:** OAuth 2.1 + PKCE, or Bearer token using an `aosk_...` API key

---

## Single-Specialist Mode (`--role`: OAuth 2.1 or `AGENTICOS_API_KEY`)

Single-specialist endpoints (`https://mcp.agenticos.hk/r/<roleId>`) support **both** interactive OAuth 2.1 + PKCE (recommended for personal clients and capability-rich specialists such as Linked WhatsApp) and headless `AGENTICOS_API_KEY` (`aosk_...`) tokens for CI/automations:

Use one account at a time. If a role has a saved login and `AGENTICOS_API_KEY` is set, the bridge stops rather than guessing which account to charge. Unset the variable for OAuth, or `logout --role <roleId>` before using the key. Logging out does not cancel scheduled runs.

```bash
# Interactive OAuth 2.1 + PKCE login scoped to Growth OS
npx -y @agenticos-stack/specialists-mcp login --role growth-os-agent
npx -y @agenticos-stack/specialists-mcp status --role growth-os-agent
npx -y @agenticos-stack/specialists-mcp --role growth-os-agent

# Authorize on another device (official single-role resources only)
npx -y @agenticos-stack/specialists-mcp login --role growth-os-agent --device

# Opt in to memory and schedules; --scopes replaces the entire default list
npx -y @agenticos-stack/specialists-mcp login --role growth-os-agent --scopes specialists.read,specialists.run,memory.read,memory.write,schedules.read,schedules.write

# Headless / CI mode with a role-scoped aosk_... API key
AGENTICOS_API_KEY=aosk_... npx -y @agenticos-stack/specialists-mcp --role quotation
```

For an official `login --role <slug>` in an SSH session, the CLI automatically uses device login and prints the verification instructions to stderr. Approve on a browser you trust after checking the account and specialist; never share the code. Use `--loopback` to explicitly select the local browser callback instead, or `--device` to choose device login manually. Local terminals retain the loopback default. Custom `--url`, Hub and `--author` logins are never switched automatically. If a loopback callback times out, the CLI suggests a device command for eligible roles; reapply any explicit `--scopes` on retry. Both flows request the same scopes, and memory and schedules remain opt-in.

Role login automatically checks `get_account_status` without running a task. `status --role` or `diagnose --role` checks readiness again and shows suggested starter prompts. If the specialist is not hired or the account is not ready, follow the returned next step in AgenticOS Chat. A free hire does **not** mean model calls are free: runs use chat credits. Nothing runs automatically. Logging out removes local credentials but does not stop schedules; manage or pause them separately.

After tool discovery, the bridge can recover interrupted `ask` and `run_task` calls on compatible single-specialist servers. It reuses the original idempotency key once if the receipt is lost and checks `get_run_status` for an accepted run. Keep the same connection and inputs when recovering a request. A new key means a new billable request. Cancelling a client request stops recovery; it does not undo work the server has already accepted.

Or configure in `mcp.json` (omit `env` after running `login --role quotation` to use saved OAuth credentials):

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

## Dedicated Authoring Mode (`--author`)

Pass `--author` to route `login`, `status`, `logout`, and stdio bridging directly to the canonical Authoring endpoint (`https://mcp.agenticos.hk/author`):

```bash
# Authenticate to https://mcp.agenticos.hk/author with specialists.author.* scopes
npx -y @agenticos-stack/specialists-mcp login --author

# Bridge stdio JSON-RPC to https://mcp.agenticos.hk/author
npx -y @agenticos-stack/specialists-mcp --author

# Override exact scopes on /author (for example read-only draft inspection)
npx -y @agenticos-stack/specialists-mcp login --author --scopes specialists.read,specialists.author.read

# Backward-compat: explicitly target Hub /specialists with --url
npx -y @agenticos-stack/specialists-mcp login --author --url https://mcp.agenticos.hk/specialists
```

---

## OAuth 2.1, 30-Day `allow_refresh` & No `offline_access`

AgenticOS Specialists MCP uses **OAuth 2.1 + PKCE (`S256`)** with RFC 9728 protected-resource discovery and RFC 7591 Dynamic Client Registration:

- **No `offline_access` scope:** AgenticOS deliberately does **not** advertise or accept `offline_access`. This CLI strips `offline_access` if ever encountered and never requests it.
- **30-day `allow_refresh` renewal:** Public clients register with `grant_types: ["authorization_code", "refresh_token"]`. When the user ticks `allow_refresh` on the AgenticOS consent screen, the server issues an opt-in, rotating `mcp_rt_` refresh token capped at 30 days.
- **Automatic rotation & retry:** Credentials are stored at `~/.config/agenticos-specialists-mcp/credentials.json` (`chmod 600`), keyed per resource URL (`/specialists`, `/r/<roleId>`, `/author`). The stdio bridge automatically rotates `mcp_rt_` before access-token expiry and retries once on HTTP `401`.

### OAuth 2.1 Scopes

| Scope | Availability | Capability |
| --- | --- | --- |
| `specialists.read` | Consumer (default) | List specialists, inspect skills (`list_skills`, `get_skill`), and check run status. |
| `specialists.run` | Consumer (default) | Run specialist tasks (`call_specialist`, `ask`, `run_task`) and activate HK$0 `free_hire` specialists. |
| `memory.read` | Consumer (opt-in) | Recall persistent Tier 2 memories for a specialist. |
| `memory.write` | Consumer (opt-in) | Store or delete persistent Tier 2 memories. |
| `schedules.read` | Consumer (opt-in) | List reminders and recurring runs across authorized specialists. |
| `schedules.write` | Consumer (opt-in) | Create, pause, resume, edit, or delete schedules. |
| `wallet.read` | Hub & `/r/<roleId>` | Inspect hired roles, `purchased_tokens` vs `promo_tokens` balances, and token packs (`get_account_status`). |
| `billing.checkout` | Hub & `/r/<roleId>` | Generate Stripe Checkout top-up links (`create_topup_checkout_link`; zero silent charging). |
| `specialists.functions.read` | Hub & `/r/<roleId>` | Discover `mcpExpose: true` bundled specialist functions (`list_specialist_functions`). |
| `specialists.functions.run` | Hub & `/r/<roleId>` | Execute `mcpExpose: true` bundled functions (`fn_<name>` on `/r/<roleId>`, `call_specialist_function` on Hub; non-`readOnly` functions require confirmation). |
| `whatsapp.connect` / `whatsapp.read` / `whatsapp.draft` | WhatsApp-enabled `/r/<roleId>` | Linked WhatsApp pairing, read/search/enquiry triage, and safe human-reviewed reply drafts (`?inbox=whatsapp&draft=<id>`). |
| `specialists.author.read` | Authoring (`/author`, `--author`) | List owned specialists/drafts, read draft bundles, inspect secret metadata, validate drafts, list preview links, and read draft skills. |
| `specialists.author.write` | Authoring (`/author`, `--author`) | Create/update drafts, upsert skills (`upsert_specialist_skill`), functions, templates, `miniApp`, `storage` (`set_specialist_storage`), and preview links (all mutations require confirmation). |
| `specialists.author.test` | Authoring (`/author`, `--author`) | Execute bundled functions (`test_specialist_function`), run trainer proposals (`train_specialist`), and run regression evals (`evaluate_specialist`) or draft calls (`call_specialist(draft: true)`). |

Default consumer and Hub logins request only `specialists.read` and `specialists.run`. Use `login --author` to authenticate directly against `https://mcp.agenticos.hk/author`, or `--scopes <list>` to override the exact scope list.

---

## CLI Commands

```bash
agenticos-specialists-mcp --demo                                        # Zero-signup HK sandbox (4-layer Skills) over stdio
agenticos-specialists-mcp login [--author | --role <id> | --url <url>] [--device | --loopback] [--scopes <list>]
                                                                        # OAuth 2.1 + PKCE browser login
agenticos-specialists-mcp status [--author | --role <id> | --url <url>] # Inspect credentials and role readiness
agenticos-specialists-mcp diagnose --role <id>                         # Check readiness without running a task
agenticos-specialists-mcp logout [--author | --role <id> | --url <url>] # Remove saved OAuth credentials
agenticos-specialists-mcp [--author | --role <id> | --url <url>]        # Bridge stdio JSON-RPC to remote HTTP
```

---

## Demo & Core Hub Tools Reference (13 Tools)

<!-- BEGIN TOOL TABLE -->
| Tool | Effect | Summary |
| --- | --- | --- |
| `list_specialists` | read | List available specialists (optionally filtered by category or limit). |
| `list_my_agents` | read | List specialists currently hired in the account or demo sandbox. |
| `hire_specialist` | write | Activate or request an entitlement pass for a specialist. |
| `call_specialist` | write | Ask or run a task on any specialist (sync reply or async `run_id`). |
| `get_run_status` | read | Poll the status and deliverable summary of a specialist run by `run_id`. |
| `list_skills` | read | List compact skill metadata (slug, URI, title, description) without dumping full bodies. |
| `get_skill` | read | Read one skill's full `SKILL.md` body or companion `references/<file>` on demand. |
| `memory_recall` | read | Recall persistent Tier 2 memories for a specialist. |
| `memory_store` | write | Store or update a persistent Tier 2 memory entry for a specialist. |
| `memory_delete` | write | Delete a persistent Tier 2 memory entry for a specialist. |
| `list_schedules` | read | List reminders and recurring runs across hired specialists. |
| `create_schedule` | write | Create a reminder or recurring scheduled run for a specialist. |
| `update_schedule` | write | Pause, resume, edit, or delete an existing specialist schedule. |
<!-- END TOOL TABLE -->

> **Additional live Hub tools:** `get_account_status`, `create_topup_checkout_link`, `list_specialist_functions`, and `call_specialist_function`.
>
> **Single-specialist endpoint (`/r/<roleId>`):** Exposes `ask`, `run_task`, `get_run_status`, `list_skills`, `get_skill`, `get_account_status`, `create_topup_checkout_link`, `activate_free_specialist`, `memory_recall`, `memory_store`, `memory_delete`, `list_schedules`, `create_schedule`, `update_schedule`, direct `fn_<name>` tools for `mcpExpose: true` bundled functions, and (on WhatsApp-enabled roles) `whatsapp_*` pairing/read/search/triage/safe-draft tools.

---

## 4-Layer Skills over MCP (Live Endpoints & `--demo`)

All three canonical remote endpoints (`/specialists`, `/r/<roleId>`, `/author`) **and** the local `--demo` sandbox expose skills through a unified 4-layer stack backed by a single entitlement-checked `SkillSource`:

1. **Layer 1 — `McpServer({ instructions })`:** Concise server instructions returned during `initialize` so every MCP client immediately knows the progressive-disclosure workflow and safety rules.
2. **Layer 2 — Universal Progressive-Disclosure Tools (`list_skills` + `get_skill`):** `list_skills` returns compact metadata only (slug, `skill://` URI, kind, title, description — never full Markdown bodies); `get_skill({ skill, role_id?, file? })` loads one `SKILL.md` or companion `references/<file>` document on demand. Works in every MCP client regardless of resource/extension support.
3. **Layer 3 — Standard MCP Resources & Prompts (`resources/*` + `prompts/*`):** Exposes `skill://...` URIs via `resources/list`, `resources/templates/list`, and `resources/read`, plus workflow prompts via `prompts/list` and `prompts/get` (`design-specialist` and `review-specialist-bundle` on `/author`, `triage-whatsapp-inbox` on WhatsApp-enabled `/r/<roleId>`, and `draft-hk-quotation` / `structure-bilingual-minutes` in `--demo`).
4. **Layer 4 — SEP-2640 Native Skills (`skills/list` + `skills/get`):** Exposes `io.modelcontextprotocol/skills` entries with SHA-256 digests, byte sizes, and YAML frontmatter.

| Skill URI | Endpoint & Visibility | Contents |
| --- | --- | --- |
| `skill://agenticos-specialists/SKILL.md` | Hub & `--demo` | Consumer guide: discovering, hiring, calling specialists, onboarding, schedules, Tier 2 memory, and progressive skill reading. |
| `skill://agenticos-specialist-dev/SKILL.md` | `/author` & Hub | Specialist authoring guide + companion references (`references/chat-surfaces.md`, `references/visual-standards.md`, `references/tool-architecture.md`, `references/sandbox-and-miniapp.md`). |
| `skill://agenticos-capabilities/whatsapp/SKILL.md` | WhatsApp-enabled `/r/<slug>` | `whatsapp-playbook`: onboarding, 24h trial vs pass billing, QR/phone pairing, draft-only human review (`?inbox=whatsapp&draft=<id>`), and prompt-injection hygiene. |
| `skill://specialists/<slug>/<skill>/SKILL.md` | Hub, `/r/<slug>` & `--demo` | Bundled skills with `mcpVisibility: "entitled"` (default) for hired/entitled specialists. Skills marked `mcpVisibility: "private"` stay hidden from all 4 MCP layers while remaining active inside server-side `ask`. |
| `skill://drafts/<slug>/<skill>/SKILL.md` | `/author` & Hub (`specialists.author.read`) | Bundled skills from your owned specialist drafts. |

---

## Specialist Authoring over MCP (19 Tools, `/author` or Opt-In Hub)

Connect to `https://mcp.agenticos.hk/author` (`--author`) with `specialists.author.read`, `specialists.author.write`, and `specialists.author.test` to build, test, validate, and preview private specialist drafts directly from your MCP client. All write operations and credit/sandbox executions require signed-in confirmation and optimistic `revision` matching; draft edits are refused while active preview links exist (revoke preview links first).

| Tool | Scope | Summary |
| --- | --- | --- |
| `list_my_specialists` | `specialists.author.read` | List specialists owned by the account, including drafts. |
| `get_specialist_draft` | `specialists.author.read` | Read effective draft, revision, instructions, skills, knowledge, evals, capabilities, canvas config, functions, templates, mini-app, storage, external tool metadata, and secret names (never values). |
| `create_specialist_draft` | `specialists.author.write` | Create a private specialist draft (EN + `zh-HK` summaries, optional `capabilities` and `canvas` config). |
| `update_specialist_draft` | `specialists.author.write` | Patch instructions, skills, knowledge, evals, `capabilities`, or `canvas` config on the current revision. |
| `upsert_specialist_skill` | `specialists.author.write` | Add or update a bundled Markdown skill on the current draft revision with optional `mcp_visibility: "entitled" \| "private"`. |
| `upsert_specialist_function` | `specialists.author.write` | Add or replace a Tier 2 bundled JS/TS function (up to 8/specialist, 256 KiB/fn, 512 KiB total, up to 4 public `allowedHosts`; supports `mcp_expose: true` with strict Draft-7 JSON Schema, incompatible with `thread_state: true`). |
| `delete_specialist_function` | `specialists.author.write` | Remove a bundled function by name. |
| `test_specialist_function` | `specialists.author.test` | Execute a bundled function from the exact draft revision in the isolated sandbox loader (resolving host-pinned Partner Secrets server-side). |
| `upsert_specialist_template` | `specialists.author.write` | Add or replace a bundled Canvas template (`html`, `md`, or `css`); HTML is validated against sandbox CSP and Option A rules. |
| `delete_specialist_template` | `specialists.author.write` | Remove a bundled Canvas template by `id`. |
| `set_specialist_mini_app` | `specialists.author.write` | Set, update, or clear (`clear: true`) the bundled `miniApp` (`app/*.html`, <= 200 KiB), validated against zero-CDN sandbox CSP and bridge rules. |
| `set_specialist_storage` | `specialists.author.write` | Set, update, or clear (`clear: true`) declarative `app-storage/v1` per-user SQLite (`SpecialistDataDO`) descriptor and contiguous migrations (auto-computes `sha256` and syncs `capabilities.appStorage`). |
| `list_specialist_secrets` | `specialists.author.read` | List configured Partner Secret metadata (`name`, `pinnedHost`, `headerName`, `last4`) — never returns plaintext values. |
| `validate_specialist` | `specialists.author.read` | Static validation of the draft, including sandbox HTML/CSP checks, tool-policy warnings, and CLI graduation steps. |
| `train_specialist` | `specialists.author.test` | Ask the trainer to propose prompt/skill/routing revisions from feedback (save explicitly via `update_specialist_draft`). |
| `evaluate_specialist` | `specialists.author.test` | Run static or confirmed live regression evaluations against the exact draft revision (never publishes). |
| `create_specialist_preview` | `specialists.author.write` | Create a private draft preview link (`label`, `expiresInHours`, `maxRedemptions`, `guest`). |
| `list_specialist_previews` | `specialists.author.read` | List active and recent preview links for an owned specialist. |
| `revoke_specialist_preview` | `specialists.author.write` | Revoke an existing private preview link. |

### Architecture Guardrails & Graduating to `@agenticos-stack/cli`

- **Strict 3-Tier Agent-Bundled Tool Policy:** Prefer (1) existing horizontal `capabilities.*`, then (2) **Tier 2 agent-bundled** `functions[]`, declarative `storage` (`capabilities.appStorage`), `miniApp`, and Canvas `templates[]`, and use (3) external `tools[]` (`http_get`/`mcp`) only when private backends or compute exceed sandbox limits. Never add specialist-specific custom tools to platform code.
- **Chat Portal Chrome Freeze & Option A Visual Standard:** Specialist controls stay inside the sandboxed `miniApp` or Canvas deliverable (via `window.agenticosCanvas`) — never in Chat header/composer/canvas chrome. Use the Option A cool-zinc tokens injected by `/canvas-tokens.css` (`#fafafa` paper, `#ffffff` panel, `#18181b` ink, `#52525b` soft ink, `#e7e7ea` line, `#f5b544` accent) with zero external CDN links, bilingual EN/`zh-HK`, and `360px`-to-desktop responsive layout.
- **Graduate to `@agenticos-stack/cli` (`agenticos pull <slug>`):** MCP authoring never accepts plaintext secrets, never uploads raster avatars (`512×512` PNG/WebP) or binary `miniApp.assets[]`, and never publishes drafts. Pull your draft into a local workspace with [`@agenticos-stack/cli`](https://www.npmjs.com/package/@agenticos-stack/cli) to finish release steps:

```bash
npx -y @agenticos-stack/cli pull <slug>
# Configure host-pinned Partner Secrets (`agenticos secrets set`), add raster avatars or binary mini-app assets,
# iterate locally (`agenticos dev`), and submit/publish (`agenticos publish`).
```

---

## Glama Listing & Online Inspector

Browse all 13 demo tools, inspect the tool quality score (**TDQS Grade A**), and test all 4 Skills over MCP layers online with [MCP Inspector](https://glama.ai/mcp/inspector) before installing:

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
