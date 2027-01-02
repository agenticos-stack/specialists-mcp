import { createHash, randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

/**
 * Published AgenticOS Specialists OAuth 2.1 capability scopes.
 *
 * Note: There is intentionally NO `offline_access` scope. Long-lived renewal
 * uses an opt-in, rotating `mcp_rt_` refresh token (30-day issuance cap) issued
 * when a public client registers `refresh_token` and the member ticks
 * `allow_refresh` on the consent screen.
 */
export const DEFAULT_SPECIALISTS_SCOPES = ["specialists.read", "specialists.run"] as const;

/**
 * Opt-in authoring scopes for creating, validating, testing, and previewing
 * owned specialist drafts on `https://mcp.agenticos.hk/author` (and
 * backward-compat Hub `--url https://mcp.agenticos.hk/specialists`).
 *
 * Intentionally excluded from default consumer logins unless requested via
 * `includeAuthorScopes: true` (`--author`) or explicit `scopes` (`--scopes`).
 */
export const SPECIALIST_AUTHOR_SCOPES = [
  "specialists.author.read",
  "specialists.author.write",
  "specialists.author.test",
] as const;

export const DEFAULT_API_KEY_ENV = "AGENTICOS_API_KEY";

export type ProtectedResourceMetadata = {
  resource: string;
  authorization_servers: string[];
  scopes_supported?: string[] | undefined;
};

export type AuthorizationServerMetadata = {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  registration_endpoint?: string | undefined;
};

export type StoredOAuthCredential = {
  resourceUrl: string;
  authorizationServer: string;
  tokenEndpoint: string;
  clientId: string;
  accessToken: string;
  refreshToken?: string | undefined;
  expiresAtMs?: number | undefined;
  scope?: string | undefined;
};

export function defaultCredentialStorePath(): string {
  const xdg = process.env.XDG_CONFIG_HOME?.trim();
  const base = xdg && xdg.length > 0 ? xdg : join(homedir(), ".config");
  return join(base, "agenticos-specialists-mcp", "credentials.json");
}

function base64UrlEncode(buf: Uint8Array): string {
  return Buffer.from(buf)
    .toString("base64")
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

/** Never request `offline_access` — AgenticOS uses opt-in `allow_refresh` + `mcp_rt_` rotation. */
export function filterScopesWithoutOfflineAccess(scopes: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of scopes) {
    const scope = raw.trim();
    if (!scope || scope === "offline_access" || seen.has(scope)) continue;
    seen.add(scope);
    out.push(scope);
  }
  return out;
}

/** True when a scope grants Hub specialist authoring access (`specialists.author.*`). */
export function isSpecialistAuthorScope(scope: string): boolean {
  return scope.trim().startsWith("specialists.author.");
}

/**
 * Resolve the OAuth scope list to request during login:
 * - Always strips `offline_access`.
 * - When `explicitScopes` (`--scopes`) is supplied, preserves it as an exact
 *   override (even when `--author` is passed to route to `/author`).
 * - Keeps default consumer logins least-privilege by stripping `specialists.author.*`
 *   from discovered `scopes_supported` unless `includeAuthorScopes` is true.
 */
export function resolveRequestedSpecialistsScopes(options: {
  explicitScopes?: readonly string[] | undefined;
  discoveredScopes?: readonly string[] | undefined;
  includeAuthorScopes?: boolean | undefined;
}): string[] {
  if (options.explicitScopes && options.explicitScopes.length > 0) {
    return filterScopesWithoutOfflineAccess(options.explicitScopes);
  }
  if (options.includeAuthorScopes) {
    return filterScopesWithoutOfflineAccess([
      ...(options.discoveredScopes ?? DEFAULT_SPECIALISTS_SCOPES),
      ...SPECIALIST_AUTHOR_SCOPES,
    ]);
  }
  return [...DEFAULT_SPECIALISTS_SCOPES];
}

export function generatePkcePair(): { verifier: string; challenge: string; method: "S256" } {
  const verifier = base64UrlEncode(randomBytes(32));
  const challenge = base64UrlEncode(createHash("sha256").update(verifier).digest());
  return { verifier, challenge, method: "S256" };
}

export function loadStoredCredentials(
  filePath = defaultCredentialStorePath(),
): Record<string, StoredOAuthCredential> {
  if (!existsSync(filePath)) return {};
  try {
    const raw = JSON.parse(readFileSync(filePath, "utf8")) as unknown;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    return raw as Record<string, StoredOAuthCredential>;
  } catch {
    return {};
  }
}

export function saveStoredCredential(
  cred: StoredOAuthCredential,
  filePath = defaultCredentialStorePath(),
): void {
  const dir = dirname(filePath);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const existing = loadStoredCredentials(filePath);
  existing[cred.resourceUrl] = cred;
  writeFileSync(filePath, `${JSON.stringify(existing, null, 2)}\n`, { mode: 0o600 });
  chmodSync(filePath, 0o600);
}

export function removeStoredCredential(
  resourceUrl?: string,
  filePath = defaultCredentialStorePath(),
): void {
  if (!resourceUrl) {
    rmSync(filePath, { force: true });
    return;
  }
  const existing = loadStoredCredentials(filePath);
  delete existing[resourceUrl];
  if (Object.keys(existing).length === 0) {
    rmSync(filePath, { force: true });
    return;
  }
  writeFileSync(filePath, `${JSON.stringify(existing, null, 2)}\n`, { mode: 0o600 });
  chmodSync(filePath, 0o600);
}

export async function discoverProtectedResourceMetadata(
  mcpUrl: string,
  fetchFn: typeof fetch = fetch,
): Promise<ProtectedResourceMetadata> {
  const target = new URL(mcpUrl);
  const probe = await fetchFn(mcpUrl, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }),
  });

  let metadataUrl: string | null = null;
  const wwwAuth = probe.headers.get("www-authenticate") ?? "";
  const match = wwwAuth.match(/resource_metadata="([^"]+)"/i);
  if (match?.[1]) {
    metadataUrl = match[1];
  } else {
    metadataUrl = `${target.origin}/.well-known/oauth-protected-resource${target.pathname}`;
  }

  const res = await fetchFn(metadataUrl, { headers: { accept: "application/json" } });
  if (!res.ok) {
    throw new Error(
      `Failed to fetch OAuth protected resource metadata from ${metadataUrl} (HTTP ${res.status})`,
    );
  }
  const data = (await res.json()) as ProtectedResourceMetadata;
  if (!Array.isArray(data.authorization_servers) || data.authorization_servers.length === 0) {
    throw new Error(`Protected resource metadata at ${metadataUrl} lists no authorization_servers`);
  }
  return {
    ...data,
    ...(Array.isArray(data.scopes_supported)
      ? { scopes_supported: filterScopesWithoutOfflineAccess(data.scopes_supported) }
      : {}),
  };
}

export async function fetchAuthorizationServerMetadata(
  issuerUrl: string,
  fetchFn: typeof fetch = fetch,
): Promise<AuthorizationServerMetadata> {
  const base = issuerUrl.replace(/\/+$/, "");
  const res = await fetchFn(`${base}/.well-known/oauth-authorization-server`, {
    headers: { accept: "application/json" },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch authorization server metadata from ${base} (HTTP ${res.status})`);
  }
  return (await res.json()) as AuthorizationServerMetadata;
}

export class LoopbackAuthorizationTimeoutError extends Error {
  constructor() {
    super("Authorization timed out. Retry login.");
    this.name = "LoopbackAuthorizationTimeoutError";
  }
}

async function waitForLoopbackCallback(): Promise<{
  redirectUri: string;
  waitForCode: Promise<{ code: string; state: string | null }>;
  close: () => void;
}> {
  let resolveCallback!: (value: { code: string; state: string | null }) => void;
  let rejectCallback!: (err: Error) => void;
  const waitForCode = new Promise<{ code: string; state: string | null }>((resolve, reject) => {
    resolveCallback = resolve;
    rejectCallback = reject;
  });

  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url ?? "/", "http://127.0.0.1");
    if (reqUrl.pathname !== "/callback") {
      res.writeHead(404).end("Not found");
      return;
    }
    const err = reqUrl.searchParams.get("error");
    const errDesc = reqUrl.searchParams.get("error_description");
    if (err) {
      res.writeHead(400, { "content-type": "text/html; charset=utf-8" });
      res.end(`<p>Authorization failed: ${err} ${errDesc ?? ""}</p>`);
      rejectCallback(new Error(`OAuth authorization failed: ${err} ${errDesc ?? ""}`.trim()));
      return;
    }
    const code = reqUrl.searchParams.get("code");
    const state = reqUrl.searchParams.get("state");
    if (!code) {
      res.writeHead(400).end("Missing authorization code");
      rejectCallback(new Error("Missing OAuth authorization code"));
      return;
    }
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(
      "<!doctype html><html><body><h2>AgenticOS Specialists MCP connected</h2><p>You can close this tab and return to your terminal.</p></body></html>",
    );
    resolveCallback({ code, state });
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const addr = server.address();
  if (!addr || typeof addr === "string") {
    server.close();
    throw new Error("Failed to bind loopback callback port");
  }
  return {
    redirectUri: `http://127.0.0.1:${addr.port}/callback`,
    waitForCode,
    close: () => server.close(),
  };
}

/**
 * Perform interactive OAuth 2.1 + PKCE (`S256`) browser login with RFC 7591
 * Dynamic Client Registration (requesting `refresh_token` grant so the member
 * can opt into 30-day `allow_refresh` / `mcp_rt_` renewal — never `offline_access`).
 */
export async function loginSpecialistsMcpOAuth(options: {
  resourceUrl: string;
  scopes?: readonly string[] | undefined;
  includeAuthorScopes?: boolean | undefined;
  credentialPath?: string | undefined;
  fetchFn?: typeof fetch | undefined;
  openUrlFn?: ((url: string) => void) | undefined;
  device?: boolean | undefined;
  devicePromptFn?: ((verificationUri: string, userCode: string) => void) | undefined;
}): Promise<StoredOAuthCredential> {
  if (options.device) {
    const resource = new URL(options.resourceUrl);
    if (
      resource.origin !== "https://mcp.agenticos.hk" ||
      !/^\/r\/[a-z0-9][a-z0-9_-]{0,79}$/.test(resource.pathname) ||
      resource.href !== resource.origin + resource.pathname
    ) {
      throw new Error(
        "Device login is available only for official single-role resources. Use login --role <slug> --device.",
      );
    }
  }
  const baseFetch = options.fetchFn ?? fetch;
  const fetchFn: typeof fetch = (input, init) =>
    baseFetch(input, {
      ...init,
      signal: init?.signal ?? AbortSignal.timeout(15_000),
    });
  const resourceMeta = await discoverProtectedResourceMetadata(options.resourceUrl, fetchFn);
  const authServer = resourceMeta.authorization_servers[0]!;
  const asMeta = await fetchAuthorizationServerMetadata(authServer, fetchFn);

  const origin = new URL(asMeta.authorization_endpoint).origin;
  if (
    options.device &&
    (origin !== "https://api-v2.agenticos.hk" ||
      [asMeta.token_endpoint, asMeta.registration_endpoint, asMeta.issuer].some(
        (url) => !url || new URL(url).origin !== origin,
      ))
  ) {
    throw new Error("Device login requires the official AgenticOS authorization server.");
  }
  const loopback = options.device ? undefined : await waitForLoopbackCallback();
  const redirectUri = loopback?.redirectUri ?? `${origin}/v2/marketplace-oauth/device/callback`;
  try {
    let clientId = "agenticos-specialists-mcp-cli";
    if (asMeta.registration_endpoint) {
      const dcr = await fetchFn(asMeta.registration_endpoint, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({
          client_name: "AgenticOS Specialists MCP CLI",
          redirect_uris: [redirectUri],
          grant_types: ["authorization_code", "refresh_token"],
          response_types: ["code"],
          token_endpoint_auth_method: "none",
        }),
      });
      if (dcr.ok) {
        const reg = (await dcr.json()) as { client_id?: string };
        if (typeof reg.client_id === "string" && reg.client_id.length > 0) {
          clientId = reg.client_id;
        }
      }
    }

    const pkce = generatePkcePair();
    const state = base64UrlEncode(randomBytes(16));
    const scopes = resolveRequestedSpecialistsScopes({
      explicitScopes: options.scopes,
      discoveredScopes: resourceMeta.scopes_supported,
      includeAuthorScopes: options.includeAuthorScopes,
    });

    let code: string;
    let returnedState: string | null;
    if (options.device) {
      const postDevice = async (path: string, body: object, timeoutMs: number) => {
        try {
          return await fetchFn(`${origin}/v2/marketplace-oauth/device/${path}`, {
            method: "POST",
            redirect: "error",
            signal: AbortSignal.timeout(Math.max(1, timeoutMs)),
            headers: { "content-type": "application/json", accept: "application/json" },
            body: JSON.stringify(body),
          });
        } catch {
          throw new Error(
            "Device authorization request failed or timed out. Retry login --role <slug> --device.",
          );
        }
      };
      const start = await postDevice(
        "start",
        {
          client_id: clientId,
          resource: options.resourceUrl,
          scope: scopes.join(" "),
          code_challenge: pkce.challenge,
          state,
        },
        15_000,
      );
      if (!start.ok)
        throw new Error(`Device authorization could not start (HTTP ${start.status}). Retry login.`);
      let device: {
        device_code?: string;
        user_code?: string;
        verification_uri?: string;
        expires_in?: number;
        interval?: number;
      };
      try {
        device = (await start.json()) as typeof device;
      } catch {
        throw new Error("Invalid device authorization response. Retry login.");
      }
      if (
        !device.device_code ||
        !device.user_code ||
        !device.verification_uri ||
        !Number.isFinite(device.expires_in) ||
        device.expires_in! <= 0 ||
        !Number.isFinite(device.interval) ||
        device.interval! <= 0
      ) {
        throw new Error("Invalid device authorization response. Retry login.");
      }
      let verification: URL;
      try {
        verification = new URL(device.verification_uri);
      } catch {
        throw new Error("Invalid device verification URL. Retry login.");
      }
      if (
        verification.origin !== origin ||
        verification.pathname !== "/v2/marketplace-oauth/device/verify" ||
        verification.username ||
        verification.password ||
        device.verification_uri.includes(device.device_code) ||
        device.user_code.includes(device.device_code)
      ) {
        throw new Error("Invalid device verification URL. Retry login.");
      }
      if (options.devicePromptFn) options.devicePromptFn(device.verification_uri, device.user_code);
      else
        process.stderr.write(
          `Open ${device.verification_uri}\nEnter code: ${device.user_code}\nDo not share this code. Check the specialist and account before approving.\n`,
        );
      const deadline = Date.now() + Math.min(device.expires_in!, 600) * 1000;
      let interval = device.interval! * 1000;
      let result: { code: string; state: string | null } | undefined;
      while (Date.now() < deadline) {
        await new Promise((resolve) =>
          setTimeout(resolve, Math.min(interval, Math.max(0, deadline - Date.now()))),
        );
        if (Date.now() >= deadline) break;
        const response = await postDevice(
          "poll",
          { device_code: device.device_code },
          Math.min(15_000, deadline - Date.now()),
        );
        let body: { error?: string; code?: string; state?: string };
        try {
          body = (await response.json()) as typeof body;
        } catch {
          throw new Error("Invalid device authorization response. Retry login.");
        }
        if (response.ok && body.code && typeof body.state === "string") {
          result = { code: body.code, state: body.state };
          break;
        }
        if (response.status === 400 && body.error === "authorization_pending") continue;
        if (response.status === 400 && body.error === "slow_down") {
          interval += 5000;
          continue;
        }
        if (body.error === "access_denied")
          throw new Error("Device authorization was denied. Retry login to approve access.");
        if (body.error === "expired_token")
          throw new Error("Device authorization expired. Retry login for a new code.");
        throw new Error("Device authorization failed. Retry login for a new code.");
      }
      if (!result) throw new Error("Device authorization expired. Retry login for a new code.");
      ({ code, state: returnedState } = result);
    } else {
      const authUrl = new URL(asMeta.authorization_endpoint);
      authUrl.searchParams.set("response_type", "code");
      authUrl.searchParams.set("client_id", clientId);
      authUrl.searchParams.set("redirect_uri", redirectUri);
      authUrl.searchParams.set("code_challenge", pkce.challenge);
      authUrl.searchParams.set("code_challenge_method", pkce.method);
      authUrl.searchParams.set("state", state);
      authUrl.searchParams.set("resource", options.resourceUrl);
      if (scopes.length > 0) {
        authUrl.searchParams.set("scope", scopes.join(" "));
      }

      if (options.openUrlFn) {
        options.openUrlFn(authUrl.toString());
      } else {
        process.stderr.write(
          `\nOpen this URL in your browser to authorize AgenticOS Specialists MCP:\n\n  ${authUrl.toString()}\n\nWaiting for callback on ${redirectUri} ...\n`,
        );
      }

      let timer: NodeJS.Timeout | undefined;
      try {
        ({ code, state: returnedState } = await Promise.race([
          loopback!.waitForCode,
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new LoopbackAuthorizationTimeoutError()), 600_000);
          }),
        ]));
      } finally {
        if (timer) clearTimeout(timer);
      }
    }
    if (returnedState !== state) {
      throw new Error("OAuth state mismatch");
    }

    const tokenRes = await fetchFn(asMeta.token_endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        accept: "application/json",
      },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri,
        client_id: clientId,
        code_verifier: pkce.verifier,
        resource: options.resourceUrl,
      }),
    });
    if (!tokenRes.ok) {
      throw new Error(`OAuth token exchange failed (HTTP ${tokenRes.status})`);
    }
    const tokens = (await tokenRes.json()) as {
      access_token: string;
      refresh_token?: string;
      expires_in?: number;
      scope?: string;
    };
    const stored: StoredOAuthCredential = {
      resourceUrl: options.resourceUrl,
      authorizationServer: asMeta.issuer,
      tokenEndpoint: asMeta.token_endpoint,
      clientId,
      accessToken: tokens.access_token,
      ...(tokens.refresh_token ? { refreshToken: tokens.refresh_token } : {}),
      ...(typeof tokens.expires_in === "number"
        ? { expiresAtMs: Date.now() + tokens.expires_in * 1000 }
        : {}),
      ...(tokens.scope ? { scope: tokens.scope } : {}),
    };
    saveStoredCredential(stored, options.credentialPath);
    return stored;
  } finally {
    loopback?.close();
  }
}

/**
 * Rotate a stored `mcp_rt_` refresh token at the authorization server and
 * persist the updated access/refresh tokens (`0600`).
 */
export async function refreshStoredAccessToken(options: {
  resourceUrl: string;
  credentialPath?: string | undefined;
  fetchFn?: typeof fetch | undefined;
}): Promise<StoredOAuthCredential | undefined> {
  const storePath = options.credentialPath ?? defaultCredentialStorePath();
  const stored = loadStoredCredentials(storePath)[options.resourceUrl];
  if (!stored?.refreshToken) return undefined;

  const fetchFn = options.fetchFn ?? fetch;
  const res = await fetchFn(stored.tokenEndpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: stored.refreshToken,
      client_id: stored.clientId,
      resource: stored.resourceUrl,
    }),
  });
  if (!res.ok) return undefined;
  const refreshed = (await res.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
  };
  if (!refreshed.access_token) return undefined;

  const updated: StoredOAuthCredential = {
    ...stored,
    accessToken: refreshed.access_token,
    refreshToken: refreshed.refresh_token ?? stored.refreshToken,
    ...(typeof refreshed.expires_in === "number"
      ? { expiresAtMs: Date.now() + refreshed.expires_in * 1000 }
      : {}),
    ...(refreshed.scope ? { scope: refreshed.scope } : {}),
  };
  saveStoredCredential(updated, storePath);
  return updated;
}

export type ResolvedAuth = {
  token: string;
  source: "api_key" | "oauth";
};

/**
 * Resolve a valid Bearer token from `AGENTICOS_API_KEY` (`aosk_...`) or stored
 * OAuth credentials (auto-refreshing `mcp_rt_` if expiring within 60 seconds).
 */
export async function resolveAuth(options: {
  resourceUrl: string;
  apiKeyEnvVar?: string | undefined;
  credentialPath?: string | undefined;
  fetchFn?: typeof fetch | undefined;
}): Promise<ResolvedAuth | undefined> {
  const envName = options.apiKeyEnvVar ?? DEFAULT_API_KEY_ENV;
  const envToken = process.env[envName]?.trim();
  const storePath = options.credentialPath ?? defaultCredentialStorePath();
  if (envToken) {
    if (
      new URL(options.resourceUrl).pathname.startsWith("/r/") &&
      loadStoredCredentials(storePath)[options.resourceUrl]
    ) {
      throw new Error(
        `Two accounts may be configured. Unset ${envName} to use your saved specialist login, or log out of this role first to use the key.`,
      );
    }
    return { token: envToken, source: "api_key" };
  }
  const stored = loadStoredCredentials(storePath)[options.resourceUrl];
  if (!stored) return undefined;

  const expiringSoon = stored.expiresAtMs !== undefined && Date.now() >= stored.expiresAtMs - 60_000;
  if (!expiringSoon) return { token: stored.accessToken, source: "oauth" };

  const refreshed = await refreshStoredAccessToken({
    resourceUrl: options.resourceUrl,
    credentialPath: storePath,
    fetchFn: options.fetchFn,
  });
  return refreshed ? { token: refreshed.accessToken, source: "oauth" } : undefined;
}

/** Convenience wrapper returning just the Bearer token string, if available. */
export async function resolveAccessToken(options: {
  resourceUrl: string;
  apiKeyEnvVar?: string | undefined;
  credentialPath?: string | undefined;
  fetchFn?: typeof fetch | undefined;
}): Promise<string | undefined> {
  const resolved = await resolveAuth(options);
  return resolved?.token;
}
