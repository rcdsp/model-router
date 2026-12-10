import { describe, expect, it } from "bun:test";
import { extractPrompt, toAvailableModels } from "../src/adapter.ts";

describe("OpenCode adapter", () => {
  it("extracts text parts and ignores non-text parts", () => {
    expect(extractPrompt([
      { type: "text", text: "first" },
      { type: "file", filename: "a.ts" },
      { type: "text", text: "second" },
    ])).toBe("first\nsecond");
  });

  it("normalizes and deduplicates provider models", () => {
    const models = toAvailableModels({
      data: {
        all: [
          { id: "provider", models: {
            model: { id: "model", cost: { input: 0, output: 0 } },
          } },
          { id: "provider", models: {
            model: { id: "model", cost: { input: 0, output: 0 } },
          } },
        ],
      },
    });

    expect(models).toEqual([{
      providerId: "provider",
      modelId: "model",
      fullId: "provider/model",
      isFree: true,
    }]);
  });
});
