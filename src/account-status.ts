import { DEFAULT_API_KEY_ENV, loadStoredCredentials, resolveAuth } from "./oauth.js";

type Diagnosis = {
  ready: boolean;
  reason: string;
  next_step: string;
  run_uses_chat_credits: true;
  starter_prompts: string[];
};

function unavailable(reason: string, next_step: string): Diagnosis {
  return { ready: false, reason, next_step, run_uses_chat_credits: true, starter_prompts: [] };
}

/** Performs only the read-only get_account_status tool call; never starts a specialist run. */
export async function diagnoseRole(options: {
  resourceUrl: string;
  credentialPath?: string | undefined;
  fetchFn?: typeof fetch | undefined;
  loginToken?: string | undefined;
}): Promise<Diagnosis> {
  const fetchFn = options.fetchFn ?? fetch;
  const login = "Run login --role <slug> again and grant specialists.read and specialists.run.";
  const cred = loadStoredCredentials(options.credentialPath)[options.resourceUrl];
  if (cred && process.env[DEFAULT_API_KEY_ENV]?.trim()) {
    return unavailable(
      "Both a specialist login and an API key are configured.",
      `Unset ${DEFAULT_API_KEY_ENV} for OAuth, or log out of this specialist to use the key.`,
    );
  }
  let auth;
  try {
    auth = options.loginToken
      ? { token: options.loginToken, source: "oauth" as const }
      : await resolveAuth({ ...options, fetchFn });
  } catch {
    return unavailable("Credential refresh failed.", login);
  }
  if (!auth) return unavailable("Credentials are missing or expired.", login);
  if (auth.source === "oauth" && cred?.scope) {
    const scopes = cred.scope.split(/\s+/);
    if (!scopes.includes("specialists.read") && !scopes.includes("wallet.read")) {
      return unavailable("The connection lacks permission to check account status.", login);
    }
    if (!scopes.includes("specialists.run")) {
      return unavailable("The connection lacks specialists.run permission.", login);
    }
  }
  try {
    const headers: Record<string, string> = {
      authorization: `Bearer ${auth.token}`,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    };
    const post = (message: object) =>
      fetchFn(options.resourceUrl, {
        method: "POST",
        headers,
        body: JSON.stringify(message),
        redirect: "error",
        signal: AbortSignal.timeout(15_000),
      });
    const parse = async (response: Response): Promise<any> => {
      const text = await response.text();
      if (response.headers.get("content-type")?.includes("text/event-stream")) {
        const data = text
          .split(/\r?\n/)
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trim())
          .join("\n");
        return JSON.parse(data);
      }
      return JSON.parse(text);
    };
    const init = await post({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-03-26",
        capabilities: {},
        clientInfo: { name: "agenticos-specialists-cli", version: "1.3.0" },
      },
    });
    if (init.status === 401 || init.status === 403)
      return unavailable("Credentials are expired or lack permission.", login);
    if (!init.ok || (await parse(init)).error)
      return unavailable("Could not initialize the account check.", "Retry status --role <slug>.");
    const session = init.headers.get("mcp-session-id");
    if (session) headers["mcp-session-id"] = session;
    const notification = await post({ jsonrpc: "2.0", method: "notifications/initialized" });
    if (!notification.ok)
      return unavailable("Could not initialize the account check.", "Retry status --role <slug>.");
    const response = await post({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "get_account_status", arguments: {} },
    });
    if (response.status === 401 || response.status === 403)
      return unavailable("Credentials are expired or lack permission.", login);
    if (!response.ok) return unavailable("Account status is unavailable.", "Retry status --role <slug>.");
    const payload = await parse(response);
    const result = payload.result;
    if (payload.error || result?.isError)
      return unavailable(
        "Account status is unavailable or access was denied.",
        `${login} If needed, hire the specialist in AgenticOS Chat.`,
      );
    let content = result?.structuredContent;
    if (!content && Array.isArray(result?.content)) {
      const text = result.content.find((item: { type?: string }) => item.type === "text")?.text;
      if (text) content = JSON.parse(text);
    }
    const data = content?.data ?? content;
    if (content?.ok === false || !data?.readiness || typeof data.readiness.ready !== "boolean") {
      return unavailable(
        "Account readiness could not be determined.",
        "Open the specialist in AgenticOS Chat to check its hire and account status, then retry.",
      );
    }
    return {
      ready: data.readiness.ready,
      reason: typeof data.readiness.reason === "string" ? data.readiness.reason : "",
      next_step: typeof data.readiness.next_step === "string" ? data.readiness.next_step : "",
      run_uses_chat_credits: true,
      starter_prompts: Array.isArray(data.starter_prompts)
        ? data.starter_prompts.filter((s: unknown): s is string => typeof s === "string")
        : [],
    };
  } catch {
    return unavailable(
      "Account status check failed or timed out.",
      "Check your connection and retry status --role <slug>.",
    );
  }
}
