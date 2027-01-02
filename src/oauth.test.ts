import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  DEFAULT_API_KEY_ENV,
  DEFAULT_SPECIALISTS_SCOPES,
  SPECIALIST_AUTHOR_SCOPES,
  discoverProtectedResourceMetadata,
  filterScopesWithoutOfflineAccess,
  generatePkcePair,
  loadStoredCredentials,
  loginSpecialistsMcpOAuth,
  refreshStoredAccessToken,
  removeStoredCredential,
  resolveAuth,
  resolveRequestedSpecialistsScopes,
  saveStoredCredential,
} from "./oauth.js";

const tempDirs: string[] = [];
const originalApiKey = process.env[DEFAULT_API_KEY_ENV];

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
  if (originalApiKey === undefined) delete process.env[DEFAULT_API_KEY_ENV];
  else process.env[DEFAULT_API_KEY_ENV] = originalApiKey;
});

describe("OAuth 2.1 PKCE, RFC 9728 discovery, and mcp_rt_ renewal", () => {
  it("generates S256 PKCE verifier and challenge and strips offline_access", () => {
    const pkce = generatePkcePair();
    expect(pkce.method).toBe("S256");
    expect(pkce.verifier.length).toBeGreaterThanOrEqual(43);
    expect(pkce.challenge).not.toBe(pkce.verifier);
    expect(
      filterScopesWithoutOfflineAccess([
        "specialists.read",
        "offline_access",
        "specialists.run",
        "specialists.read",
      ]),
    ).toEqual(["specialists.read", "specialists.run"]);
  });

  it("discovers RFC 9728 metadata and strips offline_access from advertised scopes", async () => {
    const calls: string[] = [];
    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      calls.push(url);
      if (url === "https://mcp.example.test/specialists") {
        return new Response("Unauthorized", {
          status: 401,
          headers: {
            "www-authenticate":
              'Bearer resource_metadata="https://mcp.example.test/.well-known/oauth-protected-resource/specialists"',
          },
        });
      }
      return new Response(
        JSON.stringify({
          resource: "https://mcp.example.test/specialists",
          authorization_servers: ["https://api.example.test/oauth"],
          scopes_supported: ["specialists.read", "specialists.run", "offline_access", "memory.read"],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    };

    const meta = await discoverProtectedResourceMetadata(
      "https://mcp.example.test/specialists",
      mockFetch,
    );
    expect(meta.authorization_servers).toEqual(["https://api.example.test/oauth"]);
    expect(meta.scopes_supported).toEqual(["specialists.read", "specialists.run", "memory.read"]);
    expect(meta.scopes_supported).not.toContain("offline_access");
    expect(calls).toHaveLength(2);
  });

  it("runs DCR + PKCE login without offline_access and saves rotating mcp_rt_ credentials", async () => {
    const dir = mkdtempSync(join(tmpdir(), "spec-mcp-login-"));
    tempDirs.push(dir);
    const storePath = join(dir, "credentials.json");

    let dcrBody: Record<string, unknown> | undefined;
    let capturedAuthUrl: URL | undefined;
    let capturedTokenParams: URLSearchParams | undefined;

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url === "https://mcp.example.test/specialists") {
        return new Response("Unauthorized", {
          status: 401,
          headers: {
            "www-authenticate":
              'Bearer resource_metadata="https://mcp.example.test/.well-known/oauth-protected-resource/specialists"',
          },
        });
      }
      if (url === "https://mcp.example.test/.well-known/oauth-protected-resource/specialists") {
        return new Response(
          JSON.stringify({
            resource: "https://mcp.example.test/specialists",
            authorization_servers: ["https://api.example.test/oauth"],
            scopes_supported: [
              "specialists.read",
              "specialists.run",
              "memory.read",
              "memory.write",
              "offline_access",
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url === "https://api.example.test/oauth/.well-known/oauth-authorization-server") {
        return new Response(
          JSON.stringify({
            issuer: "https://api.example.test/oauth",
            authorization_endpoint: "https://api.example.test/oauth/authorize",
            token_endpoint: "https://api.example.test/oauth/token",
            registration_endpoint: "https://api.example.test/oauth/register",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url === "https://api.example.test/oauth/register") {
        dcrBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return new Response(JSON.stringify({ client_id: "dcr-client-1" }), {
          status: 201,
          headers: { "content-type": "application/json" },
        });
      }
      if (url === "https://api.example.test/oauth/token") {
        capturedTokenParams = new URLSearchParams(String(init?.body));
        return new Response(
          JSON.stringify({
            access_token: "at_initial_1",
            refresh_token: "mcp_rt_initial_token_value",
            expires_in: 900,
            scope: "specialists.read specialists.run memory.read memory.write",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    };

    const stored = await loginSpecialistsMcpOAuth({
      resourceUrl: "https://mcp.example.test/specialists",
      credentialPath: storePath,
      fetchFn: mockFetch,
      openUrlFn: (authUrlStr) => {
        capturedAuthUrl = new URL(authUrlStr);
        const redirectUri = capturedAuthUrl.searchParams.get("redirect_uri")!;
        const state = capturedAuthUrl.searchParams.get("state")!;
        void fetch(`${redirectUri}?code=auth_code_123&state=${encodeURIComponent(state)}`);
      },
    });

    expect(dcrBody?.grant_types).toEqual(["authorization_code", "refresh_token"]);
    const requestedScopes = (capturedAuthUrl?.searchParams.get("scope") ?? "").split(" ");
    expect(requestedScopes).toContain("specialists.read");
    expect(requestedScopes).not.toContain("offline_access");
    expect(capturedAuthUrl?.searchParams.get("code_challenge_method")).toBe("S256");
    expect(capturedTokenParams?.get("grant_type")).toBe("authorization_code");
    expect(capturedTokenParams?.get("code_verifier")).toBeTruthy();

    expect(stored.refreshToken).toBe("mcp_rt_initial_token_value");
    expect(statSync(storePath).mode & 0o777).toBe(0o600);
  });

  it("never silently switches a connected role to the account behind an environment key", async () => {
    const dir = mkdtempSync(join(tmpdir(), "specialist-accounts-"));
    tempDirs.push(dir);
    const credentialPath = join(dir, "credentials.json");
    const resourceUrl = "https://mcp.agenticos.hk/r/growth-os-agent";
    process.env[DEFAULT_API_KEY_ENV] = "aosk_test_other_account";
    for (const expiresAtMs of [Date.now() + 900_000, Date.now() - 1]) {
      saveStoredCredential(
        {
          resourceUrl,
          expiresAtMs,
          authorizationServer: "https://api.example.test",
          tokenEndpoint: "https://api.example.test/token",
          clientId: "cli",
          accessToken: "user-login",
        },
        credentialPath,
      );
      await expect(resolveAuth({ resourceUrl, credentialPath })).rejects.toThrow(
        "Unset AGENTICOS_API_KEY",
      );
    }
    removeStoredCredential(resourceUrl, credentialPath);
    expect(await resolveAuth({ resourceUrl, credentialPath })).toMatchObject({ source: "api_key" });
  });

  it("rotates mcp_rt_ refresh tokens before expiry and supports explicit refresh", async () => {
    delete process.env[DEFAULT_API_KEY_ENV];
    const dir = mkdtempSync(join(tmpdir(), "spec-mcp-cred-"));
    tempDirs.push(dir);
    const storePath = join(dir, "credentials.json");
    const resourceUrl = "https://mcp.example.test/specialists";

    saveStoredCredential(
      {
        resourceUrl,
        authorizationServer: "https://api.example.test/oauth",
        tokenEndpoint: "https://api.example.test/oauth/token",
        clientId: "cli-test",
        accessToken: "expired-tok",
        refreshToken: "mcp_rt_old_1",
        expiresAtMs: Date.now() - 5_000,
      },
      storePath,
    );

    let callCount = 0;
    const mockFetch: typeof fetch = async (_input, init) => {
      callCount += 1;
      const body = new URLSearchParams(String(init?.body));
      expect(body.get("grant_type")).toBe("refresh_token");
      expect(body.get("scope")).toBeNull();
      return new Response(
        JSON.stringify({
          access_token: `fresh-tok-${callCount}`,
          refresh_token: `mcp_rt_new_${callCount}`,
          expires_in: 900,
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    };

    const resolved = await resolveAuth({
      resourceUrl,
      credentialPath: storePath,
      fetchFn: mockFetch,
    });
    expect(resolved).toEqual({ token: "fresh-tok-1", source: "oauth" });
    expect(loadStoredCredentials(storePath)[resourceUrl]?.refreshToken).toBe("mcp_rt_new_1");

    const refreshed = await refreshStoredAccessToken({
      resourceUrl,
      credentialPath: storePath,
      fetchFn: mockFetch,
    });
    expect(refreshed?.accessToken).toBe("fresh-tok-2");
    expect(loadStoredCredentials(storePath)[resourceUrl]?.refreshToken).toBe("mcp_rt_new_2");

    // AGENTICOS_API_KEY takes precedence over stored OAuth credentials.
    process.env[DEFAULT_API_KEY_ENV] = "aosk_live_test_key";
    const apiKeyResolved = await resolveAuth({ resourceUrl, credentialPath: storePath });
    expect(apiKeyResolved).toEqual({ token: "aosk_live_test_key", source: "api_key" });

    removeStoredCredential(resourceUrl, storePath);
    expect(loadStoredCredentials(storePath)).toEqual({});
  });

  it("keeps default consumer logins free of specialists.author.* and opts in cleanly via includeAuthorScopes or explicit scopes", async () => {
    expect(DEFAULT_SPECIALISTS_SCOPES).toEqual(["specialists.read", "specialists.run"]);
    expect(SPECIALIST_AUTHOR_SCOPES).toEqual([
      "specialists.author.read",
      "specialists.author.write",
      "specialists.author.test",
    ]);

    const discovered = [
      "specialists.read",
      "specialists.run",
      "memory.read",
      "memory.write",
      "schedules.read",
      "schedules.write",
      "specialists.author.read",
      "specialists.author.write",
      "specialists.author.test",
      "offline_access",
    ];

    expect(resolveRequestedSpecialistsScopes({ discoveredScopes: discovered })).toEqual([
      "specialists.read",
      "specialists.run",
    ]);
    expect(
      resolveRequestedSpecialistsScopes({
        discoveredScopes: discovered,
        includeAuthorScopes: true,
      }),
    ).toEqual([
      "specialists.read",
      "specialists.run",
      "memory.read",
      "memory.write",
      "schedules.read",
      "schedules.write",
      "specialists.author.read",
      "specialists.author.write",
      "specialists.author.test",
    ]);
    expect(
      resolveRequestedSpecialistsScopes({
        discoveredScopes: discovered,
        explicitScopes: ["specialists.read", "specialists.author.read", "offline_access"],
      }),
    ).toEqual(["specialists.read", "specialists.author.read"]);
    expect(
      resolveRequestedSpecialistsScopes({
        discoveredScopes: discovered,
        explicitScopes: ["specialists.read", "specialists.author.read"],
        includeAuthorScopes: true,
      }),
    ).toEqual(["specialists.read", "specialists.author.read"]);

    // Verify end-to-end login with discovered author scopes excludes them by default and includes them on opt-in.
    const dir = mkdtempSync(join(tmpdir(), "spec-mcp-author-optin-"));
    tempDirs.push(dir);
    const storePath = join(dir, "credentials.json");

    const requestedScopeLists: string[][] = [];
    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url === "https://mcp.example.test/specialists") {
        return new Response("Unauthorized", {
          status: 401,
          headers: {
            "www-authenticate":
              'Bearer resource_metadata="https://mcp.example.test/.well-known/oauth-protected-resource/specialists"',
          },
        });
      }
      if (url === "https://mcp.example.test/.well-known/oauth-protected-resource/specialists") {
        return new Response(
          JSON.stringify({
            resource: "https://mcp.example.test/specialists",
            authorization_servers: ["https://api.example.test/oauth"],
            scopes_supported: discovered,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url === "https://api.example.test/oauth/.well-known/oauth-authorization-server") {
        return new Response(
          JSON.stringify({
            issuer: "https://api.example.test/oauth",
            authorization_endpoint: "https://api.example.test/oauth/authorize",
            token_endpoint: "https://api.example.test/oauth/token",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url === "https://api.example.test/oauth/token") {
        return new Response(JSON.stringify({ access_token: "at_optin", expires_in: 900 }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    };

    const autoCallback = (authUrlStr: string) => {
      const authUrl = new URL(authUrlStr);
      requestedScopeLists.push((authUrl.searchParams.get("scope") ?? "").split(" "));
      const redirectUri = authUrl.searchParams.get("redirect_uri")!;
      const state = authUrl.searchParams.get("state")!;
      void fetch(`${redirectUri}?code=code_ok&state=${encodeURIComponent(state)}`);
    };

    await loginSpecialistsMcpOAuth({
      resourceUrl: "https://mcp.example.test/specialists",
      credentialPath: storePath,
      fetchFn: mockFetch,
      openUrlFn: autoCallback,
    });
    await loginSpecialistsMcpOAuth({
      resourceUrl: "https://mcp.example.test/specialists",
      includeAuthorScopes: true,
      credentialPath: storePath,
      fetchFn: mockFetch,
      openUrlFn: autoCallback,
    });

    expect(requestedScopeLists[0]).not.toContain("specialists.author.read");
    expect(requestedScopeLists[0]).not.toContain("offline_access");
    expect(requestedScopeLists[1]).toEqual(
      expect.arrayContaining([
        "specialists.author.read",
        "specialists.author.write",
        "specialists.author.test",
      ]),
    );
    expect(requestedScopeLists[1]).not.toContain("offline_access");
  });

  it("supports OAuth 2.1 + PKCE login against /r/<roleId> and /author with --scopes override", async () => {
    const dir = mkdtempSync(join(tmpdir(), "spec-mcp-role-author-"));
    tempDirs.push(dir);
    const storePath = join(dir, "credentials.json");

    const seenAuthUrls: URL[] = [];
    const seenTokenResources: string[] = [];

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url === "https://mcp.example.test/r/quotation") {
        return new Response("Unauthorized", {
          status: 401,
          headers: {
            "www-authenticate":
              'Bearer resource_metadata="https://mcp.example.test/.well-known/oauth-protected-resource/r/quotation"',
          },
        });
      }
      if (url === "https://mcp.example.test/.well-known/oauth-protected-resource/r/quotation") {
        return new Response(
          JSON.stringify({
            resource: "https://mcp.example.test/r/quotation",
            authorization_servers: ["https://api.example.test/api/auth"],
            scopes_supported: [
              "specialists.read",
              "specialists.run",
              "memory.read",
              "memory.write",
              "wallet.read",
              "billing.checkout",
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url === "https://mcp.example.test/author") {
        return new Response("Unauthorized", {
          status: 401,
          headers: {
            "www-authenticate":
              'Bearer resource_metadata="https://mcp.example.test/.well-known/oauth-protected-resource/author"',
          },
        });
      }
      if (url === "https://mcp.example.test/.well-known/oauth-protected-resource/author") {
        return new Response(
          JSON.stringify({
            resource: "https://mcp.example.test/author",
            authorization_servers: ["https://api.example.test/api/auth"],
            scopes_supported: [
              "specialists.read",
              "specialists.run",
              "specialists.author.read",
              "specialists.author.write",
              "specialists.author.test",
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url === "https://api.example.test/api/auth/.well-known/oauth-authorization-server") {
        return new Response(
          JSON.stringify({
            issuer: "https://api.example.test/api/auth",
            authorization_endpoint: "https://api.example.test/api/auth/oauth2/authorize",
            token_endpoint: "https://api.example.test/api/auth/oauth2/token",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url === "https://api.example.test/api/auth/oauth2/token") {
        const params = new URLSearchParams(String(init?.body));
        const res = params.get("resource") ?? "";
        seenTokenResources.push(res);
        return new Response(
          JSON.stringify({
            access_token: `at_for_${res.endsWith("/author") ? "author" : "role"}`,
            expires_in: 900,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    };

    const autoCallback = (authUrlStr: string) => {
      const authUrl = new URL(authUrlStr);
      seenAuthUrls.push(authUrl);
      const redirectUri = authUrl.searchParams.get("redirect_uri")!;
      const state = authUrl.searchParams.get("state")!;
      void fetch(`${redirectUri}?code=code_ok&state=${encodeURIComponent(state)}`);
    };

    const roleStored = await loginSpecialistsMcpOAuth({
      resourceUrl: "https://mcp.example.test/r/quotation",
      credentialPath: storePath,
      fetchFn: mockFetch,
      openUrlFn: autoCallback,
    });
    expect(roleStored.resourceUrl).toBe("https://mcp.example.test/r/quotation");
    expect(seenAuthUrls[0]?.searchParams.get("resource")).toBe("https://mcp.example.test/r/quotation");
    expect((seenAuthUrls[0]?.searchParams.get("scope") ?? "").split(" ")).toEqual([
      "specialists.read",
      "specialists.run",
    ]);

    const authorStored = await loginSpecialistsMcpOAuth({
      resourceUrl: "https://mcp.example.test/author",
      includeAuthorScopes: true,
      scopes: ["specialists.read", "specialists.author.read"],
      credentialPath: storePath,
      fetchFn: mockFetch,
      openUrlFn: autoCallback,
    });
    expect(authorStored.resourceUrl).toBe("https://mcp.example.test/author");
    expect(seenAuthUrls[1]?.searchParams.get("resource")).toBe("https://mcp.example.test/author");
    expect((seenAuthUrls[1]?.searchParams.get("scope") ?? "").split(" ")).toEqual([
      "specialists.read",
      "specialists.author.read",
    ]);
    expect(seenTokenResources).toEqual([
      "https://mcp.example.test/r/quotation",
      "https://mcp.example.test/author",
    ]);
    expect(Object.keys(loadStoredCredentials(storePath)).sort()).toEqual([
      "https://mcp.example.test/author",
      "https://mcp.example.test/r/quotation",
    ]);
  });
});
