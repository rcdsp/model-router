import { describe, expect, it } from "bun:test";
import { loadCatalog, synchronizeCatalog } from "../src/catalog.ts";

function tempPath(): string {
  return `/tmp/model-router-catalog-${crypto.randomUUID()}.json`;
}

const models = [{ providerId: "openai", modelId: "fast", fullId: "openai/fast", isFree: false }];

describe("catalog synchronization", () => {
  it("fetches models.dev data, caches atomically, and applies capabilities", async () => {
    const cacheFile = tempPath();
    let calls = 0;
    const updated = await synchronizeCatalog({
      cacheFile,
      now: 1_000,
      fetchImpl: async () => {
        calls++;
        return Response.json({ openai: { models: { fast: { context: 500_000, output: 32_000, reasoning: true, tool_call: true } } } });
      },
    });
    expect(updated).toBe(true);
    expect(calls).toBe(1);
    const catalog = await loadCatalog(models, cacheFile);
    expect(catalog[0].capabilities.context).toBe(500_000);
    expect(catalog[0].capabilities.reasoning).toBe(true);
  });

  it("uses a fresh cache without another network request", async () => {
    const cacheFile = tempPath();
    let calls = 0;
    const fetchImpl = async () => {
      calls++;
      return Response.json({ openai: { models: { fast: { context: 256_000 } } } });
    };
    await synchronizeCatalog({ cacheFile, now: 1_000, fetchImpl });
    expect(await synchronizeCatalog({ cacheFile, now: 2_000, fetchImpl })).toBe(false);
    expect(calls).toBe(1);
  });

  it("ignores invalid refresh data and keeps the last-known-good cache", async () => {
    const cacheFile = tempPath();
    await synchronizeCatalog({
      cacheFile,
      now: 1_000,
      fetchImpl: async () => Response.json({ openai: { models: { fast: { context: 300_000 } } } }),
    });
    expect(await synchronizeCatalog({ cacheFile, now: 1_000 + 7 * 60 * 60 * 1000, fetchImpl: async () => Response.json({ invalid: true }) })).toBe(false);
    expect((await loadCatalog(models, cacheFile))[0].capabilities.context).toBe(300_000);
  });

  it("keeps the last-known-good cache when refresh fails", async () => {
    const cacheFile = tempPath();
    await synchronizeCatalog({
      cacheFile,
      now: 1_000,
      fetchImpl: async () => Response.json({ openai: { models: { fast: { context: 300_000 } } } }),
    });
    expect(await synchronizeCatalog({ cacheFile, now: 1_000 + 7 * 60 * 60 * 1000, fetchImpl: async () => new Response("offline", { status: 503 }) })).toBe(false);
    expect((await loadCatalog(models, cacheFile))[0].capabilities.context).toBe(300_000);
  });
});
