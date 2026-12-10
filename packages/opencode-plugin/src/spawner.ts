import { tool, type ToolDefinition } from "@opencode-ai/plugin";
import {
  markCooldown,
  routeSubtask,
  type AvailableModel,
  type TaskRole,
} from "@local/model-router-core";
import { discoverModels } from "./adapter.ts";

export interface SpawnInput {
  prompt: string;
  availableModels: AvailableModel[];
  role?: TaskRole;
  complexity?: "low" | "medium" | "high";
  estimatedContextTokens?: number;
}

type OpenCodeClient = {
  provider?: { list?: (options?: any) => Promise<any> };
  session?: {
    create?: (options?: any) => Promise<any>;
    prompt?: (options: any) => Promise<any>;
  };
};

export async function selectSubtaskModel(input: SpawnInput) {
  return routeSubtask(input);
}

export async function spawnRoutedAgent<T>(input: SpawnInput, execute: (model: AvailableModel, prompt: string) => Promise<T>): Promise<T> {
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

function textFromParts(parts: unknown): string {
  if (!Array.isArray(parts)) return "";
  return parts
    .filter((part): part is { type: "text"; text: string } => {
      if (!part || typeof part !== "object") return false;
      const value = part as Record<string, unknown>;
      return value.type === "text" && typeof value.text === "string";
    })
    .map((part) => part.text)
    .join("\n");
}

export function createSpawnTool(client: OpenCodeClient, directory: string): ToolDefinition {
  return tool({
    description: "Run a task using a model selected by the model router.",
    args: {
      prompt: tool.schema.string().min(1).describe("The sub-agent task"),
      role: tool.schema.enum(["lookup", "search", "implementation", "refactor", "review", "tests", "docs", "architecture"]).optional(),
      complexity: tool.schema.enum(["low", "medium", "high"]).optional(),
      estimatedContextTokens: tool.schema.number().int().positive().optional(),
    },
    async execute(args) {
      if (!client.session?.create || !client.session.prompt) {
        throw new Error("OpenCode session SDK is unavailable");
      }
      const availableModels = await discoverModels(client, directory);
      const result = await spawnRoutedAgent({ ...args, availableModels }, async (model) => {
        const created = await client.session!.create!({
          query: { directory },
          body: { title: `Routed sub-agent: ${args.prompt.slice(0, 60)}` },
        });
        const sessionID = created?.data?.id;
        if (typeof sessionID !== "string") throw new Error("OpenCode did not return a child session ID");
        const response = await client.session!.prompt!({
          query: { directory },
          path: { id: sessionID },
          body: {
            model: { providerID: model.providerId, modelID: model.modelId },
            parts: [{ type: "text", text: args.prompt }],
          },
        });
        return textFromParts(response?.data?.parts) || "The routed sub-agent returned no text.";
      });
      return result;
    },
  });
}
