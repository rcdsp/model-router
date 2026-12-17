import { appendFile } from "node:fs/promises";
import { Plugin } from "@opencode/plugin";
import {
  classifyWithJev,
  createJevClassifier,
  markCooldown,
  recordUsage,
  routeMainPrompt,
  routeSubtask,
  synchronizeCatalog,
  type AvailableModel,
  type Classification,
  type JevClassifier,
  type RouteRequest,
} from "@local/model-router-core";
import { getAutoRoutingEnabled, setAutoRoutingEnabled } from "./settings.ts";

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

function textFromPromptInput(input: unknown): string {
  if (!input || typeof input !== "object") return "";
  const value = input as { text?: unknown; parts?: unknown[] };
  if (typeof value.text === "string") return value.text;
  if (Array.isArray(value.parts)) {
    return value.parts
      .filter((part): part is { type: "text"; text: string } => {
        if (!part || typeof part !== "object") return false;
        const item = part as Record<string, unknown>;
        return item.type === "text" && typeof item.text === "string";
      })
      .map((part) => part.text)
      .join("\n");
  }
  return "";
}

export function formatRouteDiagnostic(input: {
  source: Classification["source"];
  complexity: Classification["complexity"];
  role: Classification["role"];
  orchestration: boolean;
  model: string;
  effort: string;
  appliedEffort?: string;
  tier: string;
  fallback: boolean;
}): string {
  return [
    "Model router decision",
    `Source: ${input.source}`,
    `Complexity: ${input.complexity}`,
    `Role: ${input.role}`,
    `Orchestration: ${input.orchestration ? "recommended" : "not recommended"}`,
    `Model: ${input.model}`,
    `Thinking effort: ${input.effort}${input.appliedEffort && input.appliedEffort !== input.effort ? ` (applied: ${input.appliedEffort})` : ""}`,
    `Tier: ${input.tier}`,
    `Fallback available: ${input.fallback ? "yes" : "no"}`,
  ].join("\n");
}

export function jevConfigFrom(options: Record<string, unknown>, env: NodeJS.ProcessEnv = process.env) {
  const apiKey = typeof options.typesafeApiKey === "string"
    ? options.typesafeApiKey
    : typeof options.jevApiKey === "string"
      ? options.jevApiKey
      : env.TYPESAFE_API_KEY ?? env.JEV_API_KEY;
  if (!apiKey) return undefined;
  return { apiKey, timeoutMs: 800 };
}

function modelsFromRegistry(models: readonly unknown[]): AvailableModel[] {
  const result: AvailableModel[] = [];
  for (const entry of models) {
    if (!entry || typeof entry !== "object") continue;
    const value = entry as {
      providerID?: unknown;
      id?: unknown;
      cost?: { input?: unknown; output?: unknown } | Array<{ input?: unknown; output?: unknown }>;
      capabilities?: { tools?: unknown; context?: unknown; output?: unknown };
      limit?: { context?: unknown; output?: unknown };
      variants?: unknown;
    };
    if (typeof value.providerID !== "string" || typeof value.id !== "string") continue;
    const variants = Array.isArray(value.variants)
      ? value.variants.map((variant) => typeof variant === "string" ? variant : variant && typeof variant === "object" && typeof (variant as { id?: unknown }).id === "string" ? (variant as { id: string }).id : undefined)
        .filter((variant): variant is string => typeof variant === "string")
      : undefined;
    result.push({
      providerId: value.providerID,
      modelId: value.id,
      fullId: `${value.providerID}/${value.id}`,
      isFree: Array.isArray(value.cost) ? value.cost.length > 0 && (value.cost[0] as any)?.input === 0 && (value.cost[0] as any)?.output === 0 : value.cost?.input === 0 && value.cost?.output === 0,
      ...(variants ? { variants } : {}),
      capabilities: {
        toolCall: typeof value.capabilities?.tools === "boolean" ? value.capabilities.tools : undefined,
        context: typeof value.limit?.context === "number"
          ? value.limit.context
          : typeof value.capabilities?.context === "number" ? value.capabilities.context : undefined,
        output: typeof value.limit?.output === "number"
          ? value.limit.output
          : typeof value.capabilities?.output === "number" ? value.capabilities.output : undefined,
      },
    });
  }
  return result;
}

export const ModelRouterPlugin = Plugin.define({
  id: "local.model-router",
  async setup(ctx) {
    const contexts = new Map<string, SessionContext>();
    const classifications = new Map<string, { prompt: string; value: Classification }>();
    const decisions = new Map<string, { providerId: string; modelId: string; effort: string; variants?: string[] }>();
    const subagentSessions = new Set<string>();
    const jevConfig = jevConfigFrom(ctx.options);
    const jev: JevClassifier | undefined = jevConfig ? createJevClassifier(jevConfig) : undefined;
    const diagnostics = ctx.options.diagnostics === true || process.env.MODEL_ROUTER_DEBUG === "1";
    const log = (event: string, metadata: Record<string, unknown> = {}) => {
      if (!diagnostics) return;
      console.error(`[model-router] ${event}`, metadata);
      void appendFile("/tmp/model-router-debug.log", JSON.stringify({ event, ...metadata }) + "\n");
    };
    log("setup", { jevConfigured: Boolean(jev) });
    void synchronizeCatalog().then((updated) => log("catalog", { updated })).catch(() => undefined);

    const announce = async (sessionID: string, text: string) => {
      await ctx.session.synthetic({
        sessionID,
        text,
        description: text,
        delivery: "queue",
        resume: false,
      }).catch((error) => {
        log("announce-failed", { error: error instanceof Error ? error.name : "unknown" });
      });
    };

    await ctx.tool.transform((tools) => {
      tools.add({
        name: "spawn_routed_agent",
        description: "Run a focused sub-agent task using the local heuristic router.",
        input: {
          type: "object",
          properties: {
            prompt: { type: "string", description: "The focused task for the sub-agent." },
            role: { type: "string", enum: ["lookup", "search", "implementation", "refactor", "review", "tests", "docs", "architecture"] },
            complexity: { type: "string", enum: ["low", "medium", "high"] },
            estimatedContextTokens: { type: "number" },
          },
          required: ["prompt"],
        },
        execute: async (input: any, toolContext: any) => {
          const availableModels = modelsFromRegistry((await ctx.model.list()).data);
          const decision = await routeSubtask({
            prompt: input.prompt,
            availableModels,
            role: input.role,
            complexity: input.complexity,
            estimatedContextTokens: input.estimatedContextTokens,
          });
          let lastError: unknown;
          for (const model of [decision.model, ...decision.fallbackChain]) {
            let child: any;
            try {
              child = await ctx.session.create({
                parentID: toolContext.sessionID,
                location: { directory: ctx.location.directory },
                model: { providerID: model.providerId, id: model.modelId, variant: decision.effort },
              });
              subagentSessions.add(child.id);
              await ctx.session.prompt({ sessionID: child.id, text: input.prompt, delivery: "queue" });
              await ctx.session.wait({ sessionID: child.id });
              const messages = await ctx.session.context({ sessionID: child.id });
              const assistant = [...messages].reverse().find((message: any) => message.type === "assistant") as any;
              const text = assistant?.content?.filter((part: any) => part.type === "text").map((part: any) => part.text).join("\n") ?? "";
              if (!text) throw new Error("Sub-agent returned no text");
              subagentSessions.delete(child.id);
              return { content: text, output: text, metadata: { model: model.fullId, effort: decision.effort } };
            } catch (error) {
              lastError = error;
              if (child?.id) subagentSessions.delete(child.id);
              await markCooldown(model.fullId).catch(() => undefined);
            }
          }
          throw lastError ?? new Error("All routed sub-agent models failed");
        },
      });
    });

    await ctx.command.transform((commands) => {
      commands.add({
        name: "model-router-toggle",
        description: "Toggle model-router routing for this project",
        execute: async ({ sessionID }) => {
          const enabled = !(await getAutoRoutingEnabled(ctx.location.directory));
          await setAutoRoutingEnabled(ctx.location.directory, enabled);
          if (!enabled) {
            decisions.delete(sessionID);
            classifications.delete(sessionID);
          }
          const state = enabled ? "ON" : "OFF";
          await announce(sessionID, `Model router: ${state}\n${enabled ? "Requests will be routed automatically." : "Requests will use the model selected in OpenCode."}`);
          log("toggle", { enabled, directory: ctx.location.directory });
        },
      });
      commands.add({
        name: "model-router-status",
        description: "Show model-router status for this project",
        execute: async ({ sessionID }) => {
          const enabled = await getAutoRoutingEnabled(ctx.location.directory);
          const jevState = jev ? "configured" : "not configured (heuristic fallback)";
          await announce(sessionID, `Model router status\nRouting: ${enabled ? "ON" : "OFF"}\nJev: ${jevState}`);
          log("status", { enabled, jevConfigured: Boolean(jev), cachedSessions: decisions.size });
        },
      });
    });

    await ctx.session.hook("prompt", (event) => {
      const prompt = textFromPromptInput(event.prompt);
      const existing = contexts.get(event.sessionID);
      classifications.delete(event.sessionID);
      contexts.set(event.sessionID, {
        messages: existing?.messages ?? [{ role: "user", content: [{ type: "text", text: prompt }] }],
        requireTools: existing?.requireTools,
      });
      log("prompt", { sessionID: event.sessionID, promptLength: prompt.length });
    });

    await ctx.session.hook("context", (event) => {
      contexts.set(event.sessionID, {
        messages: event.messages,
        requireTools: Object.keys(event.tools).length > 0,
      });
      log("context", { sessionID: event.sessionID, messages: event.messages.length, tools: Object.keys(event.tools).length });
    });

    await ctx.session.hook("retry", async (event) => {
      const error = event.error as unknown as { status?: unknown; message?: unknown };
      const status = error?.status;
      const message = typeof error?.message === "string" ? error.message : "";
      if (status === 429 || /429|rate.?limit|quota/i.test(message)) {
        const model = `${event.model.providerID}/${event.model.id}`;
        await markCooldown(model).catch(() => undefined);
        log("cooldown", { sessionID: event.sessionID, model, reason: "retry-error" });
      }
    });

    await ctx.session.hook("http.response", async (event) => {
      if (event.kind !== "primary") return;
      const model = `${event.model.providerID}/${event.model.id}`;
      if (event.response.status === 429) {
        await markCooldown(model).catch(() => undefined);
        log("cooldown", { sessionID: event.sessionID, model, status: 429 });
        return;
      }
      try {
        const body = await event.response.clone().json() as { usage?: { input_tokens?: unknown; output_tokens?: unknown } };
        const inputTokens = body.usage?.input_tokens;
        const outputTokens = body.usage?.output_tokens;
        if (typeof inputTokens === "number" && typeof outputTokens === "number") {
          await recordUsage({ model, inputTokens, outputTokens });
          log("usage", { sessionID: event.sessionID, model, inputTokens, outputTokens });
        }
      } catch {
        // Providers use different response formats; accounting is best effort.
      }
    });

    await ctx.session.hook("model.request", async (event) => {
      if (!(await getAutoRoutingEnabled(ctx.location.directory))) {
        log("model-request", { sessionID: event.sessionID, kind: event.kind, routing: "disabled", model: `${event.model.providerID}/${event.model.id}` });
        return;
      }
      const decision = event.kind === "primary" ? decisions.get(event.sessionID) : undefined;
      if (decision) {
        const model = event.model as { providerID: string; id: string; variant?: string };
        model.providerID = decision.providerId;
        model.id = decision.modelId;
        model.variant = decision.variants === undefined || decision.variants.includes(decision.effort)
          ? decision.effort
          : undefined;
        log("model-applied", { sessionID: event.sessionID, model: `${model.providerID}/${model.id}`, effort: model.variant });
      }
      log("model-request", { sessionID: event.sessionID, kind: event.kind, model: `${event.model.providerID}/${event.model.id}` });
    });

    await ctx.session.hook("experimental.model.resolve", async (event) => {
      const enabled = await getAutoRoutingEnabled(ctx.location.directory);
      if (event.kind !== "primary" || subagentSessions.has(event.sessionID)) {
        log("resolve-skipped", { sessionID: event.sessionID, kind: event.kind, subagent: subagentSessions.has(event.sessionID) });
        return;
      }
      if (!enabled) {
        log("resolve-skipped", { sessionID: event.sessionID, reason: "disabled", directory: ctx.location.directory });
        return;
      }
      const context = contexts.get(event.sessionID);
      const prompt = context ? promptFromContext(context.messages) : "";
      if (!prompt) {
        log("resolve-skipped", { sessionID: event.sessionID, reason: "no-prompt", contextFound: Boolean(context) });
        return;
      }

      try {
        const availableModels = modelsFromRegistry((await ctx.model.list()).data);
        log("models", { sessionID: event.sessionID, count: availableModels.length, first: availableModels[0]?.fullId });
        if (!availableModels.length) return;
        const cached = classifications.get(event.sessionID);
        const classification = cached?.prompt === prompt
          ? cached.value
          : await classifyWithJev({
            prompt,
            contextTokens: context?.estimatedContextTokens,
            availableModels,
          }, jev, (error) => {
            log("jev-fallback", { error: error instanceof Error ? error.name : "unknown" });
          });
        classifications.set(event.sessionID, { prompt, value: classification });
        const request: RouteRequest = {
          prompt,
          availableModels,
          classification,
          requireTools: context?.requireTools,
          estimatedContextTokens: context?.estimatedContextTokens,
        };
        const decision = await routeMainPrompt(request);
        decisions.set(event.sessionID, {
          providerId: decision.model.providerId,
          modelId: decision.model.modelId,
          effort: decision.effort,
          variants: decision.model.variants,
        });
        log("classified", { sessionID: event.sessionID, source: classification.source, complexity: classification.complexity });
        const resolvedModel = event.model as { providerID: string; id: string; variant?: string };
        resolvedModel.providerID = decision.model.providerId;
        resolvedModel.id = decision.model.modelId;
        const appliedEffort = decision.model.variants === undefined || decision.model.variants.includes(decision.effort)
          ? decision.effort
          : undefined;
        resolvedModel.variant = appliedEffort;
        const fallback = decision.fallbackChain.length > 0;
        const diagnostic = {
          sessionID: event.sessionID,
          source: classification.source,
          complexity: classification.complexity,
          role: classification.role,
          orchestration: classification.orchestration,
          model: decision.model.fullId,
          effort: decision.effort,
          appliedEffort,
          tier: decision.tier,
          fallback,
          resolved: `${resolvedModel.providerID}/${resolvedModel.id}`,
        };
        log("routed", diagnostic);
        if (diagnostics) await announce(event.sessionID, formatRouteDiagnostic(diagnostic));
      } catch (error) {
        log("skipped", { reason: "routing-error", error: error instanceof Error ? error.name : "unknown" });
      }
    });
  },
});

export default ModelRouterPlugin;
export { modelsFromRegistry, promptFromContext };
