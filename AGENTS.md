# Repository instructions

## Commands

- Install with `bun install`.
- Run core and OpenCode tests with `bun test`.
- Run proxy tests with `bun run test:proxy`; run every test with `bun run test:all`.
- Type-check all workspace and proxy TypeScript with `bun run check`.
- Build the bundled plugin with `bun run build:opencode`.
- Install the bundled plugin with `bun run install:opencode`; restart the OpenCode service afterward.

## Boundaries

- `packages/core` is harness-agnostic routing logic and public contracts.
- `packages/opencode-plugin` is the OpenCode v2 adapter.
- `experimental/local-proxy` is the standalone OpenAI-compatible proxy v1; keep its tests in the all-adapter gate.
- Current planning and operational documentation lives under `docs/`; root `PLAN.md` and `tasks/*` are compatibility pointers.

## Non-obvious constraints

- Preserve fail-open behavior: routing, catalog, persistence, and upstream failures must not block the host or proxy unnecessarily.
- Never put prompts, bearer tokens, provider keys, or credentials in diagnostics or error responses.
- The proxy is loopback-only by default; non-loopback binding requires a bearer token.
- Use the pinned `@opencode/plugin@2.5.1` and `@opencode/client@2.5.1`; update the complete OpenCode package family together if the runtime changes.
- Keep model/provider availability explicit in proxy v1; shared catalog synchronization is a later enhancement.
- Do not invent provider quota limits; observed ledger usage and configured quotas are distinct.
