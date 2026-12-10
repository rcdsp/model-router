# Implementation Plan: Usable OpenCode Model Router Plugin

Source spec: `PLAN.md`

## Overview

Turn the current routing core and framework-neutral adapter into a loadable, observable, testable OpenCode plugin. The first usable milestone will route incoming chat messages using models exposed by the host, expose a routed sub-agent tool, persist usage/cooldowns, and provide deterministic tests plus a documented manual test flow. Jev, live `models.dev` synchronization, and sophisticated 429 handoff will be added behind verified seams rather than blocking the first end-to-end plugin.

## Current State and Gaps

- `packages/core` has initial types, heuristic classification, catalog defaults, ledger, and scorer, but lacks focused tests and robust filesystem/error handling.
- `packages/opencode-plugin/src/index.ts` is not currently an OpenCode `Plugin`; it exports a factory with the wrong runtime contract for automatic loading.
- The adapter does not discover models, mutate the OpenCode message hook output, register a tool, or record OpenCode events.
- The catalog reads a cache but does not yet fetch `models.dev` or use an offline `@opencode-ai/models` snapshot.
- The scorer currently uses a fixed quota and default capabilities; these need explicit configuration and tests before being treated as production routing behavior.

## Architecture Decisions

- Target the user's installed OpenCode CLI version, `2.4.1`. Verify the runtime plugin contract first, then pin exact compatible `@opencode-ai/plugin` and `@opencode-ai/sdk` versions rather than assuming the CLI and npm package versions match.
- Keep routing decisions harness-agnostic. The adapter translates OpenCode SDK/provider/model/message structures into core contracts and translates `RouteDecision` back into hook mutations.
- Ship a small vertical slice first: load plugin → route a message → log decision. Add tool execution and accounting afterward.
- Provide a project-scoped auto-routing toggle exposed through an OpenCode command if the supported command mechanism permits it; otherwise provide the closest documented command/config mechanism without modifying global state unexpectedly.
- Use dependency injection for model discovery, clock, filesystem, and session execution where tests need deterministic behavior.
- Treat external network data as optional. A stale cache or offline snapshot must preserve a usable plugin; network failure must never block a chat turn.
- Do not invent provider quota limits. Provider quotas are authoritative but are not necessarily exposed uniformly through OpenCode. Local ledger quota ceilings are optional configuration; without one, routing uses observed local burn and cooldowns without claiming an exact remaining-quota percentage.

## Task List

### Phase 1: Contract and first end-to-end route

- [ ] **Task 1: Verify and codify the OpenCode 2.4.1 plugin contract**
  - Acceptance: the running OpenCode 2.4.1 plugin loading behavior is verified; exact compatible plugin/SDK versions are pinned; hook, command, tool, and client API fields are documented; the plugin entrypoint shape has a compile-time smoke test.
  - Verification: `opencode --version`; `bun run check`; compile and manually load a minimal fixture in OpenCode 2.4.1.
  - Dependencies: None.
  - Files likely touched: `packages/opencode-plugin/src/index.ts`, `packages/opencode-plugin/src/types.ts`, `packages/opencode-plugin/test/plugin-contract.test.ts`, `README.md`.
  - Scope: Medium.

- [ ] **Task 2: Add adapter model discovery and message extraction**
  - Acceptance: provider/model data is converted to `AvailableModel[]`; user text is extracted from `output.parts`; malformed or missing model metadata is handled without throwing.
  - Verification: unit tests cover text parts, empty parts, duplicate models, and provider-list failure.
  - Dependencies: Task 1.
  - Files likely touched: `packages/opencode-plugin/src/adapter.ts`, `packages/opencode-plugin/test/adapter.test.ts`.
  - Scope: Medium.

- [ ] **Task 3: Implement the minimal `chat.message` routing hook**
  - Acceptance: the exported plugin loads in OpenCode's plugin contract; a new chat message calls `routeMainPrompt`; the selected provider/model and variant are written to the documented output object; routing failures leave the message unchanged and emit a diagnostic.
  - Verification: mocked hook test proves low/medium/high prompts select expected effort and model; plugin import smoke test passes.
  - Dependencies: Tasks 1–2.
  - Files likely touched: `packages/opencode-plugin/src/index.ts`, `packages/opencode-plugin/src/adapter.ts`, `packages/opencode-plugin/test/index.test.ts`.
  - Scope: Medium.

### Checkpoint: First route

- [ ] `bun run check` passes.
- [ ] Focused plugin tests pass.
- [ ] A local OpenCode session loads the plugin without a startup error.
- [ ] A test chat produces a visible routing diagnostic and still completes normally.

### Phase 2: Usable sub-agent and observability path

- [ ] **Task 4: Register `spawn_routed_agent` as an OpenCode custom tool**
  - Acceptance: the tool has a stable schema for prompt, role, complexity, and context estimate; it routes the request; it invokes an injected session executor; it returns structured success/failure output.
  - Verification: tool schema and execution tests cover successful execution and no eligible model.
  - Dependencies: Task 3.
  - Files likely touched: `packages/opencode-plugin/src/spawner.ts`, `packages/opencode-plugin/src/index.ts`, `packages/opencode-plugin/test/spawner.test.ts`.
  - Scope: Medium.

- [ ] **Task 5: Add project-scoped toggle, diagnostics, and feature configuration**
  - Acceptance: an OpenCode command toggles auto-routing on/off for the current project using local settings; plugin options support diagnostic logging and cache/ledger paths; logs never include prompt contents or secrets; disabled mode is a no-op. If OpenCode cannot register commands from a plugin, document and implement the supported project-local command/config fallback.
  - Verification: command/config tests prove state changes, a fresh process reads the state, and manual log inspection confirms no sensitive data.
  - Dependencies: Task 3.
  - Files likely touched: `packages/opencode-plugin/src/config.ts`, `packages/opencode-plugin/src/index.ts`, `packages/opencode-plugin/test/config.test.ts`.
  - Scope: Small.

- [ ] **Task 6: Integrate usage and cooldown events**
  - Acceptance: `message.updated` records available token counts; `session.error` recognizes 429/quota errors and marks the model cooled down; malformed event payloads are ignored safely; ledger directory creation works. Provider quota ceilings are optional and clearly distinguished from observed local usage.
  - Verification: event fixture tests assert persisted records and cooldown expiry; temporary-directory test confirms persistence; tests verify behavior when no provider quota is configured.
  - Dependencies: Tasks 3 and 5.
  - Files likely touched: `packages/core/src/ledger.ts`, `packages/opencode-plugin/src/events.ts`, `packages/opencode-plugin/src/index.ts`, tests.
  - Scope: Medium.

### Checkpoint: Tool and resilience

- [ ] Plugin exposes `spawn_routed_agent` in OpenCode.
- [ ] Simulated 429 causes cooldown and a later route avoids that model.
- [ ] Usage ledger survives a fresh process and creates missing parent directories.
- [ ] No prompt/API key content appears in diagnostics.

### Phase 3: Catalog correctness and core quality

- [ ] **Task 7: Implement catalog synchronization with cache and offline fallback**
  - Acceptance: `models.dev` is fetched at most once per six hours; successful data is atomically cached; timeout/network/invalid responses use cache or offline snapshot; model IDs are intersected with host availability.
  - Verification: mocked fetch tests cover fresh cache, stale cache, offline cache, invalid response, and snapshot fallback.
  - Dependencies: Task 2.
  - Files likely touched: `packages/core/src/catalog.ts`, `packages/core/src/catalog-source.ts`, tests, dependency metadata if needed.
  - Scope: Medium.

- [ ] **Task 8: Make scoring and quota policy explicit and testable**
  - Acceptance: capability score normalization, eligibility filters, quota weighting, free-model fallback ordering, and tier/effort mapping each have focused tests; quota limits are configurable rather than silently fixed.
  - Verification: deterministic scorer test matrix passes, including cooldown, tools, context, and all-models-excluded cases.
  - Dependencies: Task 6 and Task 7.
  - Files likely touched: `packages/core/src/scorer.ts`, `packages/core/src/catalog.ts`, `packages/core/src/ledger.ts`, tests.
  - Scope: Medium.

- [ ] **Task 9: Add classifier timeout and Jev provider seams**
  - Acceptance: heuristic classification remains synchronous/fast; Jev calls are optional, bounded by 800ms, and injectable; timeout/rate-limit/error falls back to heuristic; no network call occurs without configuration.
  - Verification: fake-client tests cover Jev success, timeout, rate limit, malformed response, and disabled mode; benchmark records heuristic latency.
  - Dependencies: Task 8.
  - Files likely touched: `packages/core/src/classifier.ts`, `packages/core/src/jev.ts`, tests.
  - Scope: Medium.

### Checkpoint: Core correctness

- [ ] Core and plugin tests pass with `bun test`.
- [ ] `bun run check` passes with no suppressions.
- [ ] Catalog and classifier tests are network-independent.
- [ ] Routing behavior is deterministic under a fixed clock and fixture catalog.

### Phase 4: OpenCode verification and release readiness

- [ ] **Task 10: Build a local OpenCode 2.4.1 integration harness**
  - Acceptance: a fake OpenCode client/server can load the plugin, invoke `chat.message`, invoke the project toggle command/config path, list the custom tool, execute it through the SDK seam, and emit usage/error events.
  - Verification: one end-to-end test exercises route → tool → ledger/cooldown. A mocked executor reproduces the SDK's verified 429 error shape; an optional live smoke test confirms the real SDK session call.
  - Dependencies: Tasks 4–9.
  - Files likely touched: `packages/opencode-plugin/test/integration/*`, test utilities, package scripts.
  - Scope: Large; split if it exceeds one focused session.

- [ ] **Task 11: Add installation and manual test documentation**
  - Acceptance: README documents local plugin registration, workspace linking, required restart/reload behavior, diagnostic mode, ledger/cache locations, and three manual scenarios: simple route, complex route/tool, simulated 429.
  - Verification: follow the instructions from a clean shell and record observed output.
  - Dependencies: Task 10.
  - Files likely touched: `README.md`, `packages/opencode-plugin/README.md`.
  - Scope: Small.

- [ ] **Task 12: Run review and define the usable milestone**
  - Acceptance: no known startup errors, no unbounded network calls in the message path, failure behavior is fail-open, and all acceptance scenarios pass; deferred features are explicitly listed.
  - Verification: `bun test`, `bun run check`, manual OpenCode checklist, and code review.
  - Dependencies: Tasks 10–11.
  - Files likely touched: documentation and any fixes identified by verification.
  - Scope: Medium.

### Checkpoint: Usable plugin

- [ ] OpenCode loads the plugin successfully.
- [ ] Normal chat routes to a selected available model and effort.
- [ ] `spawn_routed_agent` is visible and executable.
- [ ] Cooldowns and usage persist.
- [ ] Offline operation works using cache/default snapshot.
- [ ] Manual test instructions are reproducible.

## Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---:|---|
| OpenCode hook/API differs from installed declarations or running binary | High | Contract smoke test and manual startup test before routing logic; pin/document version. |
| Mutating the wrong hook output does not change inference model | High | Verify with an integration fixture and visible diagnostic; fail open if mutation is unsupported. |
| `models.dev` schema changes | High | Validate response shape, cache last-known-good data, and keep conservative defaults. |
| Ledger writes block or break chat turns | Medium | Atomic writes, directory creation, bounded cleanup, and fail-open persistence errors. |
| Routing selects a model unavailable to the current provider auth | High | Intersect catalog with host-provided models and preserve fallback chain. |
| Tool/session SDK behavior is version-sensitive | High | Inject execution seam first; validate actual SDK calls in a dedicated integration harness. |
| Prompt or credential leakage through diagnostics | High | Structured metadata-only logs and tests asserting sensitive fields are absent. |
| Scope expands into a full production proxy before plugin validation | Medium | Defer Pi/HTTP proxy and advanced Jev behavior until the plugin vertical slice passes. |

## Open Questions

## Resolved Decisions

1. **Target runtime:** OpenCode CLI `2.4.1`. Task 1 must determine and pin the compatible npm plugin/SDK versions; CLI version and npm package version are not assumed to be identical.
2. **Toggle:** provide an OpenCode command to enable/disable auto-routing, with state scoped to the current project through local settings.
3. **Installation:** use the global OpenCode config/plugin installation. The toggle may write project-local state.
4. **Quota interpretation:** provider limits are authoritative, but may not be available through a uniform SDK API. The local ledger tracks observed usage and cooldowns; explicit quota ceilings are optional configuration, not invented defaults.
5. **Sub-agent execution:** use the OpenCode SDK. Keep a narrow injected seam only so tests can avoid network/provider calls and so environment failures are diagnosable.
6. **429 testing:** mocked execution is acceptable for automated tests once the mock matches the SDK's real 429 error shape. A live provider rate-limit test is optional, not required.

## Remaining Open Questions

1. Does OpenCode 2.4.1 support plugin-registered commands directly, or must the toggle use a documented project-local command/config convention?
2. What exact `@opencode-ai/plugin` and `@opencode-ai/sdk` versions are compatible with the installed 2.4.1 runtime?

## Source Notes

OpenCode `v2.4.1` was verified locally with `opencode --version`. Its bundled runtime dependencies are `@opencode-ai/plugin@1.18.29` and `@opencode-ai/sdk@1.18.29`; the workspace now pins those exact versions. The installed declarations define the classic plugin shape, `PluginInput`, `Hooks`, `chat.message`, provider listing, session creation/prompting, and custom `tool` registration. The plugin was installed into the global config through `/Users/rcdsp/.config/opencode/plugins/model-router` and appeared in `opencode plugin list`; `opencode reload` succeeded. Official web documentation could not be fetched in this environment because the web tool returned an account-credit error; framework-specific implementation should still verify the matching official OpenCode documentation when available.
