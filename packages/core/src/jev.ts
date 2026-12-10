import { choice, noul, TypeSafeClient } from "@typesafe-ai/sdk";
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

export interface JevSystemOneClient {
  systemOne(request: unknown, options?: { timeout?: number; retry?: { maxRetries?: number } }): Promise<any>;
}

export type JevClassifier = (input: JevInput) => Promise<Classification>;

const complexities: Complexity[] = ["low", "medium", "high"];
const roles: TaskRole[] = ["lookup", "search", "implementation", "refactor", "review", "tests", "docs", "architecture"];

function validChoice(value: unknown, values: readonly string[]): value is string {
  return typeof value === "string" && values.includes(value);
}

function createQuestions() {
  return {
    complexity: choice("How complex is this software-engineering request?", {
      low: "A small, focused, or informational task",
      medium: "A moderate implementation or investigation task",
      high: "A broad, architectural, risky, or multi-step task",
    }),
    role: choice("What is the primary role of this request?", {
      lookup: "Find or explain existing information",
      search: "Search or inspect code or data",
      implementation: "Implement a feature or behavior",
      refactor: "Refactor or migrate existing code",
      review: "Review or audit work",
      tests: "Create or improve tests",
      docs: "Write or improve documentation",
      architecture: "Design architecture or make a system-level decision",
    }),
    orchestration: noul("Should this request be decomposed into multiple coordinated subtasks?"),
  } as const;
}

export function createJevClassifier(config: JevConfig, client?: JevSystemOneClient): JevClassifier {
  const sdk = client ?? new TypeSafeClient({
    apiKey: config.apiKey,
    defaultModel: "jev-latest",
    timeout: config.timeoutMs ?? 800,
    retry: { maxRetries: 0 },
    logLevel: "off",
    compression: false,
  });
  const timeoutMs = config.timeoutMs ?? 800;

  return async (input) => {
    const response = await sdk.systemOne({
      model: "jev-latest",
      state: {
        prompt: input.prompt,
        contextTokens: input.contextTokens ?? 0,
      },
      questions: createQuestions(),
    }, { timeout: timeoutMs, retry: { maxRetries: 0 } });

    const answers = response?.answers;
    const complexity = answers?.complexity?.choice;
    const role = answers?.role?.choice;
    const orchestration = answers?.orchestration?.noul;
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
  };
}

export async function classifyWithJev(input: JevInput, jev?: JevClassifier): Promise<Classification> {
  if (!jev) return classifyPrompt(input.prompt, input.contextTokens, input.availableModels);
  try {
    return await jev(input);
  } catch {
    return classifyPrompt(input.prompt, input.contextTokens, input.availableModels);
  }
}
