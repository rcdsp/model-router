import { describe, expect, it } from "bun:test";
import { createSpawnTool } from "../src/spawner.ts";

describe("spawn_routed_agent", () => {
  it("creates a child session and returns its text output", async () => {
    const calls: unknown[] = [];
    const spawn = createSpawnTool({
      provider: {
        list: async () => ({ data: { all: [{ id: "test", models: {
          fast: { id: "fast", cost: { input: 0, output: 0 }, tool_call: true, limit: { context: 1000, output: 100 } },
        } }] } }),
      },
      session: {
        create: async (options: unknown) => { calls.push(options); return { data: { id: "child" } }; },
        prompt: async (options: unknown) => { calls.push(options); return { data: { parts: [{ type: "text", text: "done" }] } }; },
      },
    } as never, "/tmp/project");

    const result = await spawn.execute({ prompt: "Find the answer", role: "lookup" }, {} as never);

    expect(result).toBe("done");
    expect(calls).toHaveLength(2);
  });
});
