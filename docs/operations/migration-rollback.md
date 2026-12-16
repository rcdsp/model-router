# Migration Architecture: Legacy Adapter → OpenCode v2, With Rollback Stages

Source issues: `docs/planning/implementation-plan.md` Tasks 1–3 (done), Task 6 (usage/cooldown), Task 9 (classifier seams).
Status: design only. No code changes in this document.

## Scope

Three migrations are in flight at once. They share one control plane and one stage ladder, but
roll back independently.

| Track | From | To | Coupled to |
|---|---|---|---|
| **A. Runtime API** | `@opencode-ai/plugin`, `chat.message` | `@opencode/plugin@2.5.1`, `session.hook("prompt" \| "context" \| "experimental.model.resolve")` | Every routing decision |
| **B. Persisted state** | `ledger.json` + `.opencode/model-router.json` with no version | Versioned, additive, readable by both old and new code | Task 6 (first write path) |
| **C. Classifier** | Local heuristic / `@typesafe-ai/sdk` / direct `fetch` | One injected `JevClassifier` seam, heuristic fallback | Latency of every primary turn |

Track A is already merged (`a19af8f`) and the legacy plugin only survives in git history
(`a19af8f^`). That changes the rollback story: **runtime rollback cannot mean "run the old plugin
again"**. It means "stop mutating the turn", which the fail-open design already supports.

## Invariants

1. **Fail open.** Any error, timeout, missing hook, or empty model list returns without touching
   `event.model`. The host keeps its own selection. No stage may weaken this.
2. **Rollback is a control change, not a deploy.** Every stage is reversible by an env var, a
   project setting, or unlinking the plugin symlink. Code revert is the *second* resort.
3. **Additive before destructive.** No stage both writes a new shape and stops writing the old one.
   Drops/removals get their own later stage, after a measured zero-read period.
4. **One activation control.** Effective mode is `MODEL_ROUTER_MODE` (env) overrides
   `.opencode/model-router.json` `mode`, overrides the compiled default. Default is `shadow` until
   S3, then `apply`.
5. **Metadata-only diagnostics.** Logs may contain model IDs, effort, mode, latency, and error
   class. Never prompt text, message content, or API keys.
6. **No stage deletes user data.** Ledger events are append-only during the migration. Restores come
   from a snapshot, never from a rewrite of history.

## Control plane

```
MODEL_ROUTER_MODE = off | shadow | apply        # env, wins
.opencode/model-router.json { mode, autoRouting }  # project, additive schema
default: "shadow" before S3, "apply" after S3
```

Semantics:

- `off` — return before `ctx.model.list()` and before any classifier call. Zero network, zero writes.
- `shadow` — run the full decision path, log `would_route` + would-be model, never mutate.
- `apply` — mutate `event.model.{providerID,id,variant}`, then log the applied decision.

Keep `autoRouting: false` as a hard per-project opt-out that wins over `apply`; `mode` is the
migration lever, `autoRouting` is the user lever. `getAutoRoutingEnabled()` already reads per
resolve, so both take effect on the next turn without `opencode reload`. An **env** change needs a
reload (RTO ≈ 10 s).

## Stage ladder

| # | Stage | Behavior change | Activation | Primary rollback |
|---|---|---|---|---|
| S0 | Baseline freeze | None | n/a | n/a |
| S1 | Shadow resolve | Computes, logs, never mutates | `MODEL_ROUTER_MODE=shadow` (default) | `off` |
| S2 | Canary apply | Mutates in one project | `mode: apply` in that project | `mode: shadow` |
| S3 | Default apply | Mutates everywhere | compiled default `apply` | `off` env / `autoRouting: false` |
| S4 | Contract: remove legacy | Deletes old adapter + shims | n/a | Revert the removal commit |
| B0 | Ledger durability | Atomic write + backup (no schema change) | always | Restore `.bak` |
| B1 | State expand | `version: 2`, dual-read/write | new code | Old code still reads v1 |
| B2 | State contract | Drop v1 fields | after zero-read window | Restore `.bak` |
| C0 | Classifier seam | Injected `JevClassifier`; heuristic default | no key | Unset key |
| C1 | Jev enable | Jev on the main route only, 800 ms cap | `TYPESAFE_API_KEY` | Unset key |
| C2 | Transport swap | SDK ↔ `fetch`, same seam | code only | Revert commit |

Track order: **S0 → S1 → S2 → S3 → S4**, with **B0 before B1** and B1 gated on Task 6 landing the
first write path. **C** can run in parallel but never during an S-stage promotion.

## Stage detail

### S0 — Baseline freeze and recoverability

Do, with no behavior change:

- Tag `migration/v2-s0` at the current commit; record `opencode --version`, `opencode plugin list`,
  and the resolved symlink target of `~/.config/opencode/plugins/model-router`.
- Capture replay fixtures: one `prompt`, one `context`, one `experimental.model.resolve` payload
  (primary) and the `ctx.model.list()` response, redacted.
- Snapshot the ledger: `cp ~/.local/share/model-router/ledger.json{,.s0.bak}` (if it exists).
- Decide the classifier baseline. The working tree currently has **two** Jev implementations
  (`@typesafe-ai/sdk` per HEAD, direct `fetch` uncommitted). Pick one before S1 so shadow results
  are comparable; do not promote on a moving baseline.

Exit gate: fixtures replay through `bun test` offline; `bun run check` passes; the symlink and
version are written into the migration log.

Rollback: nothing to roll back (read-only).

### S1 — Shadow resolve

Change: add the `mode` gate at the top of the `experimental.model.resolve` hook. In `shadow`, run
classification, routing, and logging, then `return` before mutating `event.model`. Add
`route.would_change` and `route.mode` to the diagnostics record.

Do **not** dual-load the legacy plugin to compare. Two mutating plugins in one session is
order-dependent and untestable. Shadow is a same-process, non-mutating branch.

Hard prerequisites before this stage counts:

- `ctx.model.list()` gets a timeout and a cache (it currently blocks the pre-inference path with no
  bound). Shadow must not add unbounded latency.
- `MODEL_ROUTER_MODE=off` returns before the model listing, so the kill switch is also a
  "no-network" switch.

Exit gate (defaults, tune after the first run):

- ≥ 50 primary resolves, 0 unhandled exceptions, 0 non-primary requests touched.
- p95 routing overhead ≤ 25 ms with Jev disabled.
- `would_change` rate between 10% and 90% — always-changing or never-changing both indicate a bug.
- Grep of the debug log finds no prompt text and no key material.

Rollback: `MODEL_ROUTER_MODE=off` + reload. The hook still exists but is inert.

### S2 — Canary apply in one project

Change: set `{ "mode": "apply" }` in one repository's `.opencode/model-router.json`; extend
`setAutoRoutingEnabled()` to merge keys instead of overwriting the file with `{autoRouting}` only.
Keep the global default at `shadow`.

Also add, because they are cheap and this is the first stage that can change a user-visible turn:

- A per-turn correlation ID so `prompt` / `context` / `resolve` logs can be joined.
- An explicit log line when routing is skipped (`kind !== primary`, `disabled`, `no-prompt`,
  `no-models`, `routing-error`) — today several of these are silent.

Exit gate:

- 7 days or ≥ 200 turns in the canary project.
- Request error rate delta ≤ 0.5 pp vs baseline.
- No user-visible "no eligible models" failures (the throw must be caught and logged as fail-open).
- A 429 fixture proves cooldown persists and the next route avoids that model.
- Rollback drill executed once on purpose (below) and verified.

Rollback: edit one JSON file to `mode: shadow`. Next turn reverts; no reload, no deploy.

### S3 — Default apply

Change: flip the compiled default to `apply`. `autoRouting: false` remains the per-project opt-out.
Optionally enable C1 (Jev) here, as its own sub-step, so latency regressions are attributable.

Exit gate:

- 14 days across all projects, zero fail-open regressions, zero secret-leak findings.
- Rollback drill passes from a clean shell (unset env included).
- Model distribution and cooldown rates are in the expected band; no fallback storms.

Rollback: env `off` (immediate, process-wide) or `autoRouting: false` (per project). Because
routing only rewrites one turn's model, no state needs repair.

### S4 — Contract: remove the legacy path

Only after S3's window. Remove in **separate commits**, each independently revertable:

1. Delete `packages/opencode-plugin/src/adapter.ts` and its tests once `modelsFromRegistry` fully
   covers provider discovery. Keep the v2 helpers in `index.ts`.
2. Drop `@opencode-ai/*` references and pins from docs (`README.md`, `docs/architecture/overview.md` still describe
   `chat.message`, `message.updated`, `session.error`).
3. Delete the `shadow` branch only if `off` remains. Never remove `off`.

Exit gate: `grep -r "opencode-ai\|chat.message"` returns only historical notes; `bun test` and
`bun run check` pass; one release cycle with no rollback.

Rollback: `git revert` of the specific removal commit; the data plane is untouched, so no
migration is needed.

## Track B — persisted state

The ledger is append-only event history, so schema migration is a *reader/writer* problem, not a
backfill problem. Do not rewrite events; derive new windows at read time.

**B0 — durability first (blocks B1).** Current `UsageLedger.load()` swallows parse errors and keeps
an empty state, and `save()` writes the file directly with no temp+rename. A corrupt read followed
by any write destroys history. Fix before the first write path (Task 6):

- Write `ledger.json.tmp` then `rename()`; fsync the directory if cheap.
- On parse failure: log, do **not** overwrite; keep serving from an in-memory empty state.
- On first successful v2 write, copy `ledger.json` → `ledger.json.v1.bak` if the backup is absent.
- Create the parent directory (Task 6 already calls this out).

**B1 — expand.** Add a top-level `version: 2`. New fields are optional and additive (e.g.
per-provider aggregates are computed, not stored). Reader accepts `version` absent (v1). Writer
always writes v2 but keeps every v1 field. Settings: add `mode`, preserve unknown keys, default
missing keys.

**B2 — contract.** Drop v1-only fields after a measured window with no v1 readers. Separate
commit. Before dropping, verify with the backup that a restored v1 file still loads.

Rollback for B: old code reads v1 fields because they are still written. If a write looks wrong,
stop writes (`off`), restore `ledger.json.v1.bak`, verify JSON, resume. RTO < 5 min. Never "fix" a
ledger by hand-editing without a backup.

## Track C — classifier

C0 introduces the seam that already exists as `JevClassifier`; keep it the only way the router sees
a classifier. C1 enables Jev only for the main route, only when `TYPESAFE_API_KEY` (or
`JEV_API_KEY`) is present, with an 800 ms cap and fallback to the heuristic on timeout, 429,
malformed output, or transport error. C2 swaps SDK ↔ direct `fetch` behind that seam.

Rollback for every C stage is "unset the key" → heuristic, no code change. That is why the seam
must be injected, not imported at the call site.

## Rollback runbook

| Trigger | Action | Verify | RTO |
|---|---|---|---|
| Bad or surprising routing | `MODEL_ROUTER_MODE=off`, `opencode reload` | Next turn resolves to the host's model; `plugin list` still shows the plugin | ~10 s |
| One project misbehaves | Set `autoRouting: false` (or `mode: shadow`) in that project | Next turn in that project is unrouted; others unaffected | 1 turn |
| Plugin fails to load / setup throws | `rm ~/.config/opencode/plugins/model-router`, `opencode reload` | `opencode plugin list` clean; chat works | < 1 min |
| Hook missing or renamed by an OpenCode update | Set `off`; pin the last verified `@opencode/plugin` + CLI pair; file an issue | No mutation occurs; no crash | ~10 s |
| `ctx.model.list()` hangs | `off`; do not promote past S1 until bounded | Turn latency back to baseline | ~10 s |
| Latency regression from Jev | Unset `TYPESAFE_API_KEY`; reload | Heuristic-only latency restored | ~10 s |
| Ledger corrupt or malformed | `off`; restore `ledger.json.v1.bak`; verify JSON | Router loads; cooldowns sane | < 5 min |
| Secret found in diagnostics | `diagnostics: false`; rotate the key; delete `/tmp/model-router-debug.log` | No key material in new logs | < 5 min |
| Dependency/API break after upgrade | Repin `@opencode/plugin` + `@opencode/client` to the last verified pair; `bun install` | `bun test`, `bun run check` pass | < 15 min |

## Failure modes specific to this design

- **Dual mutation.** Never install the legacy plugin and the v2 plugin together. The legacy
  `chat.message` hook ignores `mode` and would mutate unconditionally.
- **Global plugin, project lever.** The plugin is installed globally via symlink, so the compiled
  default is the blast radius. That is why it stays `shadow` until S3.
- **Unstable hook name.** `experimental.model.resolve` is explicitly experimental. Treat a missing
  hook as a normal fail-open outcome, not an error, and keep the version pin.
- **Pre-inference latency.** Both model discovery and Jev run before inference. Every added await
  needs a bound or it becomes a user-visible stall.
- **Silent state loss.** The current ledger behavior fails closed on corrupt input and then
  overwrites. B0 must land before Task 6, not after.

## Deferred (separate design)

- `experimental/local-proxy` rollout: own canary and its own compatibility matrix.
- `models.dev` catalog sync: network path, cache, and offline snapshot; not a rollback axis for A.
- Routed tool/command registration (Tasks 4–5): additive surfaces, rolled back by unregistering.
