#!/usr/bin/env node
import { readFileSync, realpathSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  DEFAULT_API_KEY_ENV,
  loadStoredCredentials,
  loginSpecialistsMcpOAuth,
  refreshStoredAccessToken,
  removeStoredCredential,
  resolveAuth,
} from "./oauth.js";
import { startSpecialistsMcpDemoStdio, startSpecialistsMcpRemoteStdio } from "./stdio.js";

export const DEFAULT_SPECIALISTS_MCP_URL = "https://mcp.agenticos.hk/specialists";
export const DEFAULT_SPECIALISTS_ROLE_BASE_URL = "https://mcp.agenticos.hk/r";
export const DEFAULT_SPECIALISTS_AUTHOR_MCP_URL = "https://mcp.agenticos.hk/author";

function readPackageVersion(): string {
  try {
    const raw = readFileSync(new URL("../package.json", import.meta.url), "utf8");
    const parsed = JSON.parse(raw) as { version?: unknown };
    if (typeof parsed.version === "string" && parsed.version.trim()) {
      return parsed.version.trim();
    }
  } catch {
    // Fall back when bundled without package.json.
  }
  return "1.2.0";
}

export const PACKAGE_VERSION = readPackageVersion();

export type CliCommand = "serve" | "login" | "logout" | "status";

export type CliOptions = {
  command: CliCommand;
  demo: boolean;
  author: boolean;
  scopes?: string[] | undefined;
  role?: string | undefined;
  url: string;
  explicitUrl: boolean;
  help: boolean;
  version: boolean;
};

/** Resolve the target Streamable HTTP URL from explicit `--url`, `--role <roleId>`, or `--author`. */
export function resolveRemoteMcpUrl(options: {
  url?: string | undefined;
  role?: string | undefined;
  author?: boolean | undefined;
}): string {
  const explicit = options.url?.trim();
  if (explicit) return explicit;
  const role = options.role?.trim();
  if (role) {
    return `${DEFAULT_SPECIALISTS_ROLE_BASE_URL}/${encodeURIComponent(role)}`;
  }
  if (options.author) {
    return DEFAULT_SPECIALISTS_AUTHOR_MCP_URL;
  }
  return DEFAULT_SPECIALISTS_MCP_URL;
}

function parseScopesArg(raw: string): string[] {
  return raw
    .split(/[\s,]+/)
    .map((scope) => scope.trim())
    .filter(Boolean);
}

export function parseCliArgs(argv: readonly string[]): CliOptions {
  let command: CliCommand = "serve";
  let demo = false;
  let author = false;
  let scopes: string[] | undefined;
  let role: string | undefined;
  let explicitUrlValue: string | undefined;
  let help = false;
  let version = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (i === 0 && (arg === "login" || arg === "logout" || arg === "status")) {
      command = arg;
      continue;
    }
    if (arg === "--demo") demo = true;
    else if (arg === "--author") author = true;
    else if (arg === "--help" || arg === "-h") help = true;
    else if (arg === "--version" || arg === "-v") version = true;
    else if (arg === "--scopes" && argv[i + 1]) {
      scopes = [...(scopes ?? []), ...parseScopesArg(argv[i + 1]!)];
      i += 1;
    } else if (arg.startsWith("--scopes=")) {
      scopes = [...(scopes ?? []), ...parseScopesArg(arg.slice("--scopes=".length))];
    } else if (arg === "--role" && argv[i + 1]) {
      role = argv[i + 1]!;
      i += 1;
    } else if (arg.startsWith("--role=")) {
      role = arg.slice("--role=".length);
    } else if (arg === "--url" && argv[i + 1]) {
      explicitUrlValue = argv[i + 1]!;
      i += 1;
    } else if (arg.startsWith("--url=")) {
      explicitUrlValue = arg.slice("--url=".length);
    }
  }

  return {
    command,
    demo,
    author,
    ...(scopes && scopes.length > 0 ? { scopes } : {}),
    ...(role !== undefined ? { role } : {}),
    url: resolveRemoteMcpUrl({ url: explicitUrlValue, role, author }),
    explicitUrl: Boolean(explicitUrlValue?.trim()),
    help,
    version,
  };
}

export function cliHelpText(): string {
  return [
    "agenticos-specialists-mcp — Official AgenticOS Specialists MCP Server & CLI",
    "",
    "Usage:",
    "  agenticos-specialists-mcp --demo                                        Run local no-signup HK sandbox over stdio",
    "  agenticos-specialists-mcp login [--author | --role <id> | --url <u>] [--scopes <list>]",
    "                                                                          Authenticate via OAuth 2.1 + PKCE",
    "  agenticos-specialists-mcp status [--author | --role <id> | --url <u>]   Inspect auth & credential status",
    "  agenticos-specialists-mcp logout [--author | --role <id> | --url <u>]   Remove saved OAuth credentials",
    "  agenticos-specialists-mcp [--author | --role <id> | --url <u>]          Bridge stdio JSON-RPC to Streamable HTTP",
    "",
    "Environment:",
    `  ${DEFAULT_API_KEY_ENV}             Optional aosk_... API key for headless/CI or single-role access`,
    "",
    "Options:",
    "  --demo                    Start the in-memory HK specialists sandbox with 4-layer Skills over MCP (no token required)",
    `  --author                  Target the dedicated Specialist Authoring endpoint (${DEFAULT_SPECIALISTS_AUTHOR_MCP_URL}) and request specialists.author.* scopes`,
    "  --scopes <list>           Explicit comma- or space-separated OAuth scopes to request during login (overrides defaults)",
    `  --role <roleId>           Target single specialist (${DEFAULT_SPECIALISTS_ROLE_BASE_URL}/<roleId>) via OAuth 2.1 or API key`,
    `  --url <url>               Remote Streamable HTTP endpoint override (default: ${DEFAULT_SPECIALISTS_MCP_URL})`,
    "  -h, --help                Show help",
    "  -v, --version             Show version",
  ].join("\n");
}

async function main(): Promise<void> {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.help) {
    process.stdout.write(`${cliHelpText()}\n`);
    return;
  }
  if (opts.version) {
    process.stdout.write(`${PACKAGE_VERSION}\n`);
    return;
  }
  if (opts.author && opts.role && !opts.explicitUrl) {
    throw new Error(
      `--author targets the dedicated Authoring endpoint (${DEFAULT_SPECIALISTS_AUTHOR_MCP_URL}) and cannot be combined with single-specialist --role endpoints.`,
    );
  }
  if (opts.command === "login") {
    const stored = await loginSpecialistsMcpOAuth({
      resourceUrl: opts.url,
      scopes: opts.scopes,
      includeAuthorScopes: opts.author,
    });
    process.stdout.write(
      `Authenticated to ${stored.resourceUrl} (scopes: ${stored.scope ?? "granted"}).\n`,
    );
    return;
  }
  if (opts.command === "logout") {
    removeStoredCredential(opts.url);
    process.stdout.write(`Removed stored credentials for ${opts.url}.\n`);
    return;
  }
  if (opts.command === "status") {
    const hasApiKey = Boolean(process.env[DEFAULT_API_KEY_ENV]?.trim());
    const cred = loadStoredCredentials()[opts.url];
    process.stdout.write(
      `${JSON.stringify(
        {
          resourceUrl: opts.url,
          role: opts.role ?? null,
          apiKeyConfigured: hasApiKey,
          oauth: cred
            ? {
                authorizationServer: cred.authorizationServer,
                scope: cred.scope ?? null,
                hasRefreshToken: Boolean(cred.refreshToken),
                expiresAt: cred.expiresAtMs ? new Date(cred.expiresAtMs).toISOString() : null,
              }
            : null,
        },
        null,
        2,
      )}\n`,
    );
    return;
  }
  if (opts.demo) {
    startSpecialistsMcpDemoStdio({ version: PACKAGE_VERSION });
    return;
  }
  startSpecialistsMcpRemoteStdio({
    url: opts.url,
    authProvider: () =>
      resolveAuth({
        resourceUrl: opts.url,
        apiKeyEnvVar: DEFAULT_API_KEY_ENV,
      }),
    refreshTokenProvider: async () => {
      const refreshed = await refreshStoredAccessToken({ resourceUrl: opts.url });
      return refreshed?.accessToken;
    },
  });
}

function isCliEntrypoint(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(entry);
  } catch {
    return import.meta.url === pathToFileURL(entry).href;
  }
}

if (isCliEntrypoint()) {
  void main().catch((err) => {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  });
}
