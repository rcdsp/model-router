import type { AvailableModel, ModelCapabilities } from "./types.ts";

const DEFAULT_CAPABILITIES: ModelCapabilities = {
  capabilityScore: 50, reasoning: false, toolCall: true, context: 128_000, output: 16_000,
};

export interface CatalogEntry extends AvailableModel { capabilities: ModelCapabilities }

function number(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function score(spec: Record<string, unknown>): number {
  const context = Math.min(1, number(spec.context, 128_000) / 1_000_000);
  const output = Math.min(1, number(spec.output, 16_000) / 100_000);
  const reasoning = spec.reasoning === true ? 0.25 : 0;
  const tools = spec.tool_call === true || spec.toolCall === true ? 0.15 : 0;
  return Math.round(Math.min(100, 35 + context * 20 + output * 10 + reasoning * 100 + tools * 100));
}

export function capabilitiesFor(model: AvailableModel, specs: Record<string, unknown> = {}): ModelCapabilities {
  const context = number(specs.context, DEFAULT_CAPABILITIES.context);
  const output = number(specs.output, DEFAULT_CAPABILITIES.output);
  return {
    ...DEFAULT_CAPABILITIES,
    context,
    output,
    reasoning: specs.reasoning === true,
    toolCall: specs.tool_call === true || specs.toolCall === true || DEFAULT_CAPABILITIES.toolCall,
    release: typeof specs.release === "string" ? specs.release : undefined,
    priceTier: typeof specs.price === "string" ? specs.price : undefined,
    capabilityScore: score({ ...specs, context, output }),
  };
}

export async function loadCatalog(models: AvailableModel[], cacheFile?: string): Promise<CatalogEntry[]> {
  let data: Record<string, unknown> = {};
  const path = cacheFile ?? `${process.env.HOME ?? "."}/.local/share/model-router/models-cache.json`;
  try {
    const file = Bun.file(path);
    if (await file.exists()) data = await file.json();
  } catch { /* Offline or malformed cache: use conservative defaults. */ }
  return models.map((model) => {
    const spec = (data[model.fullId] ?? data[model.modelId] ?? {}) as Record<string, unknown>;
    return { ...model, capabilities: capabilitiesFor(model, spec) };
  });
}
