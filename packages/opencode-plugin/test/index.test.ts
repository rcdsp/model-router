import { describe, expect, it } from "bun:test";
import plugin, { formatRouteDiagnostic, jevConfigFrom, modelsFromRegistry } from "../src/index.ts";

describe("OpenCode v2 plugin", () => {
  it("reads Jev configuration without exposing secrets", () => {
    expect(jevConfigFrom({}, { TYPESAFE_API_KEY: "env-key" })).toEqual({
      apiKey: "env-key", timeoutMs: 800,
    });
    expect(jevConfigFrom({ typesafeApiKey: "option-key" }, {})).toEqual({
      apiKey: "option-key", timeoutMs: 800,
    });
    expect(jevConfigFrom({}, {})).toBeUndefined();
  });

  it("formats metadata-only route diagnostics with thinking effort", () => {
    const diagnostic = formatRouteDiagnostic({
      source: "jev",
      complexity: "high",
      role: "architecture",
      orchestration: true,
      model: "test/strong",
      effort: "high",
      tier: "heavy",
      fallback: false,
    });
    expect(diagnostic).toContain("Source: jev");
    expect(diagnostic).toContain("Model: test/strong");
    expect(diagnostic).toContain("Thinking effort: high");
    expect(diagnostic).not.toContain("prompt");
    expect(diagnostic).not.toContain("secret");
  });

  it("normalizes OpenCode model limits and tool capability metadata", () => {
    expect(modelsFromRegistry([{
      providerID: "provider",
      id: "model",
      cost: [{ input: 0, output: 0 }],
      capabilities: { tools: true },
      limit: { context: 256_000, output: 32_000 },
    }])).toEqual([{
      providerId: "provider",
      modelId: "model",
      fullId: "provider/model",
      isFree: true,
      capabilities: { toolCall: true, context: 256_000, output: 32_000 },
    }]);
  });

  it("preserves supported model variants for effort compatibility", () => {
    expect(modelsFromRegistry([{
      providerID: "provider",
      id: "model",
      variants: [{ id: "low" }, { id: "high" }],
    }])).toEqual([{
      providerId: "provider",
      modelId: "model",
      fullId: "provider/model",
      isFree: false,
      variants: ["low", "high"],
      capabilities: { toolCall: undefined, context: undefined, output: undefined },
    }]);
  });

  it("has the documented plugin identity and setup contract", () => {
    expect(plugin.id).toBe("local.model-router");
    expect(plugin.setup).toBeFunction();
  });

  it("routes a primary model resolve using session context", async () => {
    const hooks = new Map<string, (input: any) => Promise<void> | void>();
    const commands = new Map<string, any>();
    const tools = new Map<string, any>();
    const announcements: any[] = [];
    const childMessages = [{ type: "assistant", content: [{ type: "text", text: "child result" }] }];
    const context = {
      options: {},
      location: { directory: `/tmp/model-router-command-test-${Date.now()}` },
      session: {
        hook: async (name: string, callback: (input: any) => Promise<void> | void) => {
          hooks.set(name, callback);
          return { dispose: async () => undefined };
        },
        synthetic: async (input: any) => {
          announcements.push(input);
          return undefined;
        },
        create: async () => ({ id: "child" }),
        prompt: async () => undefined,
        wait: async () => undefined,
        context: async () => childMessages,
      },
      command: {
        transform: async (callback: (editor: { add: (definition: any) => void }) => void) => {
          callback({ add: (definition) => commands.set(definition.name, definition) });
          return { dispose: async () => undefined };
        },
      },
      tool: {
        transform: async (callback: (editor: { add: (definition: any) => void }) => void) => {
          callback({ add: (definition) => tools.set(definition.name, definition) });
          return { dispose: async () => undefined };
        },
      },
      model: {
        list: async () => ({ data: [{ providerID: "test", id: "fast", cost: { input: 0, output: 0 } }] }),
      },
    };

    const typesafeKey = process.env.TYPESAFE_API_KEY;
    const jevKey = process.env.JEV_API_KEY;
    delete process.env.TYPESAFE_API_KEY;
    delete process.env.JEV_API_KEY;
    try {
      await plugin.setup(context as never);
    } finally {
      if (typesafeKey === undefined) delete process.env.TYPESAFE_API_KEY;
      else process.env.TYPESAFE_API_KEY = typesafeKey;
      if (jevKey === undefined) delete process.env.JEV_API_KEY;
      else process.env.JEV_API_KEY = jevKey;
    }
    const toolResult = await tools.get("spawn_routed_agent")?.execute({ prompt: "Look up the answer" }, { sessionID: "session" });
    expect(toolResult.output).toBe("child result");
    expect(toolResult.metadata.model).toBe("test/fast");
    await commands.get("model-router-status")?.execute({ sessionID: "session" });
    await commands.get("model-router-toggle")?.execute({ sessionID: "session" });
    expect(commands.has("model-router-status")).toBe(true);
    expect(tools.has("spawn_routed_agent")).toBe(true);
    expect(announcements.map((item) => item.text)).toEqual([
      "Model router status\nRouting: ON\nJev: not configured (heuristic fallback)",
      "Model router: OFF\nRequests will use the model selected in OpenCode.",
    ]);
    expect(announcements[0].description).toBe(announcements[0].text);
    await commands.get("model-router-toggle")?.execute({ sessionID: "session" });
    await hooks.get("prompt")?.({
      sessionID: "session",
      messageID: "message",
      prompt: { text: "Explain this function" },
      delivery: "queue",
    });
    await hooks.get("context")?.({
      sessionID: "session",
      messages: [{ role: "user", content: [{ type: "text", text: "Explain this function" }] }],
      tools: {},
    });
    const resolved = { providerID: "old", id: "old", variant: "default" };
    await hooks.get("experimental.model.resolve")?.({
      sessionID: "session",
      agent: "build",
      kind: "primary",
      model: resolved,
    });

    expect(resolved).toEqual({ providerID: "test", id: "fast", variant: "low" });
    await commands.get("model-router-toggle")?.execute({ sessionID: "session" });
    const promptSelected = { providerID: "prompt-provider", id: "prompt-model", variant: "high" };
    await hooks.get("model.request")?.({
      sessionID: "session",
      agent: "build",
      kind: "primary",
      model: promptSelected,
    });
    expect(promptSelected).toEqual({
      providerID: "prompt-provider",
      id: "prompt-model",
      variant: "high",
    });

    const home = process.env.HOME;
    const testHome = `/tmp/model-router-hook-test-${Date.now()}`;
    process.env.HOME = testHome;
    try {
      await hooks.get("http.response")?.({
        sessionID: "session",
        agent: "build",
        kind: "primary",
        model: { providerID: "test", id: "fast" },
        request: new Request("https://provider.test"),
        response: new Response(JSON.stringify({ usage: { input_tokens: 12, output_tokens: 3 } }), {
          headers: { "content-type": "application/json" },
        }),
      });
      const ledger = await Bun.file(`${testHome}/.local/share/model-router/ledger.json`).json();
      expect(ledger.usage[0]).toMatchObject({ model: "test/fast", inputTokens: 12, outputTokens: 3 });
      await hooks.get("retry")?.({
        sessionID: "session",
        agent: "build",
        model: { providerID: "test", id: "fast" },
        error: { status: 429, message: "rate limited" },
        attempt: 1,
        decision: { retry: false },
      });
      const cooled = await Bun.file(`${testHome}/.local/share/model-router/ledger.json`).json();
      expect(cooled.cooldowns["test/fast"]).toBeGreaterThan(Date.now());
    } finally {
      if (home === undefined) delete process.env.HOME;
      else process.env.HOME = home;
    }
  });
});
