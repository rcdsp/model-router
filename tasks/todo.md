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

- [ ] Task 4: Register v2 routed tool and command (project commands visible; `spawn_routed_agent` pending)
- [ ] Task 5: Add project-scoped toggle and diagnostics (toggle/status commands implemented; final command UX verification pending)
- [ ] Task 6: Integrate usage and cooldown hooks

## Checkpoint: Tool and resilience

- [ ] Routed tool and command are visible
- [ ] Simulated 429 triggers cooldown and fallback
- [ ] Usage ledger persists
- [ ] Diagnostics contain no prompt/API key content

## Phase 3: Catalog correctness and core quality

- [ ] Task 7: Implement catalog synchronization with cache and offline fallback
- [ ] Task 8: Make scoring and quota policy explicit and testable
- [x] Task 9: Add classifier timeout and Jev provider seams

## Checkpoint: Core correctness

- [x] `bun test` passes
- [x] `bun run check` passes
- [ ] Catalog/classifier tests are network-independent
- [ ] Routing is deterministic under fixtures

## Phase 4: Local proxy and cross-harness integrations

- [ ] Task 10: Add `packages/local-proxy` as a reusable HTTP adapter (initial scaffold and contract tests implemented; production hardening pending)
- [ ] Task 11: Add OpenCode/proxy installation and manual test documentation (README/specs added; clean-shell verification pending)
- [ ] Task 12: Run review and define the usable milestone

## Checkpoint: Usable router integrations

- [x] OpenCode v2 loads the plugin
- [x] Primary requests resolve to selected models
- [ ] Routed tools and commands work
- [ ] Cooldowns and usage persist
- [ ] The local proxy routes an OpenAI-compatible provider
- [ ] Manual instructions are reproducible
