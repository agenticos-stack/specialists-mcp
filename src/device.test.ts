import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loginSpecialistsMcpOAuth, loadStoredCredentials, saveStoredCredential } from "./oauth.js";
import { diagnoseRole } from "./account-status.js";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
const resource = "https://mcp.agenticos.hk/r/growth-os-agent";
const origin = "https://api-v2.agenticos.hk";
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });

function fixture(poll: "ok" | "wrong_state" | "access_denied" | "expired_token" | "redirect" = "ok") {
  const dir = mkdtempSync(join(tmpdir(), "device-login-"));
  dirs.push(dir);
  const credentialPath = join(dir, "credentials.json");
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  let state = "";
  let attempts = 0;
  const fetchFn: typeof fetch = async (input, init) => {
    const url = String(input);
    calls.push({ url, init });
    if (url === resource) return new Response("", { status: 401 });
    if (url.includes("oauth-protected-resource"))
      return json({
        resource,
        authorization_servers: [`${origin}/oauth`],
        scopes_supported: ["specialists.read", "specialists.run", "memory.write"],
      });
    if (url.endsWith("/.well-known/oauth-authorization-server"))
      return json({
        issuer: `${origin}/oauth`,
        authorization_endpoint: `${origin}/authorize`,
        token_endpoint: `${origin}/token`,
        registration_endpoint: `${origin}/register`,
      });
    if (url.endsWith("/register")) return json({ client_id: "client" });
    if (url.endsWith("/device/start")) {
      state = JSON.parse(String(init?.body)).state;
      return json({
        device_code: "private-device-code",
        user_code: "ABCD-EFGH",
        verification_uri: `${origin}/v2/marketplace-oauth/device/verify?session=public`,
        expires_in: 10,
        interval: 0.001,
      });
    }
    if (url.endsWith("/device/poll")) {
      expect(init?.redirect).toBe("error");
      expect(JSON.parse(String(init?.body))).toEqual({ device_code: "private-device-code" });
      if (poll === "redirect") throw new Error("sensitive private-device-code");
      if (poll === "access_denied" || poll === "expired_token") return json({ error: poll }, 400);
      if (attempts++ === 0) return json({ error: "authorization_pending" }, 400);
      return json({ code: "authorization-code", state: poll === "wrong_state" ? "wrong" : state });
    }
    if (url.endsWith("/token"))
      return json({
        access_token: "secret-access",
        scope: "specialists.read specialists.run",
        expires_in: 900,
      });
    throw new Error("unexpected request");
  };
  return { credentialPath, calls, fetchFn };
}

describe("device authorization", () => {
  it("uses DCR, PKCE, private polling and the ordinary token exchange", async () => {
    const f = fixture();
    const prompts: string[] = [];
    await loginSpecialistsMcpOAuth({
      resourceUrl: resource,
      device: true,
      ...f,
      devicePromptFn: (uri, code) => prompts.push(uri, code),
    });
    const registration = JSON.parse(String(f.calls.find((c) => c.url.endsWith("/register"))?.init?.body));
    expect(registration.redirect_uris).toEqual([`${origin}/v2/marketplace-oauth/device/callback`]);
    const start = JSON.parse(String(f.calls.find((c) => c.url.endsWith("/device/start"))?.init?.body));
    expect(start).toMatchObject({
      client_id: "client",
      resource,
      scope: "specialists.read specialists.run",
    });
    expect(start.code_challenge).toBeTruthy();
    const token = new URLSearchParams(String(f.calls.find((c) => c.url.endsWith("/token"))?.init?.body));
    expect(token.get("redirect_uri")).toBe(registration.redirect_uris[0]);
    expect(token.get("code_verifier")).toBeTruthy();
    expect(loadStoredCredentials(f.credentialPath)[resource]?.accessToken).toBe("secret-access");
    expect(prompts.join(" ")).not.toContain("private-device-code");
  });
  it("preserves explicitly requested scopes in device authorization", async () => {
    const f = fixture();
    await loginSpecialistsMcpOAuth({
      resourceUrl: resource,
      device: true,
      scopes: ["specialists.read", "memory.read", "schedules.write"],
      ...f,
      devicePromptFn: () => {},
    });
    const start = JSON.parse(String(f.calls.find((c) => c.url.endsWith("/device/start"))?.init?.body));
    expect(start.scope).toBe("specialists.read memory.read schedules.write");
  });

  it.each(["wrong_state", "access_denied", "expired_token", "redirect"] as const)(
    "fails safely for %s",
    async (mode) => {
      const f = fixture(mode);
      const error = await loginSpecialistsMcpOAuth({
        resourceUrl: resource,
        device: true,
        ...f,
        devicePromptFn: () => {},
      }).catch((e: Error) => e);
      expect(error).toBeInstanceOf(Error);
      expect(error.message).not.toContain("private-device-code");
      expect(f.calls.some((c) => c.url.endsWith("/token"))).toBe(false);
      expect(loadStoredCredentials(f.credentialPath)).toEqual({});
    },
  );
  it("rejects non-official resources before network access", async () => {
    const f = fixture();
    await expect(
      loginSpecialistsMcpOAuth({ resourceUrl: "https://evil.example/r/role", device: true, ...f }),
    ).rejects.toThrow("official");
    expect(f.calls).toHaveLength(0);
  });
});

describe("role diagnosis", () => {
  it("makes one read-only tool call and returns readiness and starters", async () => {
    const methods: string[] = [];
    const fetchFn: typeof fetch = async (_input, init) => {
      const body = JSON.parse(String(init?.body));
      methods.push(body.method);
      if (body.method === "initialize")
        return json({ jsonrpc: "2.0", id: 1, result: {} }, 200, { "mcp-session-id": "session" });
      if (body.method === "notifications/initialized") return new Response(null, { status: 202 });
      expect(body.params).toEqual({ name: "get_account_status", arguments: {} });
      expect((init?.headers as Record<string, string>)["mcp-session-id"]).toBe("session");
      return json({
        result: {
          structuredContent: {
            readiness: {
              ready: false,
              reason: "Not hired",
              next_step: "Hire in Chat",
              run_uses_chat_credits: true,
            },
            starter_prompts: ["Plan a launch"],
          },
        },
      });
    };
    const result = await diagnoseRole({ resourceUrl: resource, loginToken: "private-token", fetchFn });
    expect(result).toMatchObject({
      ready: false,
      reason: "Not hired",
      next_step: "Hire in Chat",
      starter_prompts: ["Plan a launch"],
      run_uses_chat_credits: true,
    });
    expect(methods).toEqual(["initialize", "notifications/initialized", "tools/call"]);
    expect(JSON.stringify(result)).not.toContain("private-token");
  });
  it("reports rejected credentials without leaking the server response", async () => {
    const result = await diagnoseRole({
      resourceUrl: resource,
      loginToken: "private-token",
      fetchFn: async () => new Response("private-token", { status: 401 }),
    });
    expect(result.ready).toBe(false);
    expect(result.next_step).toContain("login");
    expect(JSON.stringify(result)).not.toContain("private-token");
  });
  it("reports missing, expired and insufficient-scope credentials without calling a tool", async () => {
    const previous = process.env.AGENTICOS_API_KEY;
    delete process.env.AGENTICOS_API_KEY;
    const f = fixture();
    let calls = 0;
    const fetchFn: typeof fetch = async () => {
      calls++;
      throw new Error("unexpected request");
    };
    try {
      const missing = await diagnoseRole({
        resourceUrl: resource,
        credentialPath: f.credentialPath,
        fetchFn,
      });
      expect(missing.reason).toContain("missing or expired");
      saveStoredCredential(
        {
          resourceUrl: resource,
          authorizationServer: origin,
          tokenEndpoint: `${origin}/token`,
          clientId: "client",
          accessToken: "private-token",
          expiresAtMs: Date.now() - 1000,
        },
        f.credentialPath,
      );
      const expired = await diagnoseRole({
        resourceUrl: resource,
        credentialPath: f.credentialPath,
        fetchFn,
      });
      expect(expired.reason).toContain("missing or expired");
      saveStoredCredential(
        {
          resourceUrl: resource,
          authorizationServer: origin,
          tokenEndpoint: `${origin}/token`,
          clientId: "client",
          accessToken: "private-token",
          scope: "specialists.read",
          expiresAtMs: Date.now() + 900_000,
        },
        f.credentialPath,
      );
      const scope = await diagnoseRole({
        resourceUrl: resource,
        credentialPath: f.credentialPath,
        fetchFn,
      });
      expect(scope.reason).toContain("specialists.run");
      expect(calls).toBe(0);
    } finally {
      if (previous === undefined) delete process.env.AGENTICOS_API_KEY;
      else process.env.AGENTICOS_API_KEY = previous;
    }
  });
});
