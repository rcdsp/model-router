import { describe, expect, it } from "bun:test";
import { classifyWithJev, createJevClassifier } from "../src/jev.ts";

const input = { prompt: "Design a migration plan", contextTokens: 20 };

function response(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

describe("Jev classifier", () => {
  it("uses a valid Jev response", async () => {
    const classifier = createJevClassifier({ apiKey: "secret", apiUrl: "https://jev.test/classify" }, async (_url, init) => {
      expect(init?.headers).toMatchObject({ authorization: "Bearer secret" });
      return response({ complexity: "high", role: "architecture", orchestration: true, score: 0.91 });
    });

    await expect(classifier(input)).resolves.toEqual({
      complexity: "high", role: "architecture", orchestration: true, score: 0.91, source: "jev",
    });
  });

  it("does not call the network when unconfigured", async () => {
    const fallback = await classifyWithJev(input, undefined);
    expect(fallback.source).toBe("heuristic");
  });

  it("falls back on timeout, rate limits, and malformed responses", async () => {
    const fallback = await classifyWithJev(input, createJevClassifier({ apiKey: "secret", apiUrl: "https://jev.test", timeoutMs: 5 }, async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      return response({});
    }));
    expect(fallback.source).toBe("heuristic");

    const rateLimited = await classifyWithJev(input, createJevClassifier({ apiKey: "secret", apiUrl: "https://jev.test" }, async () => response({}, 429)));
    expect(rateLimited.source).toBe("heuristic");

    const malformed = await classifyWithJev(input, createJevClassifier({ apiKey: "secret", apiUrl: "https://jev.test" }, async () => response({ complexity: "unknown" })));
    expect(malformed.source).toBe("heuristic");
  });
});
