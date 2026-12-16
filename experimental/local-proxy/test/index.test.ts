import { describe, expect, it } from "bun:test";
import { createProxyHandler, createProxyServer, isLoopbackHost } from "../src/index.ts";

const models = [
  { providerId: "upstream", modelId: "fast", fullId: "upstream/fast", isFree: true },
];

describe("local proxy", () => {
  it("routes an OpenAI-compatible request and preserves the response", async () => {
    let sent: any;
    const handler = createProxyHandler({
      providers: { upstream: { baseUrl: "https://provider.test/v1", apiKey: "secret" } },
      availableModels: models,
    }, async (url, init) => {
      sent = { url: String(url), headers: init?.headers, body: JSON.parse(String(init?.body)) };
      return Response.json({ id: "chatcmpl_test", choices: [{ message: { content: "OK" } }] });
    });

    const response = await handler(new Request("http://localhost/v1/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: "upstream/fast", messages: [{ role: "user", content: "Reply OK" }] }),
    }));

    expect(response.status).toBe(200);
    expect(sent.url).toBe("https://provider.test/v1/chat/completions");
    expect(sent.body.model).toBe("fast");
    expect(new Headers(sent.headers).get("authorization")).toBe("Bearer secret");
  });

  it("provides health, status, and model endpoints", async () => {
    const handler = createProxyHandler({ providers: {}, availableModels: models });
    expect((await handler(new Request("http://localhost/healthz"))).status).toBe(200);
    expect((await handler(new Request("http://localhost/router/status"))).status).toBe(200);
    const modelsResponse = await handler(new Request("http://localhost/v1/models"));
    expect((await modelsResponse.json() as any).data[0].id).toBe("upstream/fast");
  });

  it("fails open to the requested model when routing is disabled", async () => {
    let body: any;
    const handler = createProxyHandler({
      enabled: false,
      providers: { upstream: { baseUrl: "https://provider.test" } },
      availableModels: models,
    }, async (_url, init) => {
      body = JSON.parse(String(init?.body));
      return Response.json({ ok: true });
    });
    await handler(new Request("http://localhost/v1/chat/completions", {
      method: "POST",
      body: JSON.stringify({ model: "upstream/fast", messages: [] }),
    }));
    expect(body.model).toBe("upstream/fast");
  });

  it("returns an OpenAI-compatible error for malformed JSON", async () => {
    const handler = createProxyHandler({ providers: {}, availableModels: models });
    const response = await handler(new Request("http://localhost/v1/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{",
    }));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { message: "Invalid JSON request body", type: "invalid_request_error" },
    });
  });

  it("requires a model for chat completions", async () => {
    const handler = createProxyHandler({ providers: {}, availableModels: models });
    const response = await handler(new Request("http://localhost/v1/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ messages: [] }),
    }));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { message: "A model is required", type: "invalid_request_error" },
    });
  });

  it("records usage from a non-streaming upstream response", async () => {
    const usage: any[] = [];
    const handler = createProxyHandler({
      providers: { upstream: { baseUrl: "https://provider.test" } },
      availableModels: models,
      ledger: {
        record: async (event) => { usage.push(event); },
        cooldown: async () => undefined,
      },
    }, async () => Response.json({
      id: "chatcmpl_usage",
      usage: { prompt_tokens: 12, completion_tokens: 7 },
    }));

    const response = await handler(new Request("http://localhost/v1/chat/completions", {
      method: "POST",
      body: JSON.stringify({ model: "upstream/fast", messages: [{ role: "user", content: "Hi" }] }),
    }));

    expect(response.status).toBe(200);
    expect(usage).toEqual([{
      model: "upstream/fast",
      provider: "upstream",
      inputTokens: 12,
      outputTokens: 7,
    }]);
  });

  it("marks the selected model cooled down on an upstream 429", async () => {
    const cooldowns: any[] = [];
    const handler = createProxyHandler({
      providers: { upstream: { baseUrl: "https://provider.test" } },
      availableModels: models,
      ledger: {
        record: async () => undefined,
        cooldown: async (model, durationMs) => { cooldowns.push({ model, durationMs }); },
      },
    }, async () => new Response("rate limited", { status: 429 }));

    const response = await handler(new Request("http://localhost/v1/chat/completions", {
      method: "POST",
      body: JSON.stringify({ model: "upstream/fast", messages: [] }),
    }));

    expect(response.status).toBe(429);
    expect(cooldowns).toEqual([{ model: "upstream/fast", durationMs: undefined }]);
  });

  it("passes streaming response bytes through unchanged", async () => {
    const stream = [
      "data: {\"choices\":[{\"delta\":{\"content\":\"Hello\"}}]}\n\n",
      "data: [DONE]\n\n",
    ].join("");
    const handler = createProxyHandler({
      providers: { upstream: { baseUrl: "https://provider.test" } },
      availableModels: models,
    }, async () => new Response(stream, {
      status: 200,
      headers: { "content-type": "text/event-stream" },
    }));

    const response = await handler(new Request("http://localhost/v1/chat/completions", {
      method: "POST",
      body: JSON.stringify({ model: "upstream/fast", stream: true, messages: [] }),
    }));

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    expect(await response.text()).toBe(stream);
  });

  it("records usage from a final streaming usage event", async () => {
    const usage: any[] = [];
    const stream = [
      "data: {\"choices\":[{\"delta\":{\"content\":\"Hi\"}}]}\n\n",
      "data: {\"choices\":[],\"usage\":{\"prompt_tokens\":4,\"completion_tokens\":3}}\n\n",
      "data: [DONE]\n\n",
    ].join("");
    const handler = createProxyHandler({
      providers: { upstream: { baseUrl: "https://provider.test" } },
      availableModels: models,
      ledger: {
        record: async (event) => { usage.push(event); },
        cooldown: async () => undefined,
      },
    }, async () => new Response(stream, {
      headers: { "content-type": "text/event-stream" },
    }));

    await handler(new Request("http://localhost/v1/chat/completions", {
      method: "POST",
      body: JSON.stringify({ model: "upstream/fast", stream: true, messages: [] }),
    }));

    expect(usage).toEqual([{
      model: "upstream/fast",
      provider: "upstream",
      inputTokens: 4,
      outputTokens: 3,
    }]);
  });

  it("preserves a provider API path when forwarding", async () => {
    let sentUrl = "";
    const handler = createProxyHandler({
      providers: { upstream: { baseUrl: "https://provider.test/api/v1" } },
      availableModels: models,
    }, async (url) => {
      sentUrl = String(url);
      return Response.json({ ok: true });
    });

    await handler(new Request("http://localhost/v1/chat/completions", {
      method: "POST",
      body: JSON.stringify({ model: "upstream/fast", messages: [] }),
    }));

    expect(sentUrl).toBe("https://provider.test/api/v1/chat/completions");
  });

  it("returns a safe upstream error when forwarding fails", async () => {
    const handler = createProxyHandler({
      providers: { upstream: { baseUrl: "https://provider.test/v1" } },
      availableModels: models,
    }, async () => {
      throw new Error("network details must not leak");
    });

    const response = await handler(new Request("http://localhost/v1/chat/completions", {
      method: "POST",
      body: JSON.stringify({ model: "upstream/fast", messages: [] }),
    }));

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({
      error: { message: "Upstream request failed", type: "upstream_error" },
    });
  });

  it("falls back to the requested model when the routed provider is unavailable", async () => {
    let sentBody: any;
    const requested = { providerId: "upstream", modelId: "fast", fullId: "upstream/fast", isFree: false };
    const routed = {
      providerId: "missing",
      modelId: "heavy",
      fullId: "missing/heavy",
      isFree: false,
      capabilities: { context: 1_000_000, output: 100_000, reasoning: true, toolCall: true },
    };
    const handler = createProxyHandler({
      providers: { upstream: { baseUrl: "https://provider.test/v1" } },
      availableModels: [requested, routed],
    }, async (_url, init) => {
      sentBody = JSON.parse(String(init?.body));
      return Response.json({ ok: true });
    });

    const response = await handler(new Request("http://localhost/v1/chat/completions", {
      method: "POST",
      body: JSON.stringify({ model: requested.fullId, messages: [{ role: "user", content: "Architect a migration" }] }),
    }));

    expect(response.status).toBe(200);
    expect(sentBody.model).toBe(requested.fullId);
  });

  it("retries the requested model after a routed transport failure", async () => {
    const calls: any[] = [];
    const requested = { providerId: "upstream", modelId: "fast", fullId: "upstream/fast", isFree: false };
    const routed = {
      providerId: "other",
      modelId: "heavy",
      fullId: "other/heavy",
      isFree: false,
      capabilities: { context: 1_000_000, output: 100_000, reasoning: true, toolCall: true },
    };
    const handler = createProxyHandler({
      providers: {
        upstream: { baseUrl: "https://provider.test/v1" },
        other: { baseUrl: "https://other.test/v1" },
      },
      availableModels: [requested, routed],
    }, async (url, init) => {
      calls.push({ url: String(url), body: JSON.parse(String(init?.body)) });
      if (calls.length === 1) throw new Error("routed transport failure");
      return Response.json({ ok: true });
    });

    const response = await handler(new Request("http://localhost/v1/chat/completions", {
      method: "POST",
      body: JSON.stringify({ model: requested.fullId, messages: [{ role: "user", content: "Architect a migration" }] }),
    }));

    expect(response.status).toBe(200);
    expect(calls.map((call) => call.body.model)).toEqual(["heavy", requested.fullId]);
    expect(calls[1].url).toBe("https://provider.test/v1/chat/completions");
  });

  it("requires the configured bearer token on protected endpoints", async () => {
    const handler = createProxyHandler({ providers: {}, availableModels: models, authToken: "proxy-secret" });
    const missing = await handler(new Request("http://localhost/router/status"));
    const invalid = await handler(new Request("http://localhost/router/status", {
      headers: { authorization: "Bearer wrong" },
    }));
    const valid = await handler(new Request("http://localhost/router/status", {
      headers: { authorization: "Bearer proxy-secret" },
    }));

    expect(missing.status).toBe(401);
    expect(invalid.status).toBe(401);
    expect(valid.status).toBe(200);
    expect(await missing.text()).not.toContain("proxy-secret");
  });

  it("leaves health checks available without bearer authentication", async () => {
    const handler = createProxyHandler({ providers: {}, availableModels: models, authToken: "proxy-secret" });
    expect((await handler(new Request("http://localhost/healthz"))).status).toBe(200);
  });

  it("recognizes loopback hostnames", () => {
    expect(isLoopbackHost("127.0.0.1")).toBe(true);
    expect(isLoopbackHost("::1")).toBe(true);
    expect(isLoopbackHost("localhost")).toBe(true);
    expect(isLoopbackHost("0.0.0.0")).toBe(false);
  });

  it("requires auth for non-loopback servers and supports idempotent shutdown", async () => {
    expect(() => createProxyServer({ providers: {}, availableModels: models }, { hostname: "0.0.0.0", port: 0 })).toThrow("bearer token");
    const server = createProxyServer({ providers: {}, availableModels: models }, { port: 0 });
    expect(server.url.port).not.toBe("0");
    const firstStop = server.stop();
    const secondStop = server.stop();
    expect(secondStop).toBe(firstStop);
    await server.closed;
  });
});
