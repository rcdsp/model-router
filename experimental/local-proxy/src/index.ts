import { routeMainPrompt, type AvailableModel } from "@local/model-router-core";

export interface ProxyProvider {
  baseUrl: string;
  apiKey?: string;
}

export interface ProxyConfig {
  providers: Record<string, ProxyProvider>;
  availableModels: AvailableModel[];
  enabled?: boolean;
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
    const upstream = new URL("/v1/chat/completions", provider.baseUrl.endsWith("/") ? provider.baseUrl : `${provider.baseUrl}/`);
    const headers = new Headers(request.headers);
    headers.delete("host");
    if (provider.apiKey) headers.set("authorization", `Bearer ${provider.apiKey}`);
    const upstreamBody = { ...body, model: selectedModel };
    return fetchImpl(upstream, { method: "POST", headers, body: JSON.stringify(upstreamBody) });
  };
}

export function createProxyServer(config: ProxyConfig, options: { port?: number; hostname?: string } = {}) {
  const handler = createProxyHandler(config);
  return Bun.serve({ port: options.port ?? 8787, hostname: options.hostname ?? "127.0.0.1", fetch: handler });
}
