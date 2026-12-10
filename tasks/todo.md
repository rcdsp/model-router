# OpenCode Plugin Implementation Tasks

Source plan: `tasks/plan.md`

## Phase 1: Contract and first end-to-end route

- [x] Task 1: Verify and codify the OpenCode 2.4.1 plugin contract
- [x] Task 2: Add adapter model discovery and message extraction
- [x] Task 3: Implement the minimal `chat.message` routing hook

## Checkpoint: First route

- [ ] `bun run check` passes
- [ ] Focused plugin tests pass
- [ ] OpenCode loads the plugin
- [ ] A test chat completes with routing diagnostics

## Phase 2: Usable sub-agent and observability path

- [x] Task 4: Register `spawn_routed_agent` as an OpenCode custom tool
- [ ] Task 5: Add project-scoped toggle, diagnostics, and feature configuration
- [ ] Task 6: Integrate usage and cooldown events

## Checkpoint: Tool and resilience

- [ ] Custom tool is visible and executable
- [ ] Simulated 429 triggers cooldown and fallback
- [ ] Ledger persists and creates directories
- [ ] Diagnostics contain no prompt/API key content

## Phase 3: Catalog correctness and core quality

- [ ] Task 7: Implement catalog synchronization with cache and offline fallback
- [ ] Task 8: Make scoring and quota policy explicit and testable
- [ ] Task 9: Add classifier timeout and Jev provider seams

## Checkpoint: Core correctness

- [ ] `bun test` passes
- [ ] `bun run check` passes
- [ ] Catalog/classifier tests are network-independent
- [ ] Routing is deterministic under fixtures

## Phase 4: OpenCode verification and release readiness

- [ ] Task 10: Build a local OpenCode 2.4.1 integration harness
- [ ] Task 11: Add installation and manual test documentation
- [ ] Task 12: Run review and define the usable milestone

## Checkpoint: Usable plugin

- [ ] OpenCode loads the plugin
- [ ] Normal chat routes correctly
- [ ] `spawn_routed_agent` works
- [ ] Usage/cooldowns persist
- [ ] Offline operation works
- [ ] Manual instructions are reproducible
