import type { Plugin } from "@opencode-ai/plugin";
import { routeMainPrompt } from "@local/model-router-core";
import { discoverModels, extractPrompt } from "./adapter.ts";
import { createSpawnTool } from "./spawner.ts";

export const ModelRouterPlugin: Plugin = async (input) => ({
  tool: {
    spawn_routed_agent: createSpawnTool(input.client, input.directory),
  },
  async "chat.message"(hookInput, output) {
    const prompt = extractPrompt(output.parts);
    if (!prompt) return;

    const availableModels = await discoverModels(input.client, input.directory);
    if (!availableModels.length) return;

    try {
      const decision = await routeMainPrompt({
        prompt,
        availableModels,
        requireTools: true,
      });
      output.message.model = {
        providerID: decision.model.providerId,
        modelID: decision.model.modelId,
      };
      hookInput.variant = decision.effort;
    } catch {
      // Routing is fail-open: preserve OpenCode's original model selection.
    }
  },
});

export default {
  id: "local.model-router",
  server: ModelRouterPlugin,
};
export { discoverModels, extractPrompt } from "./adapter.ts";
