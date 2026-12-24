import { cpSync, mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// Several legacy integration suites write fixtures. Give each run a scratch
// directory to keep real rooms, user files and environment credentials out.
const root = fileURLToPath(new URL("../", import.meta.url));
const scratch = mkdtempSync(join(tmpdir(), "trilk-tests-"));
const cwd = join(scratch, "test");
try {
  mkdirSync(join(cwd, "work"), { recursive: true });
  for (const entry of ["app", "db", "lib", "tests", "drizzle", "package.json"]) {
    cpSync(resolve(root, entry), join(cwd, entry), { recursive: true });
  }
  for (const name of [
    "access-server",
    "integration",
    "boundaries-server",
    "history-server",
    "reserve-server",
    "storage-server",
    "saved-text-server",
    "images",
    "selection",
    "drawing-tools",
    "geometry-server",
    "freehand-server",
    "repairs-server",
    "smoothing-server",
    "calligraphy-server",
  ]) {
    const result = spawnSync(process.execPath, ["tests/local-server.mjs", ".", name], {
      cwd,
      stdio: "inherit",
    });
    if (result.status !== 0) throw result.error ?? Error("Failed: " + name);
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
