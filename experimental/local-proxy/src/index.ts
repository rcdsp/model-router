import { routeMainPrompt, type AvailableModel } from "@local/model-router-core";

export interface ProxyProvider {
  baseUrl: string;
  apiKey?: string;
}

export interface ProxyConfig {
  providers: Record<string, ProxyProvider>;
  availableModels: AvailableModel[];
  enabled?: boolean;
  ledger?: ProxyLedger;
}

export interface ProxyLedger {
  record(event: { model: string; provider?: string; inputTokens: number; outputTokens: number }): Promise<void>;
  cooldown(model: string, durationMs?: number): Promise<void>;
}

export type ProxyFetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

function promptFromMessages(messages: unknown): string {
  if (!Array.isArray(messages)) return "";
  return messages.map((message) => {
    if (!message || typeof message !== "object") return "";
    const content = (message as { content?: unknown }).content;
    if (typeof content === "string") return content;
    if (!Array.isArray(content)) return "";
    return content.filter((part) => part && typeof part === "object" && (part as any).type === "text")
      .map((part) => (part as { text?: unknown }).text)
      .filter((text): text is string => typeof text === "string")
      .join("\n");
  }).filter(Boolean).join("\n");
}

function json(data: unknown, status = 200): Response {
  return Response.json(data, { status });
}

function requestError(message: string, status = 400): Response {
  return json({ error: { message, type: "invalid_request_error" } }, status);
}

function usageFromResponse(body: unknown): { inputTokens: number; outputTokens: number } | undefined {
  if (!body || typeof body !== "object") return undefined;
  const usage = (body as { usage?: unknown }).usage;
  if (!usage || typeof usage !== "object") return undefined;
  const value = usage as Record<string, unknown>;
  const inputTokens = value.prompt_tokens ?? value.input_tokens;
  const outputTokens = value.completion_tokens ?? value.output_tokens;
  if (typeof inputTokens !== "number" || typeof outputTokens !== "number") return undefined;
  return { inputTokens, outputTokens };
}

function usageFromStream(body: string): { inputTokens: number; outputTokens: number } | undefined {
  for (const line of body.split(/\r?\n/)) {
    if (!line.startsWith("data:")) continue;
    const data = line.slice(5).trim();
    if (!data || data === "[DONE]") continue;
    try {
      const usage = usageFromResponse(JSON.parse(data));
      if (usage) return usage;
    } catch {
      // Ignore non-JSON SSE data and continue looking for a usage event.
    }
  }
  return undefined;
}

function completionsUrl(baseUrl: string): URL {
  const base = new URL(baseUrl);
  const path = base.pathname.replace(/\/+$/, "");
  base.pathname = path.endsWith("/v1")
    ? `${path}/chat/completions`
    : `${path}/v1/chat/completions`;
  return base;
}

export function createProxyHandler(config: ProxyConfig, fetchImpl: ProxyFetch = fetch) {
  return async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    if (url.pathname === "/healthz") return json({ ok: true });
    if (url.pathname === "/router/status") return json({ enabled: config.enabled !== false, modelCount: config.availableModels.length });
    if (url.pathname === "/v1/models" && request.method === "GET") {
      return json({ object: "list", data: config.availableModels.map((model) => ({ id: model.fullId, object: "model", owned_by: model.providerId })) });
    }
    if (url.pathname !== "/v1/chat/completions" || request.method !== "POST") return json({ error: "Not found" }, 404);

    let body: { model?: string; messages?: unknown; [key: string]: unknown };
    try {
      body = await request.json() as typeof body;
    } catch {
      return requestError("Invalid JSON request body");
    }
    const originalModel = body.model;
    if (typeof originalModel !== "string" || !originalModel) {
      return requestError("A model is required");
    }
    let selectedModel = originalModel;
    try {
      if (config.enabled !== false) {
        const decision = await routeMainPrompt({ prompt: promptFromMessages(body.messages), availableModels: config.availableModels });
        selectedModel = decision.model.modelId;
      }
    } catch {
      // Fail open: forward the original request unchanged.
    }

    const selectedEntry = config.availableModels.find((model) => model.modelId === selectedModel || model.fullId === selectedModel);
    const providerId = selectedEntry?.providerId ?? (originalModel?.includes("/") ? originalModel.split("/", 1)[0] : undefined);
    const provider = providerId ? config.providers[providerId] : undefined;
    if (!provider) return json({ error: `No upstream provider configured for model ${selectedModel ?? ""}` }, 502);
    const upstream = completionsUrl(provider.baseUrl);
    const headers = new Headers(request.headers);
    headers.delete("host");
    headers.delete("content-length");
    headers.set("content-type", "application/json");
    if (provider.apiKey) headers.set("authorization", `Bearer ${provider.apiKey}`);
    const upstreamBody = { ...body, model: selectedModel };
    let response: Response;
    try {
      response = await fetchImpl(upstream, { method: "POST", headers, body: JSON.stringify(upstreamBody) });
    } catch {
      return json({ error: { message: "Upstream request failed", type: "upstream_error" } }, 502);
    }
    if (response.status === 429 && config.ledger) {
      try {
        await config.ledger.cooldown(selectedEntry?.fullId ?? selectedModel);
      } catch {
        // Cooldown persistence is best effort and must not block the response.
      }
    } else if (!body.stream && config.ledger) {
      try {
        const usage = usageFromResponse(await response.clone().json());
        if (usage) await config.ledger.record({
          model: selectedEntry?.fullId ?? selectedModel,
          provider: providerId,
          ...usage,
        });
      } catch {
        // Usage accounting is best effort and must not block the response.
      }
    } else if (body.stream && config.ledger) {
      try {
        const usage = usageFromStream(await response.clone().text());
        if (usage) await config.ledger.record({
          model: selectedEntry?.fullId ?? selectedModel,
          provider: providerId,
          ...usage,
        });
      } catch {
        // Usage accounting is best effort and must not block the response.
      }
    }
    return response;
  };
}

export function createProxyServer(config: ProxyConfig, options: { port?: number; hostname?: string } = {}) {
  const handler = createProxyHandler(config);
  return Bun.serve({ port: options.port ?? 8787, hostname: options.hostname ?? "127.0.0.1", fetch: handler });
}
