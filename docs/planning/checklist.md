# Model Router Task Checklist

Source plan: `docs/planning/implementation-plan.md`

## OpenCode MVP — complete

- [x] Migrate to OpenCode `2.4.1` v2 plugin API.
- [x] Build context/model adapter and primary request routing.
- [x] Add optional TypeSafe Jev classification with heuristic fallback.
- [x] Register `spawn_routed_agent` with child-session isolation and fallback models.
- [x] Add project-scoped toggle/status commands.
- [x] Add metadata-only diagnostics.
- [x] Persist usage and cooldowns; handle 429/retry errors fail-open.
- [x] Synchronize catalog metadata with cache and offline fallback.
- [x] Add deterministic scoring, eligibility, quota, and cooldown tests.
- [x] Package and document clean-machine OpenCode installation.
- [x] Complete final OpenCode MVP review.

## MVP validation

- [x] `bun test` passes: 23 core/plugin tests; `bun run test:proxy` passes 17 focused proxy tests; `bun run test:all` passes 40 tests.
- [x] `bun run check` passes.
- [x] OpenCode bundle builds successfully.
- [x] Bundled plugin installs/imports from a clean temporary directory.
- [x] Live OpenCode request completes with routing diagnostics.
- [x] Manual installation and TypeSafe service-environment instructions are documented.
- [ ] Repeat installation and live smoke test on a separate Linux machine.
- [ ] Validate the active OpenCode 2.5.1 runtime or explicitly retain 2.4.1 as the supported runtime.

## Post-MVP backlog

- [x] Complete standalone v1 of the local OpenAI-compatible proxy; shared catalog synchronization remains a future enhancement.
- [ ] Add Pi adapter.
- [ ] Add Claude Code adapter.
- [ ] Add GUI/client adapters.
- [ ] Expand provider-specific usage extraction as real payloads require.
