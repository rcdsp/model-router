import { describe, expect, it } from "bun:test";
import { spawnRoutedAgent } from "../src/spawner.ts";

describe("spawnRoutedAgent", () => {
  it("executes the selected model", async () => {
    const result = await spawnRoutedAgent({
      prompt: "Find the answer",
      role: "lookup",
      availableModels: [{ providerId: "test", modelId: "fast", fullId: "test/fast", isFree: true }],
    }, async (model) => `${model.fullId}: done`);

    expect(result).toBe("test/fast: done");
  });
});
