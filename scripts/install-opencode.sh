#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
target="${OPENCODE_PLUGIN_DIR:-${HOME}/.config/opencode/plugins/model-router}"

cd "$repo_root"
bun run build:opencode
mkdir -p "$target"
cp packages/opencode-plugin/dist/index.js "$target/index.js"
cat > "$target/package.json" <<'JSON'
{
  "name": "@local/opencode-router-installed",
  "private": true,
  "type": "module",
  "main": "./index.js",
  "exports": "./index.js"
}
JSON

printf 'Installed bundled OpenCode plugin at %s\n' "$target"
printf 'Add "./plugins/model-router" to the plugins array in ~/.config/opencode/opencode.json, then restart OpenCode.\n'
