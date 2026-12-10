# Model Router

A local TypeScript monorepo for routing prompts and sub-agents across available OpenCode models using model capabilities, prompt complexity, usage history, and cooldowns.

> **Status:** Early development. The OpenCode adapter is being migrated to OpenCode 2.4.1's v2 server plugin API. The reusable routing core is active; v2 session-hook routing and the local HTTP proxy are in progress.

## Packages

- `@local/model-router-core` — harness-agnostic classification, catalog, scoring, ledger, and routing logic.
- `@local/opencode-router` — OpenCode plugin adapter.

## Requirements

- [Bun](https://bun.sh/)
- OpenCode `2.4.1` for the current plugin integration

The OpenCode adapter targets OpenCode `2.4.1` and will use its v2 plugin API:

- `@opencode/plugin` `2.4.1`
- `@opencode/client` `2.4.1`

The repository still contains a legacy adapter implementation scheduled for migration.

## Development

```bash
bun install
bun test
bun run check
```

## Local OpenCode testing

The plugin is loaded from OpenCode's global configuration. For development, link the package into the global plugin directory and add it to `~/.config/opencode/cli.json`:

```bash
ln -s "$PWD/packages/opencode-plugin" \
  "$HOME/.config/opencode/plugins/model-router"
```

Add `./plugins/model-router` to the `plugins` array, then reload:

```bash
opencode reload
opencode plugin list
```

Routing is designed to fail open: if model discovery or routing fails, the host should retain its original model selection. The future local proxy will provide the same behavior for HTTP clients.

### Optional Jev front-door classification

The main OpenCode request can use Jev before model scoring. The plugin uses TypeSafe's documented `systemone` HTTP API directly because OpenCode runs on Bun and the current JavaScript SDK buffers responses incompatibly there. Set the key before starting/reloading OpenCode:

```bash
export TYPESAFE_API_KEY="your-typesafe-key"
opencode reload
```

The classifier batches three questions into one `jev-latest` request: complexity, primary role, and whether the task should be decomposed. The endpoint is fixed at `https://api.typesafe.ai/v1/systemone`; users only configure the API key. Jev classification is cached for the duration of a user turn.

Jev calls have an 800 ms timeout and fall back to the local heuristic on errors, rate limits, timeouts, or invalid responses. Jev is used only for main-request classification; sub-agent routing remains local and heuristic. Plugin options `jevApiKey` and `jevApiUrl` may be used instead of environment variables, but environment variables are recommended for secrets.

## Architecture

See [`PLAN.md`](./PLAN.md) for the project specification and [`tasks/plan.md`](./tasks/plan.md) for the implementation plan.

## License

MIT. See [`LICENSE`](./LICENSE).
