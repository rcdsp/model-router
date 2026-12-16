# Implementation Plan: `@local/model-router` Monorepo

## Goal
Build a modular, local TypeScript monorepo (using Bun workspaces) that dynamically routes prompts and sub-agents across available models and thinking efforts based on live model capabilities (`models.dev`), prompt complexity (`Jev` + local heuristic fallback), and rolling usage quotas—starting with a native OpenCode plugin while keeping ~85% of the routing engine reusable for Pi, Claude Code, Antigravity, and a future local HTTP proxy for GUI apps (e.g., T3 Code).

## Architecture & Separation of Concerns

```text
model-router/
├── package.json                  # Bun workspace root
├── tsconfig.base.json            # Shared TypeScript config
└── packages/
    ├── core/                     # @local/model-router-core (100% harness-agnostic)
    │   ├── package.json
    │   └── src/
    │       ├── types.ts          # Shared interfaces (AvailableModel, RouteRequest, RouteDecision, UsageEvent)
    │       ├── catalog.ts        # Syncs models.dev (@opencode-ai/models) & computes capability scores
    │       ├── classifier.ts     # Front-door chain: OpenCode Jev -> JEV_API_KEY -> <1ms local heuristic
    │       ├── ledger.ts         # Persistent JSON/SQLite token burn, rolling windows, & 429 cooldowns
    │       ├── scorer.ts         # Filters & ranks models by capabilityScore * remainingQuotaRatio
    │       └── index.ts          # Public API: routeMainPrompt(), routeSubtask(), recordUsage(), markCooldown()
    └── opencode-plugin/          # @local/opencode-router (Thin OpenCode adapter)
        ├── package.json
        └── src/
            ├── spawner.ts        # Executes routed sub-agents via @opencode/sdk + free-model 429 handoff
            └── index.ts          # Hooks chat.message, message.updated, session.error & registers tools
```

## Phased Build Instructions

### Phase 1: Workspace & Core Contracts (`packages/core/src/types.ts`)
- Initialize a Bun workspace (`"workspaces": ["packages/*"]`).
- Define strict harness-agnostic types:
  - `AvailableModel`: `{ providerId: string; modelId: string; fullId: string; isFree: boolean }`.
  - `ThinkingEffort`: `"none" | "low" | "medium" | "high"`.
  - `TaskRole`: `"lookup" | "search" | "implementation" | "refactor" | "review" | "tests" | "docs" | "architecture"`.
  - `RouteRequest`: `{ prompt: string; availableModels: AvailableModel[]; role?: TaskRole; complexity?: "low" | "medium" | "high"; estimatedContextTokens?: number; requireTools?: boolean }`.
  - `RouteDecision`: `{ model: AvailableModel; effort: ThinkingEffort; tier: "light" | "balanced" | "heavy"; reason: string; fallbackChain: AvailableModel[] }`.

### Phase 2: Capability, Quota & Scoring Engine (`packages/core`)
1. **`catalog.ts` (Dynamic `models.dev` Sync & Tiering):**
   - Fetch `https://models.dev` on a 6-hour local disk cache (`~/.local/share/model-router/models-cache.json`), falling back to `@opencode-ai/models` offline snapshot if offline.
   - Intersect canonical `models.dev` specs (`reasoning`, `tool_call`, `context`, `output`, `release` date, canonical price tier) with the host harness's `availableModels`.
   - Compute a normalized `capabilityScore` (0–100) so newly rotated OpenCode Go models auto-classify into `light`, `balanced`, and `heavy` pools without hardcoded model IDs.
2. **`ledger.ts` (Rolling Usage & Cooldown Tracker):**
   - Persist usage events and active `429` cooldown expirations in `~/.local/share/model-router/ledger.json` (or `bun:sqlite`).
   - Track rolling 5-hour and 7-day token burn per model/provider to compute `remainingQuotaRatio` (0.0 to 1.0).
3. **`scorer.ts` (Selection & Load-Balancing):**
   - Exclude models currently in `429` cooldown, missing `tool_call` (when `requireTools` is true), or smaller than `estimatedContextTokens`.
   - Map target complexity (`low` -> `light` + `none`/`low` effort; `medium` -> `balanced` + `medium` effort; `high` -> `heavy` + `high` effort).
   - Rank eligible models via `capabilityScore * (0.4 + 0.6 * remainingQuotaRatio)` to naturally load-balance across available models and avoid exhausting one quota early.
   - Return the top match plus an ordered `fallbackChain` (ending with free models if available).

### Phase 3: Front-Door Classifier (`packages/core/src/classifier.ts`)
- Implement `classifyPrompt(prompt, contextTokens, availableModels)` for the initial user turn:
  1. **OpenCode Jev:** Check if Jev (`jev-1.13-free` or `jev-1.14`) is available via OpenCode's endpoints and evaluate complexity (`0.0–1.0`), primary role, and whether multi-step orchestration is needed.
  2. **Standalone Jev:** If unavailable or out of OpenCode Console balance, check `process.env.JEV_API_KEY` and call TypeSafe AI directly.
  3. **Local Heuristic (`< 1 ms`):** If Jev is unconfigured, rate-limited, or exceeds an `800 ms` timeout, score locally using prompt length, attached file count, and intent keywords (`architect`, `refactor`, `debug`, `race condition` -> `high`; `find`, `explain`, `rename`, `docs` -> `low`).

### Phase 4: OpenCode Plugin Adapter (`packages/opencode-plugin`)
1. **`index.ts` (Hooks & Orchestrator Hint):**
   - On `chat.message` (when starting a new session/turn): Gather active OpenCode models, call `core.routeMainPrompt()`, and rewrite `output.message.model` and `variant` (thinking effort) before inference begins.
   - When `tier === "heavy"` or orchestration is recommended, append a concise system instruction directing the main agent to delegate subtasks via `spawn_routed_agent` with self-tagged `role`, `complexity`, and `estimatedContextTokens` (0ms extra classifier overhead).
   - On `message.updated` and `session.error`: Record exact input/output tokens via `core.recordUsage()` and trigger `core.markCooldown()` immediately on `429` / quota errors.
2. **`spawner.ts` (`spawn_routed_agent` Tool + 429 Handoff):**
   - Register the `spawn_routed_agent` custom tool backed by `@opencode/sdk` (`client.session.create` + `client.session.prompt`).
   - Run child execution inside a failover loop: if a sub-agent hits a `429` error or stalls, mark that model cooled down, use a free/fast model from `fallbackChain` to generate a compact progress & diff handoff brief, and resume on the next available model.

### Phase 5: Integration & Verification
- Install dependencies with `bun install` at the workspace root.
- Link `packages/opencode-plugin` into `~/.config/opencode/plugins/` (or `.opencode/plugins/`).
- Verify:
  1. Simple prompt routes to a fast/high-quota model with `low` effort.
  2. Complex architectural prompt routes to a top-tier reasoning model with `high` effort and spawns self-tagged sub-agents.
  3. Simulated `429` error triggers cooldown + free-model handoff seamlessly.
