import { describe, expect, it } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getAutoRoutingEnabled, setAutoRoutingEnabled } from "../src/settings.ts";

describe("project routing settings", () => {
  it("defaults to enabled and persists project-local state", async () => {
    const worktree = await mkdtemp(join(tmpdir(), "model-router-"));

    expect(await getAutoRoutingEnabled(worktree)).toBe(true);
    await setAutoRoutingEnabled(worktree, false);
    expect(await getAutoRoutingEnabled(worktree)).toBe(false);
    await setAutoRoutingEnabled(worktree, true);
    expect(await getAutoRoutingEnabled(worktree)).toBe(true);
  });
});
