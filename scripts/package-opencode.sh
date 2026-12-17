#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
output_dir="${OPENCODE_PACKAGE_DIR:-${repo_root}/packages/opencode-plugin}"
staging_dir="$(mktemp -d "${TMPDIR:-/tmp}/model-router-package.XXXXXX")"
trap 'rm -rf "$staging_dir"' EXIT

cd "$repo_root"
bun run build:opencode

mkdir -p "$staging_dir/dist"
cp packages/opencode-plugin/dist/index.js "$staging_dir/dist/index.js"
cp README.md LICENSE "$staging_dir/"
cat > "$staging_dir/package.json" <<'JSON'
{
  "name": "@rcdsp/model-router",
  "version": "0.1.0",
  "description": "Fail-open per-turn model routing plugin for OpenCode",
  "license": "MIT",
  "repository": {
    "type": "git",
    "url": "git+https://github.com/rcdsp/model-router.git"
  },
  "type": "module",
  "main": "./dist/index.js",
  "exports": "./dist/index.js",
  "files": [
    "dist",
    "README.md",
    "LICENSE"
  ],
  "dependencies": {
    "effect": "4.1.0"
  },
  "engines": {
    "bun": ">=1.0.0"
  }
}
JSON

mkdir -p "$output_dir"
npm pack "$staging_dir" --pack-destination "$output_dir"
printf 'Created OpenCode npm package in %s\n' "$output_dir"
