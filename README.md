# Model Router

A reusable, fail-open model-routing core with a native OpenCode integration. Future Pi, Claude Code, and GUI-client adapters are documented separately but are not active workspace targets.

> **Status:** OpenCode MVP complete; correction tasks and local-proxy implementation are in progress. Jev classification, heuristic fallback, per-request model routing, project controls, routed sub-agents, usage/cooldown persistence, and catalog fallback are implemented.

## Packages

- `@local/model-router-core` — harness-agnostic classification, TypeSafe Jev adapter, catalog, scoring, ledger, and routing contracts.
- `@local/opencode-router` — OpenCode 2.5.1 v2 server plugin.
- `docs/future-adapters/adapter-spec.md` — folded specifications for future Pi, Claude Code, and GUI adapters.
- `experimental/local-proxy/` — standalone OpenAI-compatible proxy v1; GUI client rollout remains deferred.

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
- OpenCode `2.5.1`
- Optional TypeSafe API key for Jev classification

## Development

```bash
bun install
bun test
bun run test:proxy
bun run test:all
bun run check
```

## OpenCode installation

### Clean-machine install

Clone the repository, install Bun dependencies, and install a bundled plugin (no development symlink is required):

```bash
git clone https://github.com/rcdsp/model-router.git
cd model-router
bun install
bun run install:opencode
```

The installer copies a self-contained bundle to `~/.config/opencode/plugins/model-router`. Register the **absolute installed path** in the active OpenCode configuration's `plugins` array:

```json
"/home/USER/.config/opencode/plugins/model-router"
```

Then restart OpenCode:

```bash
opencode service restart
opencode plugin list
```

For local development, use `ln -s "$PWD/packages/opencode-plugin" "$HOME/.config/opencode/plugins/model-router"` instead. A service restart is required after changing environment variables or the installed bundle.

### Manual smoke test

1. Start OpenCode in a project and confirm the plugin loads without warnings.
2. Run `/model-router-status`; confirm routing is ON and Jev is either configured or reported as heuristic fallback.
3. Run a normal request and confirm the debug log (with `MODEL_ROUTER_DEBUG=1`) reports a model decision without prompt text.
4. Run `/model-router-toggle`, send a request, and confirm the UI-selected model is preserved while routing is OFF.
5. Invoke `spawn_routed_agent` and confirm it returns child-agent text.
6. Re-enable routing and restart OpenCode; confirm project settings persist.

The bundled installer supports a custom destination for testing or managed environments:

```bash
OPENCODE_PLUGIN_DIR="$HOME/.config/opencode/plugins/model-router" bun run install:opencode
```

### npm package

The repository remains a monorepo for development, but the OpenCode plugin can be
released as a self-contained npm package. Build the package tarball locally with:

```bash
bun run package:opencode
```

This writes an `rcdsp-model-router-0.1.0.tgz` artifact under
`packages/opencode-plugin/`. The published package bundles the routing core and
OpenCode runtime into `dist/index.js`; only `effect` remains an npm runtime
dependency. Verify the artifact before publishing:

```bash
tar -tzf packages/opencode-plugin/rcdsp-model-router-0.1.0.tgz
npm publish packages/opencode-plugin/rcdsp-model-router-0.1.0.tgz --access public
```

After publication, users can install it through OpenCode:

```bash
opencode plugin add @rcdsp/model-router
opencode plugin list
```

## Jev classification

The plugin uses TypeSafe's documented HTTP API directly because OpenCode runs on Bun and the current JavaScript SDK has a response-buffering incompatibility there. The plugin sends one batched request to:

```text
POST https://api.typesafe.ai/v1/systemone
```

Configure the key in OpenCode's background service:

```bash
read -rsp "TypeSafe API key: " TYPESAFE_API_KEY
echo
opencode service set env TYPESAFE_API_KEY "$TYPESAFE_API_KEY"
unset TYPESAFE_API_KEY
opencode service restart
```

This is stored in OpenCode's local service configuration and must be configured separately on each machine. To remove it later:

```bash
opencode service unset env TYPESAFE_API_KEY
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

## Usage, cooldowns, and failure behavior

Observed usage and cooldowns are persisted at:

```text
~/.local/share/model-router/ledger.json
```

The ledger is best-effort. A 429 response or retry error cools down the affected model, and subsequent routing avoids it until the cooldown expires. Provider quota limits are not invented; optional per-request quota values are supported by the core API.

- Missing or invalid Jev configuration falls back to heuristics.
- Missing model metadata preserves the original model.
- Routing, catalog, ledger, and sub-agent errors fail open where possible.
- Disabling routing preserves the model selected in the OpenCode UI.

## Future adapters

Future Pi and Claude Code work is intentionally folded out of the active workspace. The design notes are in [`docs/future-adapters/adapter-spec.md`](./docs/future-adapters/adapter-spec.md), and the standalone proxy v1 lives under `experimental/local-proxy/`.

## Planning documents

- [`docs/README.md`](./docs/README.md) — documentation index.
- [`docs/architecture/overview.md`](./docs/architecture/overview.md) — original architecture and goals.
- [`docs/planning/implementation-plan.md`](./docs/planning/implementation-plan.md) — current implementation plan.
- [`docs/planning/checklist.md`](./docs/planning/checklist.md) — task checklist.

## License

MIT. See [`LICENSE`](./LICENSE).
