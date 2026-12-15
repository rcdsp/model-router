import { describe, expect, it } from "bun:test";
import { route } from "../src/scorer.ts";
import { UsageLedger } from "../src/ledger.ts";
import type { AvailableModel } from "../src/types.ts";

const fast: AvailableModel = {
  providerId: "test", modelId: "fast", fullId: "test/fast", isFree: true,
  capabilities: { capabilityScore: 70, toolCall: true, context: 128_000 },
};
const strong: AvailableModel = {
  providerId: "test", modelId: "strong", fullId: "test/strong", isFree: false,
  capabilities: { capabilityScore: 95, toolCall: true, context: 1_000_000 },
};
const light: AvailableModel = {
  providerId: "test", modelId: "light", fullId: "test/light", isFree: false,
  capabilities: { context: 128_000, output: 16_000, toolCall: false, reasoning: false },
};
const balanced: AvailableModel = {
  providerId: "test", modelId: "balanced", fullId: "test/balanced", isFree: false,
  capabilities: { context: 500_000, output: 32_000, toolCall: true, reasoning: false },
};
const heavy: AvailableModel = {
  providerId: "test", modelId: "heavy", fullId: "test/heavy", isFree: false,
  capabilities: { context: 1_000_000, output: 100_000, toolCall: true, reasoning: true },
};

function ledger() {
  return new UsageLedger(`/tmp/model-router-scorer-${crypto.randomUUID()}.json`);
}

describe("scorer", () => {
  it("maps complexity to effort and tier", async () => {
    await expect(route({ prompt: "x", complexity: "high", availableModels: [fast, strong] }, await ledger())).resolves.toMatchObject({ tier: "heavy", effort: "high" });
    await expect(route({ prompt: "x", complexity: "medium", availableModels: [fast, strong] }, await ledger())).resolves.toMatchObject({ tier: "balanced", effort: "medium" });
    await expect(route({ prompt: "x", complexity: "low", availableModels: [fast, strong] }, await ledger())).resolves.toMatchObject({ tier: "light", effort: "low" });
  });

  it("selects a model tier matching the requested complexity", async () => {
    const availableModels = [light, balanced, heavy];
    await expect(route({ prompt: "x", complexity: "low", availableModels }, await ledger())).resolves.toMatchObject({ model: { fullId: light.fullId } });
    await expect(route({ prompt: "x", complexity: "medium", availableModels }, await ledger())).resolves.toMatchObject({ model: { fullId: balanced.fullId } });
    await expect(route({ prompt: "x", complexity: "high", availableModels }, await ledger())).resolves.toMatchObject({ model: { fullId: heavy.fullId } });
  });

  it("uses deterministic nearest-tier fallback when the requested tier is absent", async () => {
    const decision = await route({
      prompt: "x",
      complexity: "medium",
      availableModels: [heavy, light],
    }, await ledger());
    expect(decision.model.fullId).toBe(heavy.fullId);
  });

  it("filters tools and context, and avoids cooled models", async () => {
    const noTools = { ...fast, fullId: "test/no-tools", modelId: "no-tools", capabilities: { toolCall: false, context: 1_000_000 } };
    const medium = { ...fast, fullId: "test/medium", modelId: "medium", capabilities: { toolCall: true, context: 500_000 } };
    const current = await ledger();
    await current.load();
    await current.cooldown(strong.fullId, 60_000);
    const decision = await route({ prompt: "x", requireTools: true, estimatedContextTokens: 500_000, availableModels: [noTools, strong, medium] }, current);
    expect(decision.model.fullId).toBe("test/medium");
    expect(decision.fallbackChain.map((model) => model.fullId)).not.toContain(strong.fullId);
    expect(decision.fallbackChain).not.toContainEqual(noTools);
  });

  it("fails when every model is ineligible", async () => {
    const current = await ledger();
    await current.load();
    await current.cooldown(fast.fullId, 60_000);
    await current.cooldown(strong.fullId, 60_000);
    await expect(route({ prompt: "x", availableModels: [fast, strong] }, current)).rejects.toThrow("No eligible models available");
  });
});
