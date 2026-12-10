import type { AvailableModel, Classification, Complexity, TaskRole } from "./types.ts";
import { classifyPrompt } from "./classifier.ts";

export interface JevInput {
  prompt: string;
  contextTokens?: number;
  availableModels?: AvailableModel[];
}

export interface JevConfig {
  apiKey: string;
  apiUrl: string;
  timeoutMs?: number;
}

export type JevClassifier = (input: JevInput) => Promise<Classification>;
export type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

const complexities: Complexity[] = ["low", "medium", "high"];
const roles: TaskRole[] = ["lookup", "search", "implementation", "refactor", "review", "tests", "docs", "architecture"];

function isClassification(value: unknown): value is Omit<Classification, "source"> {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  return complexities.includes(item.complexity as Complexity)
    && roles.includes(item.role as TaskRole)
    && typeof item.orchestration === "boolean"
    && typeof item.score === "number"
    && item.score >= 0 && item.score <= 1;
}

export function createJevClassifier(config: JevConfig, fetchImpl: FetchLike = fetch): JevClassifier {
  const timeoutMs = config.timeoutMs ?? 800;
  return async (input) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const result = await fetchImpl(config.apiUrl, {
        method: "POST",
        signal: controller.signal,
        headers: {
          accept: "application/json",
          authorization: `Bearer ${config.apiKey}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(input),
      });
      if (!result.ok) throw new Error(`Jev request failed: ${result.status}`);
      const body: unknown = await result.json();
      if (!isClassification(body)) throw new Error("Invalid Jev classification response");
      return { ...body, source: "jev" };
    } finally {
      clearTimeout(timer);
    }
  };
}

export async function classifyWithJev(
  input: JevInput,
  jev?: JevClassifier,
): Promise<Classification> {
  if (!jev) return classifyPrompt(input.prompt, input.contextTokens, input.availableModels);
  try {
    return await jev(input);
  } catch {
    return classifyPrompt(input.prompt, input.contextTokens, input.availableModels);
  }
}
