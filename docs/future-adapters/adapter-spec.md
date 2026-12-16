# Adapter specifications

The routing core is harness-agnostic. Adapters provide prompt capture, model discovery, model application, usage events, and a fail-open control surface.

## Shared adapter contract

Each adapter should implement:

```ts
interface RouterAdapter {
  capturePrompt(input: unknown): PromptSnapshot | undefined;
  listModels(): Promise<AvailableModel[]>;
  resolve(request: RouteRequest): Promise<RouteDecision>;
  apply(decision: RouteDecision, request: unknown): void;
  recordUsage(event: UsageEvent): Promise<void>;
  setEnabled(enabled: boolean): Promise<void>;
}
```

The adapter must never send a request to an unavailable model, leak prompts or credentials in diagnostics, or block the host when classification, discovery, persistence, or upstream execution fails.

## OpenCode

- Capture: `session.hook("prompt")` and `session.hook("context")`.
- Resolve: `experimental.model.resolve`, followed by `model.request` to apply the decision to the actual request.
- Controls: `model-router-toggle` and `model-router-status` commands, backed by `.opencode/model-router.json`.
- Jev: optional TypeSafe `POST /v1/systemone` call using `TYPESAFE_API_KEY`; one cached classification per user turn.
- Sub-agents: local heuristic classification and a future `spawn_routed_agent` v2 tool.
- Usage: `model.request`, `http.response`, and session error/retry hooks where token/error fields are exposed.

## Pi

Use a Pi extension or virtual model rather than modifying provider credentials:

- Capture: extension turn/prompt event or virtual-model request input.
- Classification: `ctx.modelRegistry.classify()` with TypeSafe `typesafe/jev-latest` when available; fallback to the shared heuristic.
- Apply: return the selected chat model and reasoning level from the virtual model route.
- Controls: `/model-router-toggle` command or a project-local settings file.
- Usage: record classifier and chat usage from model results; classify calls must be included in cost accounting.

The Pi adapter should prefer Pi's model registry because it already normalizes classifier providers and credentials. It should not read `auth.json` directly.

## Claude Code

Implement as a hook/plugin adapter:

- Capture: `UserPromptSubmit` or the equivalent pre-tool/pre-turn hook.
- Classification: optional TypeSafe Jev call through the shared core provider seam, then local fallback.
- Apply: use the supported model-selection hook or virtual routing command. If Claude Code cannot change the model for an active turn, run in shadow mode and expose the decision in metadata.
- Controls: project-local configuration plus an explicit enable/disable command where the host supports commands.
- Usage: consume hook/session usage fields; never infer provider quotas.

The adapter must document whether routing affects the current turn or only the next turn; this is host-specific behavior.

## T3 Code and other GUI clients

Use `experimental/local-proxy` as the current OpenAI-compatible localhost adapter; promote it to `packages/local-proxy` only if a future release requires a conventional package location:

- Listen on a configurable loopback address only by default.
- Accept `/v1/chat/completions` and preserve streaming, tools, images, model, and reasoning options where supported.
- Capture the incoming prompt and route through the same core.
- Forward to the selected upstream provider using the requested protocol.
- Preserve the OpenAI response shape and stream chunks without exposing routing internals unless diagnostics are enabled.
- Record usage from upstream responses and mark cooldowns on 429/quota errors.
- Provide `/healthz`, `/v1/models`, and a metadata-only `/router/status` endpoint.
- Fail open by forwarding with the originally requested model when routing fails.

The proxy must not require GUI clients to understand Jev or the router. Clients continue to use their normal OpenAI-compatible base URL and API key configuration.

## Rollout order

1. OpenCode direct plugin: prove prompt capture, Jev/heuristic classification, actual model mutation, toggle, and fail-open behavior.
2. Pi extension/virtual model: reuse the same classifier and scorer with Pi's model registry.
3. Claude Code adapter: verify the host's model-selection capability before promising active-turn routing.
4. Local proxy: add GUI interoperability after the core and OpenCode behavior are stable.
