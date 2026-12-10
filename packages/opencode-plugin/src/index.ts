import { Plugin } from "@opencode/plugin";
import { routeMainPrompt, type AvailableModel, type RouteRequest } from "@local/model-router-core";
import { getAutoRoutingEnabled } from "./settings.ts";

interface SessionContext {
  messages: unknown[];
  estimatedContextTokens?: number;
  requireTools?: boolean;
}

function textFromMessage(message: unknown): string {
  if (!message || typeof message !== "object") return "";
  const content = (message as { content?: unknown }).content;
  if (!Array.isArray(content)) return "";
  return content
    .filter((part): part is { type: "text"; text: string } => {
      if (!part || typeof part !== "object") return false;
      const value = part as Record<string, unknown>;
      return value.type === "text" && typeof value.text === "string";
    })
    .map((part) => part.text)
    .join("\n");
}

function promptFromContext(messages: unknown[]): string {
  return messages.map(textFromMessage).filter(Boolean).join("\n");
}

function modelsFromRegistry(models: readonly unknown[]): AvailableModel[] {
  const result: AvailableModel[] = [];
  for (const entry of models) {
    if (!entry || typeof entry !== "object") continue;
    const value = entry as {
      providerID?: unknown;
      id?: unknown;
      cost?: { input?: unknown; output?: unknown };
    };
    if (typeof value.providerID !== "string" || typeof value.id !== "string") continue;
    result.push({
      providerId: value.providerID,
      modelId: value.id,
      fullId: `${value.providerID}/${value.id}`,
      isFree: value.cost?.input === 0 && value.cost?.output === 0,
    });
  }
  return result;
}

export const ModelRouterPlugin = Plugin.define({
  id: "local.model-router",
  async setup(ctx) {
    const contexts = new Map<string, SessionContext>();
    const diagnostics = ctx.options.diagnostics === true || process.env.MODEL_ROUTER_DEBUG === "1";
    const log = (event: string, metadata: Record<string, unknown> = {}) => {
      if (diagnostics) console.error(`[model-router] ${event}`, metadata);
    };

    await ctx.session.hook("context", (event) => {
      contexts.set(event.sessionID, {
        messages: event.messages,
        requireTools: Object.keys(event.tools).length > 0,
      });
    });

    await ctx.session.hook("experimental.model.resolve", async (event) => {
      if (event.kind !== "primary" || !(await getAutoRoutingEnabled(ctx.location.directory))) return;
      const context = contexts.get(event.sessionID);
      const prompt = context ? promptFromContext(context.messages) : "";
      if (!prompt) return;

      try {
        const availableModels = modelsFromRegistry((await ctx.model.list()).data);
        if (!availableModels.length) return;
        const request: RouteRequest = {
          prompt,
          availableModels,
          requireTools: context?.requireTools,
          estimatedContextTokens: context?.estimatedContextTokens,
        };
        const decision = await routeMainPrompt(request);
        const resolvedModel = event.model as { providerID: string; id: string; variant?: string };
        resolvedModel.providerID = decision.model.providerId;
        resolvedModel.id = decision.model.modelId;
        resolvedModel.variant = decision.effort;
        log("routed", { sessionID: event.sessionID, model: decision.model.fullId, effort: decision.effort });
      } catch (error) {
        log("skipped", { reason: "routing-error", error: error instanceof Error ? error.name : "unknown" });
      }
    });
  },
});

export default ModelRouterPlugin;
export { modelsFromRegistry, promptFromContext };
