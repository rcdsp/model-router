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
    const context = {
      options: {},
      location: { directory: "/tmp/project" },
      session: {
        hook: async (name: string, callback: (input: any) => Promise<void> | void) => {
          hooks.set(name, callback);
          return { dispose: async () => undefined };
        },
      },
      command: {
        transform: async (callback: (editor: { add: (definition: any) => void }) => void) => {
          callback({ add: () => undefined });
          return { dispose: async () => undefined };
        },
      },
      model: {
        list: async () => ({ data: [{ providerID: "test", id: "fast", cost: { input: 0, output: 0 } }] }),
      },
    };

    await plugin.setup(context as never);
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
