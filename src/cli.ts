#!/usr/bin/env node
import { readFileSync, realpathSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  DEFAULT_API_KEY_ENV,
  loadStoredCredentials,
  loginSpecialistsMcpOAuth,
  LoopbackAuthorizationTimeoutError,
  refreshStoredAccessToken,
  removeStoredCredential,
  resolveAuth,
} from "./oauth.js";
import type { StoredOAuthCredential } from "./oauth.js";
import { startSpecialistsMcpDemoStdio, startSpecialistsMcpRemoteStdio } from "./stdio.js";
import { diagnoseRole } from "./account-status.js";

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
  return "1.4.0";
}

export const PACKAGE_VERSION = readPackageVersion();

export type CliCommand = "serve" | "login" | "logout" | "status" | "diagnose";

export type CliOptions = {
  command: CliCommand;
  demo: boolean;
  author: boolean;
  device: boolean;
  loopback: boolean;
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
  let device = false;
  let loopback = false;
  let scopes: string[] | undefined;
  let role: string | undefined;
  let explicitUrlValue: string | undefined;
  let help = false;
  let version = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (i === 0 && (arg === "login" || arg === "logout" || arg === "status" || arg === "diagnose")) {
      command = arg;
      continue;
    }
    if (arg === "--demo") demo = true;
    else if (arg === "--author") author = true;
    else if (arg === "--device") device = true;
    else if (arg === "--loopback") loopback = true;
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
    device,
    loopback,
    ...(scopes && scopes.length > 0 ? { scopes } : {}),
    ...(role !== undefined ? { role } : {}),
    url: resolveRemoteMcpUrl({ url: explicitUrlValue, role, author }),
    explicitUrl: Boolean(explicitUrlValue?.trim()),
    help,
    version,
  };
}

/** Only SSH session indicators trigger automatic device authorization. */
export function shouldUseDeviceLogin(opts: CliOptions, env: NodeJS.ProcessEnv): boolean {
  if (opts.device) return true;
  return Boolean(
    !opts.loopback && opts.command === "login" && !opts.author && !opts.explicitUrl &&
    opts.role && /^[a-z0-9][a-z0-9_-]{0,79}$/.test(opts.role) &&
    (env.SSH_CONNECTION?.trim() || env.SSH_CLIENT?.trim() || env.SSH_TTY?.trim())
  );
}

export function loginErrorForCli(error: unknown, opts: CliOptions): unknown {
  if (error instanceof LoopbackAuthorizationTimeoutError && opts.role && !opts.author &&
      !opts.explicitUrl && /^[a-z0-9][a-z0-9_-]{0,79}$/.test(opts.role)) {
    return new Error(
      `Authorization timed out. For a browser on another device, run: npx -y @agenticos-stack/specialists-mcp login --role ${opts.role} --device${opts.scopes ? "\nReapply your original --scopes when retrying." : ""}`,
    );
  }
  return error;
}

export function cliHelpText(): string {
  return [
    "agenticos-specialists-mcp — Official AgenticOS Specialists MCP Server & CLI",
    "",
    "Usage:",
    "  agenticos-specialists-mcp --demo                                        Run local no-signup HK sandbox over stdio",
    "  agenticos-specialists-mcp login [--author | --role <id> | --url <u>] [--device | --loopback] [--scopes <list>]",
    "                                                                          Authenticate via OAuth 2.1 + PKCE",
    "  agenticos-specialists-mcp status [--author | --role <id> | --url <u>]   Inspect auth and role readiness",
    "  agenticos-specialists-mcp diagnose --role <id>                          Check role readiness (no run)",
    "  agenticos-specialists-mcp logout [--author | --role <id> | --url <u>]   Remove saved OAuth credentials",
    "  agenticos-specialists-mcp [--author | --role <id> | --url <u>]          Bridge stdio JSON-RPC to Streamable HTTP",
    "",
    "Environment:",
    `  ${DEFAULT_API_KEY_ENV}             Optional aosk_... API key for headless/CI or single-role access`,
    "",
    "Options:",
    "  --demo                    Start the in-memory HK specialists sandbox with 4-layer Skills over MCP (no token required)",
    `  --author                  Target the dedicated Specialist Authoring endpoint (${DEFAULT_SPECIALISTS_AUTHOR_MCP_URL}) and request specialists.author.* scopes`,
    "  --scopes <list>           Exact OAuth scopes; add memory.read/memory.write or schedules.read/schedules.write explicitly",
    "  --device                  Login --role using a browser on another device (official roles only; automatic over SSH)",
    "  --loopback                Explicitly use browser loopback login, including over SSH",
    "                            Consumer defaults: specialists.read,specialists.run. Runs use chat credits.",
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
  if (opts.device && opts.loopback) {
    throw new Error("--device and --loopback cannot be combined.");
  }
  if (opts.loopback && opts.command !== "login") {
    throw new Error("--loopback requires login.");
  }
  if (opts.device && (opts.command !== "login" || !opts.role || opts.author || opts.explicitUrl)) {
    throw new Error(
      "--device requires login --role <slug> and cannot be combined with --url or --author.",
    );
  }
  if (opts.command === "diagnose" && !opts.role) {
    throw new Error("diagnose requires --role <slug>.");
  }
  if (opts.command === "login") {
    if (opts.role && process.env[DEFAULT_API_KEY_ENV]?.trim()) {
      throw new Error(
        `Unset ${DEFAULT_API_KEY_ENV} in this terminal before signing in to a specialist. This prevents running tasks on the wrong account.`,
      );
    }
    const device = shouldUseDeviceLogin(opts, process.env);
    if (device && !opts.device) {
      process.stderr.write("SSH session detected; using device login for this official role. Use --loopback to choose browser loopback instead.\n");
    }
    let stored: StoredOAuthCredential;
    try {
      stored = await loginSpecialistsMcpOAuth({
        resourceUrl: opts.url,
        scopes: opts.scopes,
        includeAuthorScopes: opts.author,
        device,
      });
    } catch (error) {
      throw loginErrorForCli(error, opts);
    }
    process.stderr.write(
      `Authenticated to ${stored.resourceUrl} (scopes: ${stored.scope ?? "granted"}).\n`,
    );
    if (opts.role) {
      const diagnosis = await diagnoseRole({ resourceUrl: opts.url, loginToken: stored.accessToken });
      process.stdout.write(`${JSON.stringify(diagnosis, null, 2)}\n`);
    }
    return;
  }
  if (opts.command === "logout") {
    removeStoredCredential(opts.url);
    process.stdout.write(
      `Removed stored credentials for ${opts.url}. Scheduled runs may continue; manage or pause them separately before logging out.\n`,
    );
    return;
  }
  if (opts.command === "status" || opts.command === "diagnose") {
    const hasApiKey = Boolean(process.env[DEFAULT_API_KEY_ENV]?.trim());
    const cred = loadStoredCredentials()[opts.url];
    const diagnosis = opts.role ? await diagnoseRole({ resourceUrl: opts.url }) : undefined;
    process.stdout.write(
      `${JSON.stringify(
        {
          resourceUrl: opts.url,
          role: opts.role ?? null,
          apiKeyConfigured: hasApiKey,
          ...(diagnosis ? { diagnosis } : {}),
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
