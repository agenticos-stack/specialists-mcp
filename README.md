# AgenticOS Specialists MCP (`@agenticos-stack/specialists-mcp`)

Official open-source Model Context Protocol (MCP) server, OAuth 2.1 + PKCE / API-key stdio bridge, and zero-signup local `--demo` sandbox for **AgenticOS Specialists**.

Connect **Claude**, **ChatGPT**, **Cursor**, **OpenAI Codex CLI**, **Grok**, or any MCP client to your hired Hong Kong & global AI specialists, Tier 2 persistent memory, bundled skills, and scheduled reminders/runs.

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

| Scope | Capability |
| --- | --- |
| `specialists.read` | List specialists, inspect skills, and view schedules. |
| `specialists.run` | Run specialist tasks and create/update/delete schedules. |
| `memory.read` | Recall persistent Tier 2 memories for a specialist. |
| `memory.write` | Store or delete persistent Tier 2 memories. |

---

## CLI Commands

```bash
agenticos-specialists-mcp --demo                            # Zero-signup HK sandbox over stdio
agenticos-specialists-mcp login [--role <id> | --url <url>] # OAuth 2.1 + PKCE browser login
agenticos-specialists-mcp status [--role <id> | --url <url>]# Inspect saved OAuth / API-key status
agenticos-specialists-mcp logout [--role <id> | --url <url>]# Remove saved OAuth credentials
agenticos-specialists-mcp [--role <id> | --url <url>]       # Bridge stdio JSON-RPC to remote HTTP
```

---

## Hub Tools Reference (12 Tools)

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
