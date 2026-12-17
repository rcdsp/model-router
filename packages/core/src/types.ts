export type ThinkingEffort = "none" | "low" | "medium" | "high";
export type TaskRole =
  | "lookup" | "search" | "implementation" | "refactor"
  | "review" | "tests" | "docs" | "architecture";
export type Complexity = "low" | "medium" | "high";
export type Tier = "light" | "balanced" | "heavy";

export interface Classification {
  complexity: Complexity;
  role: TaskRole;
  orchestration: boolean;
  score: number;
  source: "heuristic" | "jev";
}

export interface AvailableModel {
  providerId: string;
  modelId: string;
  fullId: string;
  isFree: boolean;
  variants?: string[];
  capabilities?: Partial<ModelCapabilities>;
}

export interface RouteRequest {
  prompt: string;
  classification?: Classification;
  availableModels: AvailableModel[];
  role?: TaskRole;
  complexity?: Complexity;
  estimatedContextTokens?: number;
  requireTools?: boolean;
  quota?: { windowMs?: number; tokens?: number };
}

export interface RouteDecision {
  model: AvailableModel;
  effort: ThinkingEffort;
  tier: Tier;
  reason: string;
  fallbackChain: AvailableModel[];
}

export interface ModelCapabilities {
  capabilityScore: number;
  reasoning: boolean;
  toolCall: boolean;
  context: number;
  output: number;
  release?: string;
  priceTier?: string;
}

export interface UsageEvent {
  model: string;
  provider?: string;
  inputTokens: number;
  outputTokens: number;
  timestamp?: number;
}
