import type { AvailableModel, Classification, Complexity, TaskRole } from "./types.ts";
import { classifyPrompt } from "./classifier.ts";

export interface JevInput {
  prompt: string;
  contextTokens?: number;
  availableModels?: AvailableModel[];
}

export interface JevConfig {
  apiKey: string;
  timeoutMs?: number;
}

export type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
export type JevClassifier = (input: JevInput) => Promise<Classification>;

const complexities: Complexity[] = ["low", "medium", "high"];
const roles: TaskRole[] = ["lookup", "search", "implementation", "refactor", "review", "tests", "docs", "architecture"];

function validChoice(value: unknown, values: readonly string[]): value is string {
  return typeof value === "string" && values.includes(value);
}

function createQuestions() {
  return {
    complexity: {
      type: "choice",
      instructions: "How complex is this software-engineering request?",
      criteria: {
        low: "A small, focused, or informational task",
        medium: "A moderate implementation or investigation task",
        high: "A broad, architectural, risky, or multi-step task",
      },
    },
    role: {
      type: "choice",
      instructions: "What is the primary role of this request?",
      criteria: {
        lookup: "Find or explain existing information",
        search: "Search or inspect code or data",
        implementation: "Implement a feature or behavior",
        refactor: "Refactor or migrate existing code",
        review: "Review or audit work",
        tests: "Create or improve tests",
        docs: "Write or improve documentation",
        architecture: "Design architecture or make a system-level decision",
      },
    },
    orchestration: {
      type: "noul",
      instructions: "Should this request be decomposed into multiple coordinated subtasks?",
    },
  };
}

export function createJevClassifier(config: JevConfig, fetchImpl: FetchLike = fetch): JevClassifier {
  const timeoutMs = config.timeoutMs ?? 800;
  return async (input) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl("https://api.typesafe.ai/v1/systemone", {
        method: "POST",
        signal: controller.signal,
        headers: {
          accept: "application/json",
          authorization: `Bearer ${config.apiKey}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model: "jev-latest",
          state: {
            prompt: input.prompt,
            contextTokens: input.contextTokens ?? 0,
          },
          questions: createQuestions(),
        }),
      });
      if (!response.ok) throw new Error(`Jev request failed: ${response.status}`);
      const body = await response.json() as { answers?: Record<string, any> };
      const complexity = body.answers?.complexity?.choice;
      const role = body.answers?.role?.choice;
      const orchestration = body.answers?.orchestration?.noul;
      if (!validChoice(complexity, complexities) || !validChoice(role, roles)
        || typeof orchestration !== "number" || orchestration < 0 || orchestration > 1) {
        throw new Error("Invalid Jev classification response");
      }
      return {
        complexity: complexity as Complexity,
        role: role as TaskRole,
        orchestration: orchestration >= 0.5,
        score: complexity === "low" ? 0.2 : complexity === "medium" ? 0.5 : 0.9,
        source: "jev",
      };
    } finally {
      clearTimeout(timer);
    }
  };
}

export async function classifyWithJev(
  input: JevInput,
  jev?: JevClassifier,
  onError?: (error: unknown) => void,
): Promise<Classification> {
  if (!jev) return classifyPrompt(input.prompt, input.contextTokens, input.availableModels);
  try {
    return await jev(input);
  } catch (error) {
    onError?.(error);
    return classifyPrompt(input.prompt, input.contextTokens, input.availableModels);
  }
}
