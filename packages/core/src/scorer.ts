import { classifyPrompt } from "./classifier.ts";
import { loadCatalog, type CatalogEntry } from "./catalog.ts";
import { UsageLedger } from "./ledger.ts";
import type { RouteDecision, RouteRequest, Tier, ThinkingEffort } from "./types.ts";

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
  const ranked = eligible.map((entry) => ({ entry, weight: entry.capabilities.capabilityScore * (0.4 + 0.6 * ledger.remainingQuotaRatio(entry.fullId, quotaWindowMs, quotaTokens)) }))
    .sort((a, b) => b.weight - a.weight || Number(a.entry.isFree) - Number(b.entry.isFree));
  const ordered = [...ranked].sort((a, b) => Number(a.entry.isFree) - Number(b.entry.isFree)).map(({ entry }) => entry);
  const selected = ranked[0].entry;
  return { model: selected, effort, tier, reason: `Selected ${selected.fullId} for ${complexity} complexity using capability and quota balance.`, fallbackChain: ordered.filter((m) => m.fullId !== selected.fullId) };
}
