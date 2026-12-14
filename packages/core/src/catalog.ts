import { mkdir, rename } from "node:fs/promises";
import { dirname } from "node:path";
import type { AvailableModel, ModelCapabilities } from "./types.ts";

const DEFAULT_CAPABILITIES: ModelCapabilities = {
  capabilityScore: 50, reasoning: false, toolCall: true, context: 128_000, output: 16_000,
};
const DEFAULT_SOURCE_URL = "https://models.dev/api.json";
const SIX_HOURS = 6 * 60 * 60 * 1000;

export interface CatalogEntry extends AvailableModel { capabilities: ModelCapabilities }
export interface CatalogSyncOptions {
  cacheFile?: string;
  sourceUrl?: string;
  maxAgeMs?: number;
  now?: number;
  fetchImpl?: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  timeoutMs?: number;
}
interface CatalogCache { updatedAt: number; models: Record<string, Record<string, unknown>> }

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
  const combined = { ...(model.capabilities ?? {}), ...specs } as Record<string, unknown>;
  const context = number(combined.context, DEFAULT_CAPABILITIES.context);
  const output = number(combined.output, DEFAULT_CAPABILITIES.output);
  const toolCall = typeof combined.toolCall === "boolean"
    ? combined.toolCall
    : typeof combined.tool_call === "boolean"
      ? combined.tool_call
      : DEFAULT_CAPABILITIES.toolCall;
  return {
    ...DEFAULT_CAPABILITIES,
    context,
    output,
    reasoning: combined.reasoning === true,
    toolCall,
    release: typeof combined.release === "string" ? combined.release : undefined,
    priceTier: typeof combined.price === "string" ? combined.price : undefined,
    capabilityScore: score({ ...combined, context, output, toolCall }),
  };
}

function cachePath(cacheFile?: string): string {
  return cacheFile ?? `${process.env.HOME ?? "."}/.local/share/model-router/models-cache.json`;
}

function normalizeSource(data: unknown): Record<string, Record<string, unknown>> {
  if (!data || typeof data !== "object") throw new Error("Invalid catalog response");
  const result: Record<string, Record<string, unknown>> = {};
  const root = data as Record<string, unknown>;
  for (const [providerId, provider] of Object.entries(root)) {
    if (!provider || typeof provider !== "object") continue;
    const models = (provider as { models?: unknown }).models;
    if (!models || typeof models !== "object") continue;
    for (const [modelId, spec] of Object.entries(models as Record<string, unknown>)) {
      if (spec && typeof spec === "object") result[`${providerId}/${modelId}`] = spec as Record<string, unknown>;
    }
  }
  if (!Object.keys(result).length) throw new Error("Catalog contains no models");
  return result;
}

async function readCache(file: string): Promise<CatalogCache | undefined> {
  try {
    const data = await Bun.file(file).json() as CatalogCache | Record<string, unknown>;
    if (typeof (data as CatalogCache).updatedAt === "number" && (data as CatalogCache).models) return data as CatalogCache;
    return { updatedAt: 0, models: data as Record<string, Record<string, unknown>> };
  } catch {
    return undefined;
  }
}

async function writeCache(file: string, cache: CatalogCache): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  await Bun.write(temporary, JSON.stringify(cache, null, 2) + "\n");
  await rename(temporary, file);
}

export async function synchronizeCatalog(options: CatalogSyncOptions = {}): Promise<boolean> {
  const file = cachePath(options.cacheFile);
  const now = options.now ?? Date.now();
  const existing = await readCache(file);
  if (existing && now - existing.updatedAt < (options.maxAgeMs ?? SIX_HOURS)) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 1500);
  try {
    const response = await (options.fetchImpl ?? fetch)(options.sourceUrl ?? DEFAULT_SOURCE_URL, { signal: controller.signal });
    if (!response.ok) throw new Error(`Catalog request failed: ${response.status}`);
    const models = normalizeSource(await response.json());
    await writeCache(file, { updatedAt: now, models });
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export async function loadCatalog(models: AvailableModel[], cacheFile?: string): Promise<CatalogEntry[]> {
  const data = (await readCache(cachePath(cacheFile)))?.models ?? {};
  return models.map((model) => {
    const spec = (data[model.fullId] ?? data[model.modelId] ?? {}) as Record<string, unknown>;
    return { ...model, capabilities: capabilitiesFor(model, spec) };
  });
}
