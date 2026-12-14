import { describe, expect, it } from "bun:test";
import { UsageLedger } from "../src/ledger.ts";

function tempLedgerPath(): string {
  return `/tmp/model-router-ledger-${crypto.randomUUID()}/ledger.json`;
}

describe("UsageLedger", () => {
  it("creates parent directories and persists usage across instances", async () => {
    const path = tempLedgerPath();
    const ledger = new UsageLedger(path);
    await ledger.load();
    await ledger.record({ model: "provider/model", inputTokens: 100, outputTokens: 25 });

    const reloaded = new UsageLedger(path);
    await reloaded.load();
    expect(reloaded.remainingQuotaRatio("provider/model", 60_000, 1_000)).toBe(0.875);
  });

  it("persists cooldowns and expires them", async () => {
    const path = tempLedgerPath();
    const ledger = new UsageLedger(path);
    await ledger.load();
    await ledger.cooldown("provider/model", 60_000);

    const reloaded = new UsageLedger(path);
    await reloaded.load();
    expect(reloaded.isCooling("provider/model")).toBe(true);
    expect(reloaded.isCooling("other/model")).toBe(false);
  });
});
