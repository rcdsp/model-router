# Model Router

A reusable, fail-open model-routing core with native OpenCode integration and planned adapters for Pi, Claude Code, and OpenAI-compatible GUI clients such as T3 Code.

> **Status:** OpenCode first functional milestone. Jev classification, heuristic fallback, actual per-request model routing, project toggle, and diagnostics are working. Usage/cooldown accounting, routed sub-agent tools, and the local proxy remain in progress.

## Packages

- `@local/model-router-core` — harness-agnostic classification, TypeSafe Jev adapter, catalog, scoring, ledger, and routing contracts.
- `@local/opencode-router` — OpenCode 2.4.1 v2 server plugin.
- `@local/model-router-proxy` — initial OpenAI-compatible loopback proxy scaffold for GUI clients.
- `docs/adapter-spec.md` — adapter contracts and rollout specifications for Pi, Claude Code, and GUI clients.

## How routing works

```text
user turn
  → prompt capture
  → optional TypeSafe Jev classification (one call per turn)
  → local heuristic fallback on timeout/error
  → capability/quota/cooldown scoring
  → OpenCode model resolve + request mutation
  → selected provider/model/effort
```

Jev is used only for main-request classification. Sub-agent routing remains local and heuristic by default. Every external or filesystem failure fails open to the host-selected model.

## Requirements

- [Bun](https://bun.sh/)
- OpenCode `2.4.1`
- Optional TypeSafe API key for Jev classification

## Development

```bash
bun install
bun test
bun run check
```

## OpenCode installation

For local development, link the plugin into OpenCode's global plugin directory:

```bash
ln -s "$PWD/packages/opencode-plugin" \
  "$HOME/.config/opencode/plugins/model-router"
```

Add `./plugins/model-router` to the `plugins` array in `~/.config/opencode/cli.json`, then restart the background service:

```bash
opencode service restart
opencode plugin list
```

A service restart is required after changing environment variables or workspace dependencies. `opencode reload` reloads configuration but may not replace the running module graph.

## Jev classification

The plugin uses TypeSafe's documented HTTP API directly because OpenCode runs on Bun and the current JavaScript SDK has a response-buffering incompatibility there. The plugin sends one batched request to:

```text
POST https://api.typesafe.ai/v1/systemone
```

Configure the key in the process that starts OpenCode:

```bash
export TYPESAFE_API_KEY="your-typesafe-key"
opencode service restart
```

The request asks Jev for complexity, primary role, and orchestration. Calls are bounded to 800 ms and fall back to the local classifier on timeout, rate limit, malformed response, or transport failure. No API call occurs without a key.

## Project controls and diagnostics

Routing is enabled by default and stored per project at:

```text
.opencode/model-router.json
```

The plugin registers these OpenCode commands:

- `/model-router-toggle` — enable or disable routing for the current project.
- `/model-router-status` — emit metadata-only status diagnostics.

When diagnostics are enabled, metadata is written to:

```text
/tmp/model-router-debug.log
```

Enable diagnostics for a test process:

```bash
MODEL_ROUTER_DEBUG=1 opencode service restart
```

Diagnostics contain model IDs, routing source, complexity, effort, and session IDs—not prompts or credentials.

## Failure behavior

- Missing or invalid Jev configuration falls back to heuristics.
- Missing model metadata preserves the original model.
- Routing errors preserve the original model.
- The router does not invent provider quota limits; the ledger tracks observed usage and cooldowns.
- Disabling routing preserves the model selected in the OpenCode UI.

## Future adapters

Pi should use its classifier model registry and virtual-model/extension APIs. Claude Code should use its prompt and model-selection hooks where the host supports active-turn mutation. T3 Code and other GUI clients should use the planned loopback OpenAI-compatible proxy. See [`docs/adapter-spec.md`](./docs/adapter-spec.md).

## Planning documents

- [`PLAN.md`](./PLAN.md) — original architecture and goals.
- [`tasks/plan.md`](./tasks/plan.md) — current implementation plan.
- [`tasks/todo.md`](./tasks/todo.md) — task checklist.

## License

MIT. See [`LICENSE`](./LICENSE).
