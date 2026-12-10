import type { AvailableModel } from "@local/model-router-core";

export function extractPrompt(parts: unknown[]): string {
  return parts
    .filter((part): part is { type: "text"; text: string } => {
      if (!part || typeof part !== "object") return false;
      const value = part as Record<string, unknown>;
      return value.type === "text" && typeof value.text === "string";
    })
    .map((part) => part.text)
    .join("\n");
}

export function toAvailableModels(response: unknown): AvailableModel[] {
  if (!response || typeof response !== "object") return [];
  const data = (response as { data?: unknown }).data;
  if (!data || typeof data !== "object") return [];
  const providers = (data as { all?: unknown }).all;
  if (!Array.isArray(providers)) return [];

  const models: AvailableModel[] = [];
  for (const provider of providers) {
    if (!provider || typeof provider !== "object") continue;
    const value = provider as { id?: unknown; models?: unknown };
    if (typeof value.id !== "string" || !value.models || typeof value.models !== "object") continue;
    for (const [modelId, spec] of Object.entries(value.models)) {
      const model = spec && typeof spec === "object" ? spec as { id?: unknown; cost?: { input?: unknown; output?: unknown } } : {};
      const fullId = `${value.id}/${modelId}`;
      const isFree = value.id === "opencode" || (model.cost?.input === 0 && model.cost?.output === 0);
      models.push({ providerId: value.id, modelId: typeof model.id === "string" ? model.id : modelId, fullId, isFree });
    }
  }
  return [...new Map(models.map((model) => [model.fullId, model])).values()];
}

export async function discoverModels(client: { provider?: { list?: (options?: any) => Promise<any> } }, directory: string): Promise<AvailableModel[]> {
  if (!client.provider?.list) return [];
  try {
    return toAvailableModels(await client.provider.list({ query: { directory } }));
  } catch {
    return [];
  }
}
