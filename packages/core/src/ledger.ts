import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import type { UsageEvent } from "./types.ts";

interface State { usage: UsageEvent[]; cooldowns: Record<string, number> }
const FIVE_HOURS = 5 * 60 * 60 * 1000;
const SEVEN_DAYS = 7 * 24 * 60 * 60 * 1000;

export class UsageLedger {
  private state: State = { usage: [], cooldowns: {} };
  constructor(private readonly file = `${process.env.HOME ?? "."}/.local/share/model-router/ledger.json`) {}

  async load(): Promise<void> {
    try { if (await Bun.file(this.file).exists()) this.state = await Bun.file(this.file).json(); } catch { /* reset */ }
  }
  private async save(): Promise<void> {
    await mkdir(dirname(this.file), { recursive: true });
    await Bun.write(this.file, JSON.stringify(this.state, null, 2));
  }
  async record(event: UsageEvent): Promise<void> {
    this.state.usage.push({ ...event, timestamp: event.timestamp ?? Date.now() });
    await this.save();
  }
  async cooldown(model: string, durationMs = 60_000): Promise<void> {
    this.state.cooldowns[model] = Date.now() + durationMs;
    await this.save();
  }
  isCooling(model: string): boolean { return (this.state.cooldowns[model] ?? 0) > Date.now(); }
  remainingQuotaRatio(model: string, windowMs = FIVE_HOURS, quotaTokens = 1_000_000): number {
    if (!Number.isFinite(quotaTokens) || quotaTokens <= 0) return 0;
    const cutoff = Date.now() - Math.min(windowMs, SEVEN_DAYS);
    const used = this.state.usage.filter((e) => e.model === model && (e.timestamp ?? 0) >= cutoff)
      .reduce((sum, e) => sum + e.inputTokens + e.outputTokens, 0);
    return Math.max(0, Math.min(1, 1 - used / quotaTokens));
  }
}
