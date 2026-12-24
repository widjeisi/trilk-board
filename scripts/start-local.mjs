import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = fileURLToPath(new URL("../", import.meta.url));

// Wrangler resolves the environment file relative to the built config.
// Absolute paths keep migrations and the preview on the same local state.
const result = spawnSync(process.execPath, [
  join(projectRoot, "node_modules/wrangler/bin/wrangler.js"),
  "dev", "--config", "dist/server/wrangler.json",
  "--env-file", join(projectRoot, ".dev.vars"),
  "--local", "--persist-to", join(projectRoot, ".wrangler/state"),
  "--ip", "127.0.0.1", "--inspector-port", "0",
  ...process.argv.slice(2),
], { stdio: "inherit" });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
