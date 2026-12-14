# Model Router Implementation Tasks

Source plan: `tasks/plan.md`

## Phase 1: Verified OpenCode v2 routing

- [x] Task 1: Migrate to the OpenCode 2.4.1 v2 plugin API (`@opencode/plugin@2.4.1`)
- [x] Task 2: Build the v2 context/model adapter
- [x] Task 3: Route through `experimental.model.resolve`

## Completed front-door classification

- [x] Task 9 (pulled forward): TypeSafe Jev API, `TYPESAFE_API_KEY` configuration, 800ms timeout, heuristic fallback, and main-route-only Jev behavior.

## Checkpoint: First OpenCode v2 route

- [x] Type checking and focused tests pass
- [x] OpenCode loads the v2 plugin without warnings
- [x] A real request resolves through the router

## Phase 2: OpenCode tools, commands, and observability

- [x] Task 4: Register v2 routed tool and command
- [x] Task 5: Add project-scoped toggle and diagnostics
- [x] Task 6: Integrate usage and cooldown hooks

## Checkpoint: Tool and resilience

- [x] Routed tool and commands are visible
- [x] Simulated 429 triggers cooldown and fallback
- [x] Usage ledger persists
- [ ] Diagnostics contain no prompt/API key content

## Phase 3: Catalog correctness and core quality

- [x] Task 7: Implement catalog synchronization with cache and offline fallback
- [x] Task 8: Make scoring and quota policy explicit and testable
- [x] Task 9: Add classifier timeout and Jev provider seams

## Checkpoint: Core correctness

- [x] `bun test` passes
- [x] `bun run check` passes
- [x] Catalog/classifier tests are network-independent
- [x] Routing is deterministic under fixtures

## Deferred phase: Local proxy and cross-harness integrations (isolated)

- [ ] Task 10: Add `experimental/local-proxy` as a reusable HTTP adapter (deferred; scaffold retained outside workspace)
- [x] Task 11: Package and document clean-machine OpenCode installation
- [x] Task 12: Review and release the OpenCode MVP

## Checkpoint: Usable router integrations

- [x] OpenCode v2 loads the plugin
- [x] Primary requests resolve to selected models
- [x] Routed tools and commands work
- [x] Cooldowns and usage persist
- [x] Clean-machine bundled installation works
- [x] Manual instructions are reproducible
- [ ] The local proxy routes an OpenAI-compatible provider (deferred)
