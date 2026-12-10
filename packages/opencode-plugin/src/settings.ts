import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";

const SETTINGS_FILE = ".opencode/model-router.json";

export interface RouterSettings {
  autoRouting: boolean;
}

function settingsPath(worktree: string): string {
  return join(worktree, SETTINGS_FILE);
}

export async function getAutoRoutingEnabled(worktree: string): Promise<boolean> {
  try {
    const file = Bun.file(settingsPath(worktree));
    if (!(await file.exists())) return true;
    const settings = await file.json() as Partial<RouterSettings>;
    return settings.autoRouting !== false;
  } catch {
    return true;
  }
}

export async function setAutoRoutingEnabled(worktree: string, enabled: boolean): Promise<void> {
  const path = settingsPath(worktree);
  await mkdir(dirname(path), { recursive: true });
  await Bun.write(path, JSON.stringify({ autoRouting: enabled }, null, 2) + "\n");
}
