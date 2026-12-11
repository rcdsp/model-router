import { describe, expect, it } from "bun:test";
import plugin, { jevConfigFrom } from "../src/index.ts";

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

    await plugin.setup(context as never);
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
  });
});
