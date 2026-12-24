import { execFileSync } from "node:child_process";
import files from "./source-files.json" with { type: "json" };

// The launcher uses this list for build invalidation and clean-install tests.
const tracked = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" }).split("\0").filter(Boolean);
const expected = new Set(tracked.filter((file) => file !== ".dev.vars.example"));
const listed = new Set(files);
const missing = [...expected].filter((file) => !listed.has(file));
const extra = files.filter((file) => !expected.has(file));
if (missing.length || extra.length || listed.size !== files.length) {
  if (missing.length) console.error("Missing from launcher file list:", missing);
  if (extra.length) console.error("Unexpected launcher files:", extra);
  if (listed.size !== files.length) console.error("Duplicate launcher files");
  process.exitCode = 1;
} else {
  console.log("Launcher file list matches the Git index (%d files)", listed.size);
}
