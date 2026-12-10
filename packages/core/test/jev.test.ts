import { describe, expect, it } from "bun:test";
import { classifyWithJev, createJevClassifier } from "../src/jev.ts";

const input = { prompt: "Design a migration plan", contextTokens: 20 };

function response(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

describe("Jev classifier", () => {
  it("uses the official TypeSafe System One API contract", async () => {
    let request: RequestInit | undefined;
    const classifier = createJevClassifier({ apiKey: "secret" }, async (url, init) => {
      expect(String(url)).toBe("https://api.typesafe.ai/v1/systemone");
      request = init;
      return response({ answers: {
        complexity: { choice: "high" },
        role: { choice: "architecture" },
        orchestration: { noul: 0.91 },
      } });
    });

    await expect(classifier(input)).resolves.toEqual({
      complexity: "high", role: "architecture", orchestration: true, score: 0.9, source: "jev",
    });
    expect(request?.headers).toMatchObject({ authorization: "Bearer secret" });
    expect(JSON.parse(String(request?.body))).toMatchObject({ model: "jev-latest" });
  });

  it("does not call the network when unconfigured", async () => {
    const fallback = await classifyWithJev(input, undefined);
    expect(fallback.source).toBe("heuristic");
  });

  it("falls back on timeout, rate limits, and malformed responses", async () => {
    const timeout = await classifyWithJev(input, createJevClassifier({ apiKey: "secret", timeoutMs: 5 }, async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      return response({});
    }));
    expect(timeout.source).toBe("heuristic");

    const rateLimited = await classifyWithJev(input, createJevClassifier({ apiKey: "secret" }, async () => response({}, 429)));
    expect(rateLimited.source).toBe("heuristic");

    const malformed = await classifyWithJev(input, createJevClassifier({ apiKey: "secret" }, async () => response({ answers: {} })));
    expect(malformed.source).toBe("heuristic");
  });
});
