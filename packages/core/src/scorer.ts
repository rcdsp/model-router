import { classifyPrompt } from "./classifier.ts";
import { loadCatalog, type CatalogEntry } from "./catalog.ts";
import { UsageLedger } from "./ledger.ts";
import type { RouteDecision, RouteRequest, Tier, ThinkingEffort } from "./types.ts";

function modelTier(capabilityScore: number): Tier {
  if (capabilityScore < 60) return "light";
  if (capabilityScore < 85) return "balanced";
  return "heavy";
}

function tierDistance(requested: Tier, available: Tier): number {
  const order: Tier[] = ["light", "balanced", "heavy"];
  return Math.abs(order.indexOf(requested) - order.indexOf(available));
}

export async function route(request: RouteRequest, ledger = new UsageLedger()): Promise<RouteDecision> {
  await ledger.load();
  const classification = request.classification ?? (request.complexity ? undefined : classifyPrompt(request.prompt, request.estimatedContextTokens, request.availableModels));
  const complexity = request.complexity ?? classification!.complexity;
  const tier: Tier = complexity === "high" ? "heavy" : complexity === "medium" ? "balanced" : "light";
  const effort: ThinkingEffort = complexity === "high" ? "high" : complexity === "medium" ? "medium" : "low";
  const catalog = await loadCatalog(request.availableModels);
  const eligible = catalog.filter((entry) => !ledger.isCooling(entry.fullId)
    && (!request.requireTools || entry.capabilities.toolCall)
    && (!request.estimatedContextTokens || entry.capabilities.context >= request.estimatedContextTokens));
  if (!eligible.length) throw new Error("No eligible models available");
  const quotaWindowMs = request.quota?.windowMs;
  const quotaTokens = request.quota?.tokens;
  const ranked = eligible.map((entry) => ({
    entry,
    distance: tierDistance(tier, modelTier(entry.capabilities.capabilityScore)),
    weight: entry.capabilities.capabilityScore * (0.4 + 0.6 * ledger.remainingQuotaRatio(entry.fullId, quotaWindowMs, quotaTokens)),
  })).sort((a, b) => a.distance - b.distance
    || b.weight - a.weight
    || Number(a.entry.isFree) - Number(b.entry.isFree)
    || a.entry.fullId.localeCompare(b.entry.fullId));
  const ordered = ranked.map(({ entry }) => entry);
  const selected = ranked[0].entry;
  return { model: selected, effort, tier, reason: `Selected ${selected.fullId} for ${complexity} complexity using capability and quota balance.`, fallbackChain: ordered.filter((m) => m.fullId !== selected.fullId) };
}
