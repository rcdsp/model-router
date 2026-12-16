# Implementation Plan: Usable Model Router and OpenCode Integration

Source architecture: `docs/architecture/overview.md`

## Overview

Turn the routing core into a reusable, fail-open routing service with a verified OpenCode 2.4.1 v2 server adapter. The OpenCode MVP is complete: it routes primary requests, exposes project controls and `spawn_routed_agent`, persists observed usage/cooldowns, synchronizes catalog metadata with offline fallback, provides deterministic tests, and has a clean-machine installer. The local proxy and other harness adapters remain post-MVP work.

## Current State

- **OpenCode MVP:** complete against the pinned OpenCode `2.4.1` package API; the active machine runs OpenCode `2.5.1`, which has plugin-list and model-metadata smoke coverage but is not yet a formally supported runtime.
- **Core:** heuristic classification, optional TypeSafe Jev classification, catalog synchronization, capability filtering, deterministic scoring, usage ledger, cooldown handling, and fail-open routing are implemented.
- **Plugin:** v2 hooks route primary requests and effort variants; project toggle/status commands, metadata-only diagnostics, and `spawn_routed_agent` are implemented.
- **Resilience:** usage extraction and 429/retry cooldowns persist across processes; malformed responses and filesystem/network failures fail open.
- **Distribution:** `bun run install:opencode` produces and installs a self-contained plugin bundle without a development symlink. README documents TypeSafe configuration through `opencode service set env`.
- **Validation:** 23 core/plugin tests and 17 proxy-focused tests pass (`bun run test:all`: 40 tests), TypeScript checks pass, the bundle builds, the bundled plugin is installed and listed by the active OpenCode service, and a live OpenCode 2.5.1 request returned `ROUTER_SMOKE`.

## Remaining Gaps

- The local proxy is in progress; Pi, Claude Code, and GUI adapters remain deferred until the proxy contract is stable.
- The clean-machine flow has been verified with a bundled temporary installation; a second physical Linux machine should still be used for final user acceptance.
- Provider-specific usage payloads may expose more accounting fields than the current best-effort extractor recognizes.
- OpenCode 2.5.1 runtime compatibility is not formally released; package dependencies remain pinned to 2.4.1 pending installation/configuration and live-hook acceptance.

## Architecture Decisions

- Target OpenCode CLI `2.4.1` using the matching v2 package `@opencode/plugin@2.4.1` and its exact `@opencode/client@2.4.1` dependency. Do not use the legacy `@opencode-ai/plugin` API for the v2 adapter.
- Keep routing decisions harness-agnostic. The OpenCode adapter translates `session.context`/model registry data into core contracts and applies decisions through `experimental.model.resolve`.
- Ship a small vertical slice first: load v2 plugin → observe context → resolve a model → log decision. Add tools, commands, and accounting afterward.
- Keep the local proxy adapter separate from harness-specific routing. The current v1 lives in `experimental/local-proxy` and serves clients that cannot expose an equivalent per-request hook through a common OpenAI-compatible endpoint.
- Provide a project-scoped auto-routing toggle exposed through an OpenCode command if the supported command mechanism permits it; otherwise provide the closest documented command/config mechanism without modifying global state unexpectedly.
- Use dependency injection for model discovery, clock, filesystem, and session execution where tests need deterministic behavior.
- Treat external network data as optional. A stale cache or offline snapshot must preserve a usable plugin; network failure must never block a chat turn.
- Do not invent provider quota limits. Provider quotas are authoritative but are not necessarily exposed uniformly through OpenCode. Local ledger quota ceilings are optional configuration; without one, routing uses observed local burn and cooldowns without claiming an exact remaining-quota percentage.

## Task List

### Phase 1: Verified OpenCode v2 routing

- [x] **Task 1: Migrate to the OpenCode 2.4.1 v2 plugin API**
  - Acceptance: the package uses `@opencode/plugin@2.4.1`; the v2 `Plugin.define({ id, setup })` entrypoint loads without warnings; legacy `@opencode-ai/plugin` imports are removed from the adapter.
  - Verification: `opencode --version`; `opencode reload`; `opencode plugin list`; `bun run check`.
  - Dependencies: None.
  - Scope: Medium.

- [x] **Task 2: Build the v2 context/model adapter**
  - Acceptance: `ctx.session.context` messages and `ctx.model.list` data become core routing inputs; provider/model metadata, variants, tools, context, and costs are preserved; malformed data fails open.
  - Verification: adapter unit tests plus a real OpenCode context-hook fixture.
  - Dependencies: Task 1.
  - Scope: Medium.

- [x] **Task 3: Route through `experimental.model.resolve`**
  - Acceptance: the adapter classifies the current session context and changes the resolved provider/model/variant before primary generation; title/compaction/generate requests are not accidentally routed as primary prompts; failures preserve the original model.
  - Verification: mocked hook tests and a real OpenCode request with a metadata-only diagnostic.
  - Dependencies: Tasks 1–2.
  - Scope: Medium.

### Checkpoint: First OpenCode v2 route

- [x] `bun run check` passes.
- [x] Focused plugin tests pass.
- [x] A local OpenCode session loads the plugin without a startup error.
- [x] A real chat produces Jev/heuristic and applied-model diagnostics and completes normally.

### Phase 1.5: BYO Jev front-door classifier

- [x] **Task 9: Add classifier timeout and Jev provider seams** *(pulled forward)*
  - Acceptance: the main OpenCode route optionally calls TypeSafe Jev through the documented TypeSafe `systemone` HTTP API using `TYPESAFE_API_KEY` or an explicit plugin option; no network call occurs without configuration; calls are bounded by 800 ms; timeout, rate-limit, malformed-response, and transport errors fall back to the local heuristic.
  - Classification output is normalized into the existing core contract (`complexity`, `role`, `orchestration`, `score`), with no prompt or credential content in diagnostics.
  - Sub-agent routing continues to use the local heuristic by default and does not call Jev.
  - Verification: fake-client tests cover Jev success, timeout, rate limit, malformed response, disabled mode, and secret-free diagnostics; one manual OpenCode request proves a Jev classification is used.
  - Dependencies: Tasks 1–3.
  - Files likely touched: `packages/core/src/classifier.ts`, `packages/core/src/jev.ts`, `packages/opencode-plugin/src/index.ts`, settings, tests.
  - Scope: Medium.

### Phase 2: OpenCode tools, commands, and observability

- [x] **Task 4: Register v2 routed tool and command**
  - Verification additionally completed with a live OpenCode tool smoke test using `spawn_routed_agent`.
  - Acceptance: `ctx.tool.transform` registers `spawn_routed_agent`; `ctx.command.transform` registers project-scoped routing controls; both use the v2 JSON-schema/API contracts and SDK-backed session execution.
  - Verification: tool/command registration tests and manual command-list inspection.
  - Dependencies: Task 3.
  - Scope: Medium.

- [x] **Task 5: Add project-scoped toggle and diagnostics**
  - Verification completed: status/toggle output is visible in-session, toggle state persists, and diagnostics exclude prompt/key content.
  - Acceptance: an OpenCode command toggles auto-routing on/off for the current project using local settings; diagnostics can be enabled through `MODEL_ROUTER_DEBUG=1`; logs never include prompt contents or secrets; disabled mode is a no-op. If OpenCode cannot register commands from a plugin, document and implement the supported project-local command/config fallback.
  - Verification: command/config tests prove state changes, a fresh process reads the state, and manual log inspection confirms no sensitive data.
  - Dependencies: Task 4.
  - Scope: Small.

- [x] **Task 6: Integrate usage and cooldown hooks**
  - Verification completed with mocked `http.response` usage and retry/429 fixtures, persisted ledger assertions, and fail-open malformed-response handling.
  - Acceptance: `context`, `model.request`, `http.response`, and retry/session events record available token counts where exposed; 429/quota errors mark the model cooled down; malformed event payloads are ignored safely; ledger directory creation works. Provider quota ceilings are optional and clearly distinguished from observed local usage.
  - Verification: hook fixture tests assert persisted records and cooldown expiry; temporary-directory test confirms persistence; tests verify behavior when no provider quota is configured.
  - Dependencies: Tasks 3 and 5.
  - Files likely touched: `packages/core/src/ledger.ts`, `packages/opencode-plugin/src/events.ts`, `packages/opencode-plugin/src/index.ts`, tests.
  - Scope: Medium.

### Checkpoint: Tool and resilience *(complete)*

- [x] Plugin exposes `spawn_routed_agent` in OpenCode.
- [x] Simulated 429 causes cooldown and a later route avoids that model.
- [x] Usage ledger survives a fresh process and creates missing parent directories.
- [x] No prompt/API key content appears in diagnostics.

### Phase 3: Catalog correctness and core quality

- [x] **Task 7: Implement catalog synchronization with cache and offline fallback**
  - Verification completed with mocked fresh/stale/offline/invalid catalog fixtures, atomic cache writes, and host-model intersection through `loadCatalog`.
  - Acceptance: `models.dev` is fetched at most once per six hours; successful data is atomically cached; timeout/network/invalid responses use cache or offline snapshot; model IDs are intersected with host availability.
  - Verification: mocked fetch tests cover fresh cache, stale cache, offline cache, invalid response, and snapshot fallback.
  - Dependencies: Task 2.
  - Files likely touched: `packages/core/src/catalog.ts`, `packages/core/src/catalog-source.ts`, tests, dependency metadata if needed.
  - Scope: Medium.

- [x] **Task 8: Make scoring and quota policy explicit and testable**
  - Verification completed with deterministic effort/tier, capability/context/tool eligibility, cooldown exclusion, fallback, and all-models-excluded tests; quota windows/tokens are configurable per request.
  - Acceptance: capability score normalization, eligibility filters, quota weighting, free-model fallback ordering, and tier/effort mapping each have focused tests; quota limits are configurable rather than silently fixed.
  - Verification: deterministic scorer test matrix passes, including cooldown, tools, context, and all-models-excluded cases.
  - Dependencies: Task 6 and Task 7.
  - Files likely touched: `packages/core/src/scorer.ts`, `packages/core/src/catalog.ts`, `packages/core/src/ledger.ts`, tests.
  - Scope: Medium.


### Checkpoint: Core correctness

- [x] Core and plugin tests pass with `bun test`.
- [x] `bun run check` passes with no suppressions.
- [x] Catalog and classifier tests are network-independent.
- [x] Routing behavior is deterministic under a fixed clock and fixture catalog.

### Deferred Phase: Local proxy and cross-harness integrations

These items are intentionally outside the active OpenCode milestone. Their specifications and an isolated proxy scaffold live under `docs/future-adapters/` and `experimental/`.

- [x] **Task 10: Add `experimental/local-proxy` as a reusable HTTP adapter** *(standalone v1 complete; GUI rollout remains deferred)*
  - Acceptance: an OpenAI-compatible localhost endpoint accepts prompts, routes through core, forwards supported upstream requests, records usage, and returns provider-compatible responses.
  - Verification: request/response contract tests, mocked upstream tests, and one real local-provider smoke test.
  - Dependencies: Tasks 7–9.
  - Scope: Large; split if it exceeds one focused session.
  - Completed slices:
    - [x] Include the proxy as a Bun workspace package and add `bun run test:proxy`.
    - [x] Validate malformed JSON and missing model requests with OpenAI-shaped errors.
    - [x] Forward non-streaming and streaming chat completions while preserving response bodies.
    - [x] Record non-streaming and final streaming usage through an injected ledger seam.
    - [x] Record model cooldowns on upstream HTTP 429 responses.
    - [x] Preserve provider API path prefixes, remove stale content length, and return safe upstream transport errors.
    - [x] Bind the server to loopback by default in `createProxyServer`.
    - [x] Retry the exact requested model after a routed-provider transport or configuration failure.
    - [x] Add optional bearer authentication, non-loopback startup protection, credential stripping, and idempotent shutdown.
  - V1 decision: model/provider availability is supplied explicitly through `ProxyConfig.availableModels`; shared catalog synchronization is deferred to a later proxy enhancement.
  - Verification completed with mocked contract tests and a real local OpenAI-compatible upstream smoke test.

- [x] **Task 11: Package and document clean-machine OpenCode installation**
  - Verification completed with a bundled install into a clean temporary plugin directory and successful import of the installed plugin.
  - Acceptance: a fresh machine can install the OpenCode plugin without a development symlink; dependencies resolve from the package; README documents installation, `TYPESAFE_API_KEY`, project controls, ledger location, diagnostics, and the manual smoke test.
  - Verification: follow the instructions from a clean shell/machine and record plugin load, status/toggle, Jev/heuristic routing, sub-agent tool, and disabled-mode behavior.
  - Dependencies: Tasks 6–8.
  - Scope: Medium.

- [x] **Task 12: Review and release the OpenCode MVP**
  - Verification completed: 23 core/plugin tests pass, type checking passes, the bundled plugin installs/imports from a clean temporary directory, OpenCode service restart succeeds, and a live `opencode run` returns `ROUTER_SMOKE` with the active OpenCode 2.5.1 runtime.
  - Acceptance: no known startup errors; routing, controls, sub-agent execution, usage/cooldown behavior, and fail-open behavior work end to end; no unbounded network calls occur in the message path; deferred Pi, Claude Code, proxy, and catalog extensions are explicitly listed.
  - Verification: `bun test`, `bun run check`, clean-machine installation, manual OpenCode checklist, and code review.
  - Dependencies: Tasks 6–8 and 11.
  - Scope: Medium.

### Checkpoint: Usable OpenCode MVP

- [x] OpenCode v2 loads the plugin successfully.
- [x] Normal primary requests resolve to a selected model and effort.
- [x] `spawn_routed_agent` and the routing commands are visible and executable.
- [x] Cooldowns and usage persist.
- [x] Clean-machine bundled installation works.
- [x] Manual test instructions are reproducible.
- [x] Local proxy standalone v1 is complete; Pi, Claude Code, and GUI rollout remain deferred.

### OpenCode Improvements and Corrections

- [x] **Task 13: Preserve the OpenCode-selected model when routing is disabled**
  - Bug: `model.request` can reapply a cached routed model and effort after routing is toggled OFF, causing later requests in the same session to use the router's previous selection instead of OpenCode's selection.
  - Acceptance: disabled routing is a complete no-op; OpenCode's provider, model, and thinking effort are preserved before a request and after an ON → OFF transition within an existing session. Cached router decisions must not be applied while disabled.
  - Verification: regression tests cover disabled-before-request, toggle-off-after-routing, preservation of model and effort, and re-enable behavior.
  - Dependencies: Tasks 3–5.
  - Scope: Small.

- [x] **Task 14: Make Jev complexity affect model selection**
  - Gap: Jev and the heuristic classifier produce low/medium/high complexity, but the scorer currently ranks all eligible models primarily by capability score and quota balance. A single highest-ranked model can therefore be selected for every prompt, even when the requested complexity differs.
  - Acceptance: low-complexity prompts prefer light/smaller models, medium prompts prefer balanced models, and high-complexity prompts prefer heavy/reasoning-capable models. Tool, context, cooldown, quota, and availability constraints still apply, with deterministic fallback when the preferred tier is unavailable.
  - Verification: focused scorer tests prove that low, medium, and high classifications can select different model tiers and that fallback ordering remains deterministic.
  - Dependencies: Tasks 7–9.
  - Scope: Medium.

- [x] **Task 15: Expose per-turn routing decisions and thinking effort**
  - Gap: users currently see the selected model in OpenCode but not the routed thinking effort or the metadata explaining the Jev/heuristic classification and selection.
  - Acceptance: when diagnostics are enabled, each primary turn exposes metadata-only routing information including classification source, complexity, role, orchestration recommendation, selected provider/model, thinking effort, tier, and fallback status. No prompt or credential content is shown. If OpenCode supports an end-of-turn user-visible diagnostic, use it; otherwise document the debug-log/status output as the supported surface.
  - Verification: tests assert that per-turn diagnostics include model and effort, omit prompt/API-key content, and distinguish Jev from heuristic fallback.
  - Dependencies: Tasks 3–5 and Task 14.
  - Scope: Small.

- [ ] **Task 16: Validate the active OpenCode runtime**
  - Gap: the repository pins `@opencode/plugin` and `@opencode/client` to 2.4.1, while the active machine runs OpenCode 2.5.1. The plugin is listed and model metadata normalization has been corrected, but formal compatibility is not yet claimed.
  - Acceptance: document the supported plugin registration configuration, verify bundled installation and service loading on the target runtime, verify primary routing/toggle/tool/usage hooks, and either support 2.5.1 with updated dependency pins or explicitly retain 2.4.1 as the supported runtime.
  - Verification: clean bundled install, `opencode plugin list`, live simple/medium/high prompt checks, OFF/ON toggle check, `spawn_routed_agent`, and metadata-only diagnostics.
  - Dependencies: Tasks 11–15.
  - Scope: Medium.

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

## Resolved Decisions

1. **Target runtime:** OpenCode CLI `2.4.1`. Task 1 must determine and pin the compatible npm plugin/SDK versions; CLI version and npm package version are not assumed to be identical.
2. **Toggle:** provide an OpenCode command to enable/disable auto-routing, with state scoped to the current project through local settings.
3. **Installation:** use the global OpenCode config/plugin installation. The toggle may write project-local state.
4. **Quota interpretation:** provider limits are authoritative, but may not be available through a uniform SDK API. The local ledger tracks observed usage and cooldowns; explicit quota ceilings are optional configuration, not invented defaults.
5. **Sub-agent execution:** use the OpenCode SDK. Keep a narrow injected seam only so tests can avoid network/provider calls and so environment failures are diagnosable.
6. **429 testing:** mocked execution is acceptable for automated tests once the mock matches the SDK's real 429 error shape. A live provider rate-limit test is optional, not required.

## Post-MVP Next Steps

1. Perform final user acceptance on a separate Linux machine using the documented bundle installer.
2. Improve release packaging if OpenCode distribution requirements change; keep the bundled installer as the supported MVP path.
3. Define and implement the local proxy as a separate milestone, starting with OpenAI-compatible HTTP.
4. Add Pi, Claude Code, and GUI adapters only after the proxy contract is stable.

## Deferred Design Questions

1. Which upstream protocols should the first local-proxy milestone support beyond OpenAI-compatible HTTP?
2. Should project-local routing state be shared between the OpenCode plugin and local proxy, or controlled through a common CLI/config file?

## Source Notes

OpenCode `2.4.1` was verified locally with `opencode --version`. Real requests confirmed prompt capture, heuristic/Jev classification seams, `experimental.model.resolve`, `model.request` mutation, actual assistant records using the routed model and variant, project controls, and child-session isolation. Automated fixtures cover usage persistence, 429 cooldowns, catalog refresh/cache fallback, capability eligibility, quota configuration, and deterministic scoring. The bundled installer and live `opencode run` flow were also verified. Sources: https://opencode.ai/docs/build/plugins/server/ and https://opencode.ai/docs/build/plugins/.
