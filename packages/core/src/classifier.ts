import type { AvailableModel, Classification, Complexity, TaskRole } from "./types.ts";

export type { Classification } from "./types.ts";
const high = /architect|architecture|refactor|debug|race condition|migration|design/i;
const low = /find|explain|rename|docs?|lookup|search/i;

export function classifyPrompt(prompt: string, _contextTokens = 0, _models: AvailableModel[] = []): Classification {
  const score = Math.min(1, (prompt.length / 4000) + (high.test(prompt) ? 0.55 : 0) + (prompt.split("\n").length > 20 ? 0.15 : 0));
  const complexity: Complexity = score >= 0.65 ? "high" : score <= 0.25 || low.test(prompt) ? "low" : "medium";
  const role: TaskRole = high.test(prompt) ? (/(architect|architecture|design)/i.test(prompt) ? "architecture" : "refactor") : low.test(prompt) ? "lookup" : "implementation";
  return { complexity, role, orchestration: complexity === "high" || prompt.length > 2500, score, source: "heuristic" };
}
