export * from "./types.ts";
export * from "./catalog.ts";
export * from "./classifier.ts";
export * from "./jev.ts";
export * from "./ledger.ts";
export { route } from "./scorer.ts";

import { UsageLedger } from "./ledger.ts";
import { route } from "./scorer.ts";
import type { RouteRequest, UsageEvent } from "./types.ts";

export const routeMainPrompt = route;
export const routeSubtask = route;
export async function recordUsage(event: UsageEvent, ledger = new UsageLedger()): Promise<void> {
  await ledger.load(); await ledger.record(event);
}
export async function markCooldown(model: string, durationMs?: number, ledger = new UsageLedger()): Promise<void> {
  await ledger.load(); await ledger.cooldown(model, durationMs);
}
export type { RouteRequest };
