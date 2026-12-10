# Model Router

A local TypeScript monorepo for routing prompts and sub-agents across available OpenCode models using model capabilities, prompt complexity, usage history, and cooldowns.

> **Status:** Early development. The OpenCode adapter currently provides a routed `chat.message` hook and a `spawn_routed_agent` SDK-backed tool. APIs may change.

## Packages

- `@local/model-router-core` — harness-agnostic classification, catalog, scoring, ledger, and routing logic.
- `@local/opencode-router` — OpenCode plugin adapter.

## Requirements

- [Bun](https://bun.sh/)
- OpenCode `2.4.1` for the current plugin integration

The plugin currently targets the versions bundled with OpenCode 2.4.1:

- `@opencode-ai/plugin` `1.18.29`
- `@opencode-ai/sdk` `1.18.29`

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

The plugin fails open: if model discovery or routing fails, OpenCode retains its original model selection.

## Architecture

See [`PLAN.md`](./PLAN.md) for the project specification and [`tasks/plan.md`](./tasks/plan.md) for the implementation plan.

## License

MIT. See [`LICENSE`](./LICENSE).
