import { describe, expect, it } from "bun:test";
import { ModelRouterPlugin } from "../src/index.ts";

describe("OpenCode plugin contract", () => {
  it("returns a chat.message hook", async () => {
    const hooks = await ModelRouterPlugin({
      client: {
        provider: {
          list: async () => ({
            data: {
              all: [{ id: "test", name: "Test", env: [], models: {
                fast: { id: "fast", name: "Fast", reasoning: false, tool_call: true, limit: { context: 1000, output: 100 } },
              } }],
              connected: ["test"],
              default: {},
            },
          }),
        },
      },
      directory: "/tmp/project",
    } as never);

    expect(hooks["chat.message"]).toBeFunction();
    expect(hooks.tool?.spawn_routed_agent).toBeDefined();
  });

  it("routes a chat message using discovered models", async () => {
    const hooks = await ModelRouterPlugin({
      client: {
        provider: {
          list: async () => ({
            data: {
              all: [{ id: "test", name: "Test", env: [], models: {
                fast: { id: "fast", name: "Fast", reasoning: false, tool_call: true, limit: { context: 1000, output: 100 } },
              } }],
              connected: ["test"],
              default: {},
            },
          }),
        },
      },
      directory: "/tmp/project",
    } as never);

    const hookInput: { sessionID: string; variant: string | undefined } = { sessionID: "session", variant: undefined };
    const output = {
      message: { model: { providerID: "old", modelID: "old" } },
      parts: [{ type: "text", text: "Explain this function" }],
    };
    await hooks["chat.message"]!(hookInput as never, output as never);

    expect(output.message.model).toEqual({ providerID: "test", modelID: "fast" });
    expect(hookInput.variant).toBe("low");
  });
});
