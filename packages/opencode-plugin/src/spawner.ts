import {
  markCooldown,
  routeSubtask,
  type AvailableModel,
  type TaskRole,
} from "@local/model-router-core";

export interface SpawnInput {
  prompt: string;
  availableModels: AvailableModel[];
  role?: TaskRole;
  complexity?: "low" | "medium" | "high";
  estimatedContextTokens?: number;
}

export async function selectSubtaskModel(input: SpawnInput) {
  return routeSubtask(input);
}

export async function spawnRoutedAgent<T>(
  input: SpawnInput,
  execute: (model: AvailableModel, prompt: string) => Promise<T>,
): Promise<T> {
  const decision = await selectSubtaskModel(input);
  const candidates = [decision.model, ...decision.fallbackChain];
  let lastError: unknown;
  for (const model of candidates) {
    try {
      return await execute(model, input.prompt);
    } catch (error) {
      lastError = error;
      await markCooldown(model.fullId).catch(() => undefined);
    }
  }
  throw lastError ?? new Error("All routed sub-agent models failed");
}
