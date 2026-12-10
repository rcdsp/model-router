import { describe, expect, it } from "bun:test";
import { classifyWithJev, createJevClassifier, type JevSystemOneClient } from "../src/jev.ts";

const input = { prompt: "Design a migration plan", contextTokens: 20 };

function clientWith(response: unknown, capture?: (request: unknown) => void): JevSystemOneClient {
  return {
    systemOne: async (request) => {
      capture?.(request);
      return response;
    },
  };
}

describe("Jev classifier", () => {
  it("uses one TypeSafe System One request with structured questions", async () => {
    let request: any;
    const classifier = createJevClassifier({ apiKey: "secret" }, clientWith({
      answers: {
        complexity: { choice: "high" },
        role: { choice: "architecture" },
        orchestration: { noul: 0.91 },
      },
    }, (value) => { request = value; }));

    await expect(classifier(input)).resolves.toEqual({
      complexity: "high", role: "architecture", orchestration: true, score: 0.9, source: "jev",
    });
    expect(request.model).toBe("jev-latest");
    expect(Object.keys(request.questions)).toEqual(["complexity", "role", "orchestration"]);
  });

  it("does not call the network when unconfigured", async () => {
    const fallback = await classifyWithJev(input, undefined);
    expect(fallback.source).toBe("heuristic");
  });

  it("falls back on malformed responses and client errors", async () => {
    const malformed = await classifyWithJev(input, createJevClassifier({ apiKey: "secret" }, clientWith({ answers: {} })));
    expect(malformed.source).toBe("heuristic");

    const failed = await classifyWithJev(input, async () => {
      throw new Error("rate limited");
    });
    expect(failed.source).toBe("heuristic");
  });
});
