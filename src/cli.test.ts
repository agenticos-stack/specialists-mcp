import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import {
  cliHelpText,
  DEFAULT_SPECIALISTS_AUTHOR_MCP_URL,
  DEFAULT_SPECIALISTS_MCP_URL,
  parseCliArgs,
  resolveRemoteMcpUrl,
  shouldUseDeviceLogin,
  loginErrorForCli,
} from "./cli.js";
import { DEFAULT_API_KEY_ENV, LoopbackAuthorizationTimeoutError, resolveAuth } from "./oauth.js";
import { startSpecialistsMcpRemoteStdio } from "./stdio.js";

const execFileAsync = promisify(execFile);
const DIST_CLI = resolve(new URL("..", import.meta.url).pathname, "dist", "cli.js");
const originalApiKey = process.env[DEFAULT_API_KEY_ENV];

afterEach(() => {
  if (originalApiKey === undefined) delete process.env[DEFAULT_API_KEY_ENV];
  else process.env[DEFAULT_API_KEY_ENV] = originalApiKey;
});

describe("CLI parsing, --role + AGENTICOS_API_KEY resolution, and stdio bridge", () => {
  it("selects device login only for eligible SSH roles unless explicitly chosen", () => {
    const ssh = { SSH_CONNECTION: "192.0.2.1 123 192.0.2.2 22" };
    const login = (...args: string[]) => parseCliArgs(["login", ...args]);
    expect(shouldUseDeviceLogin(login("--role", "growth-os-agent"), ssh)).toBe(true);
    expect(shouldUseDeviceLogin(login("--role", "growth-os-agent"), { SSH_TTY: "/dev/pts/1" })).toBe(true);
    expect(shouldUseDeviceLogin(login("--role", "growth-os-agent"), { SSH_CLIENT: "peer" })).toBe(true);
    expect(shouldUseDeviceLogin(login("--role", "growth-os-agent"), {})).toBe(false);
    expect(shouldUseDeviceLogin(login("--role", "growth-os-agent"), { SSH_CONNECTION: " " })).toBe(false);
    expect(shouldUseDeviceLogin(login("--role", "growth-os-agent", "--loopback"), ssh)).toBe(false);
    expect(shouldUseDeviceLogin(login("--role", "growth-os-agent", "--device"), {})).toBe(true);
    expect(shouldUseDeviceLogin(login("--role", "growth-os-agent", "--url", "https://example.com"), ssh)).toBe(false);
    expect(shouldUseDeviceLogin(login("--author"), ssh)).toBe(false);
    expect(shouldUseDeviceLogin(login(), ssh)).toBe(false);
    expect(shouldUseDeviceLogin(login("--role", "bad slug"), ssh)).toBe(false);
    expect(shouldUseDeviceLogin(parseCliArgs(["status", "--role", "growth-os-agent"]), ssh)).toBe(false);
  });

  it("suggests a manual device retry only for an eligible loopback timeout", () => {
    const timeout = new LoopbackAuthorizationTimeoutError();
    const opts = parseCliArgs(["login", "--role", "growth-os-agent", "--scopes", "specialists.read,memory.read"]);
    const message = (loginErrorForCli(timeout, opts) as Error).message;
    expect(message).toContain("login --role growth-os-agent --device");
    expect(message).toContain("Reapply your original --scopes");
    const other = new Error("network failure");
    expect(loginErrorForCli(other, opts)).toBe(other);
    expect(loginErrorForCli(timeout, parseCliArgs(["login", "--url", "https://example.com"]))).toBe(timeout);
    expect(loginErrorForCli(timeout, parseCliArgs(["login", "--author"]))).toBe(timeout);
  });

  it("parses commands, --demo, --role, and --url flags", () => {
    expect(parseCliArgs(["--demo"])).toMatchObject({
      command: "serve",
      demo: true,
      url: DEFAULT_SPECIALISTS_MCP_URL,
      explicitUrl: false,
    });
    expect(parseCliArgs(["--role", "quotation"])).toMatchObject({
      command: "serve",
      role: "quotation",
      url: "https://mcp.agenticos.hk/r/quotation",
      explicitUrl: false,
    });
    expect(parseCliArgs(["--role=meeting-scribe"])).toMatchObject({
      role: "meeting-scribe",
      url: "https://mcp.agenticos.hk/r/meeting-scribe",
    });
    expect(parseCliArgs(["login", "--role", "digital-marketer"])).toMatchObject({
      command: "login",
      author: false,
      role: "digital-marketer",
      url: "https://mcp.agenticos.hk/r/digital-marketer",
    });
    expect(parseCliArgs(["login", "--author"])).toMatchObject({
      command: "login",
      author: true,
      url: DEFAULT_SPECIALISTS_AUTHOR_MCP_URL,
      explicitUrl: false,
    });
    expect(parseCliArgs(["--author"])).toMatchObject({
      command: "serve",
      author: true,
      url: DEFAULT_SPECIALISTS_AUTHOR_MCP_URL,
      explicitUrl: false,
    });
    expect(parseCliArgs(["status", "--author"])).toMatchObject({
      command: "status",
      author: true,
      url: DEFAULT_SPECIALISTS_AUTHOR_MCP_URL,
    });
    expect(parseCliArgs(["logout", "--author"])).toMatchObject({
      command: "logout",
      author: true,
      url: DEFAULT_SPECIALISTS_AUTHOR_MCP_URL,
    });
    expect(parseCliArgs(["login", "--author", "--url", DEFAULT_SPECIALISTS_MCP_URL])).toMatchObject({
      command: "login",
      author: true,
      url: DEFAULT_SPECIALISTS_MCP_URL,
      explicitUrl: true,
    });
    expect(
      parseCliArgs(["login", "--author", "--scopes", "specialists.read,specialists.author.read"]),
    ).toMatchObject({
      command: "login",
      author: true,
      url: DEFAULT_SPECIALISTS_AUTHOR_MCP_URL,
      scopes: ["specialists.read", "specialists.author.read"],
    });
    expect(
      parseCliArgs([
        "login",
        "--scopes",
        "specialists.read,specialists.author.read",
        "--scopes=specialists.author.write specialists.author.test",
      ]),
    ).toMatchObject({
      command: "login",
      author: false,
      scopes: [
        "specialists.read",
        "specialists.author.read",
        "specialists.author.write",
        "specialists.author.test",
      ],
    });
    expect(parseCliArgs(["--role", "quotation", "--url=https://custom.example/mcp"])).toMatchObject({
      role: "quotation",
      url: "https://custom.example/mcp",
      explicitUrl: true,
    });
    expect(parseCliArgs(["login", "--role", "growth-os-agent", "--device"])).toMatchObject({
      command: "login",
      role: "growth-os-agent",
      device: true,
    });
    expect(parseCliArgs(["diagnose", "--role", "growth-os-agent"])).toMatchObject({
      command: "diagnose",
    });
    expect(parseCliArgs(["status"])).toMatchObject({ command: "status" });
    expect(parseCliArgs(["logout"])).toMatchObject({ command: "logout" });
    expect(resolveRemoteMcpUrl({ role: "sales ops" })).toBe("https://mcp.agenticos.hk/r/sales%20ops");
    expect(resolveRemoteMcpUrl({ author: true })).toBe("https://mcp.agenticos.hk/author");
    expect(resolveRemoteMcpUrl({ author: true, url: "https://mcp.agenticos.hk/specialists" })).toBe(
      "https://mcp.agenticos.hk/specialists",
    );
    expect(cliHelpText()).toContain("AGENTICOS_API_KEY");
    expect(cliHelpText()).toContain("--role");
    expect(cliHelpText()).toContain("--author");
    expect(cliHelpText()).toContain("https://mcp.agenticos.hk/author");
    expect(cliHelpText()).toContain("--scopes");
  });

  it("bridges AGENTICOS_API_KEY to /r/<roleId> and retries once on OAuth 401 after refresh", async () => {
    process.env[DEFAULT_API_KEY_ENV] = "aosk_test_role_key";
    const opts = parseCliArgs(["--role", "quotation"]);
    const resolved = await resolveAuth({ resourceUrl: opts.url });
    expect(resolved).toEqual({ token: "aosk_test_role_key", source: "api_key" });

    // Verify API key bearer forwarding
    const seenApiKeyReqs: Array<{ url: string; auth: string | null }> = [];
    const linesApiKey: string[] = [];
    const bridgeApiKey = startSpecialistsMcpRemoteStdio({
      url: opts.url,
      authProvider: async () => resolved,
      writeLineFn: (line) => linesApiKey.push(line),
      fetchFn: async (input, init) => {
        const headers = new Headers(init?.headers);
        seenApiKeyReqs.push({
          url: String(input),
          auth: headers.get("authorization"),
        });
        return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { ok: true } }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      },
    });
    try {
      await bridgeApiKey.forwardLine(
        JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
      );
      expect(seenApiKeyReqs).toEqual([
        {
          url: "https://mcp.agenticos.hk/r/quotation",
          auth: "Bearer aosk_test_role_key",
        },
      ]);
      expect(JSON.parse(linesApiKey[0]!).result).toEqual({ ok: true });
    } finally {
      bridgeApiKey.close();
    }

    // Verify OAuth 401 refresh-and-retry
    const seenOAuthAuth: Array<string | null> = [];
    const linesOAuth: string[] = [];
    let refreshedCount = 0;
    const bridgeOAuth = startSpecialistsMcpRemoteStdio({
      url: DEFAULT_SPECIALISTS_MCP_URL,
      authProvider: async () => ({ token: "stale-at", source: "oauth" }),
      refreshTokenProvider: async () => {
        refreshedCount += 1;
        return "fresh-at-after-401";
      },
      writeLineFn: (line) => linesOAuth.push(line),
      fetchFn: async (_input, init) => {
        const auth = new Headers(init?.headers).get("authorization");
        seenOAuthAuth.push(auth);
        if (auth === "Bearer stale-at") {
          return new Response("Unauthorized", { status: 401 });
        }
        return new Response(JSON.stringify({ jsonrpc: "2.0", id: 2, result: { retried: true } }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      },
    });
    try {
      await bridgeOAuth.forwardLine(
        JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
      );
      expect(refreshedCount).toBe(1);
      expect(seenOAuthAuth).toEqual(["Bearer stale-at", "Bearer fresh-at-after-401"]);
      expect(JSON.parse(linesOAuth[0]!).result).toEqual({ retried: true });
    } finally {
      bridgeOAuth.close();
    }
  });

  it("reports status without leaking AGENTICOS_API_KEY and runs via symlinked bin wrapper", async () => {
    process.env[DEFAULT_API_KEY_ENV] = "aosk_secret_should_not_print";
    const { stdout: statusOut } = await execFileAsync("node", [DIST_CLI, "status"]);
    expect(statusOut).not.toContain("aosk_secret_should_not_print");
    const statusJson = JSON.parse(statusOut) as {
      resourceUrl: string;
      role: string;
      apiKeyConfigured: boolean;
    };
    expect(statusJson).toMatchObject({
      resourceUrl: "https://mcp.agenticos.hk/specialists",
      role: null,
      apiKeyConfigured: true,
    });

    const dir = mkdtempSync(join(tmpdir(), "specialists-mcp-bin-"));
    try {
      const linkPath = join(dir, "agenticos-specialists-mcp");
      symlinkSync(DIST_CLI, linkPath);
      const { stdout: helpOut } = await execFileAsync("node", [linkPath, "--help"]);
      expect(helpOut).toContain("agenticos-specialists-mcp");
      expect(helpOut).toContain("--demo");
      const { stdout: verOut } = await execFileAsync("node", [linkPath, "--version"]);
      const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
        version: string;
      };
      expect(verOut.trim()).toBe(pkg.version);
      await expect(
        execFileAsync("node", [linkPath, "login", "--author", "--role", "quotation"]),
      ).rejects.toThrow(/dedicated Authoring endpoint/);
      await expect(execFileAsync("node", [linkPath, "--author", "--role", "quotation"])).rejects.toThrow(
        /dedicated Authoring endpoint/,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
