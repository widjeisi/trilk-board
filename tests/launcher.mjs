import files from "../scripts/source-files.json" with { type: "json" };
// Exercise the platform launcher on Windows and macOS, and its Node implementation elsewhere.
// All packages, credentials, test rooms and server files live in this temporary copy.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const win = process.platform === "win32";
const mac = process.platform === "darwin";
const root = fileURLToPath(new URL("../", import.meta.url));
const batch = "Start Trilk.bat";
const command = "Start Trilk.command";
const source = readFileSync(join(root, batch), "utf8");
assert.ok(source.includes('pushd "%~dp0"') && source.includes("scripts\\launch-local.mjs"));
assert.ok(/^[\x00-\x7F]+$/.test(source));
if (win) assert.ok(!/(?<!\r)\n/.test(source), "cmd.exe needs CRLF in the Windows checkout");
const macSource = readFileSync(join(root, command), "utf8");
assert.ok(
  macSource.startsWith("#!/bin/zsh\n") && !macSource.includes("\r"),
  "macOS needs a zsh script with LF endings",
);
const probe = createServer();
await new Promise((resolve) => probe.listen(0, "127.0.0.1", resolve));
const port = probe.address().port;
await new Promise((resolve) => probe.close(resolve));
const origin = "http://127.0.0.1:" + port;
const dir = mkdtempSync(join(tmpdir(), "Trilk тест "));
const file = (...parts) => join(dir, ...parts);
let child;
let log = "";
async function start() {
  log = "";
  const executable = win ? process.env.ComSpec || "cmd.exe" : mac ? file(command) : process.execPath;
  const argv = win ? ["/d", "/c", "call", batch] : mac ? [] : ["scripts/launch-local.mjs"];
  child = spawn(executable, argv, {
    cwd: mac ? tmpdir() : dir,
    detached: !win,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      TRILK_SOURCE_URL: "",
      TRILK_NO_OPEN: "1",
      TRILK_LOCAL_PORT: String(port),
      CI: "true",
    },
  });
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding("utf8");
    stream.on("data", (data) => {
      log += data;
    });
  }
  const until = Date.now() + 8 * 60_000;
  while (Date.now() < until && child.exitCode === null) {
    if (log.includes("Trilk открыт на этом компьютере. " + origin)) return;
    await wait(250);
  }
  // Never include the generated password in CI logs, including on failed startup.
  console.error(log.replace(/^[a-zA-Z0-9_-]{22}\r?$/gm, "[hidden]").slice(-1800));
  throw Error("Launcher failed or timed out");
}
async function stop() {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise((resolve) => child.once("exit", resolve));
  if (win) spawnSync("taskkill.exe", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  else process.kill(-child.pid, "SIGTERM");
  await exited;
  await wait(500);
}

let cookie = "";
async function post(route, body) {
  const r = await fetch(origin + "/api/" + route, {
    method: "POST",
    headers: { origin, cookie, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  assert.ok(r.ok, route + " HTTP " + r.status);
  if (route === "access") cookie = r.headers.get("set-cookie").split(";")[0];
  return r.json();
}

try {
  for (const f of files) {
    cpSync(join(root, f), file(f));
  }
  console.log("Checking first run in a clean directory with Cyrillic letters and spaces");
  await start();
  // The browser chooses the language after it reads the saved preference.
  const firstPage = await fetch(origin);
  assert.ok(firstPage.ok);
  const html = await firstPage.text();
  for (const name of ["LICENSE", "THIRD_PARTY_NOTICES.txt"]) {
    const path = name === "LICENSE" ? "/LICENSE.txt" : "/" + name;
    const response = await fetch(origin + path);
    assert.equal(response.status, 200);
    assert.equal(await response.text(), readFileSync(file(name), "utf8"));
  }
  const removedDownload = await fetch(origin + "/trilk-source.zip");
  assert.equal(removedDownload.status, 404);
  assert.match(html, /<title>Trilk<\/title>/);
  assert.match(html, /<main\b[^>]*aria-busy="true"/);
  assert.doesNotMatch(html, /Вход на доску|Sign in to the board/);
  const password = log.split(/\r?\n/).find((line) => /^[a-zA-Z0-9_-]{22}$/.test(line));
  assert.ok(password, "Expected a one-time password");
  const vars = readFileSync(file(".dev.vars"));
  assert.ok(!vars.includes(password));
  const stamp = () => ["packages", "build"].map((s) => statSync(file(".trilk", "launcher", s)).mtimeMs);
  const first = stamp();
  assert.equal((await post("access", { password })).authorized, true);
  const { id } = await post("rooms");
  const path = "board/" + id;
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64",
  );
  const upload = await fetch(origin + "/api/" + path + "/assets", {
    method: "POST",
    headers: { origin, cookie, "Content-Type": "image/png" },
    body: png,
  });
  assert.equal(upload.status, 201);
  const { id: assetId } = await upload.json();
  await post(path, {
    op: "put",
    item: { kind: "note", id: "keep-this", text: "До перезапуска", x: 40, y: 50, size: 12, color: "#224466" },
  });
  await stop();
  cookie = "";
  await start();
  assert.ok(!log.includes(password) && readFileSync(file(".dev.vars")).equals(vars));
  assert.deepEqual(stamp(), first, "No repeated installation or build on a normal restart");
  assert.equal((await post("access", { password })).authorized, true);
  const snapshot = await post(path, {
    op: "sync",
    client: "test-local",
    cursor: -1,
    protocol: 3,
    heartbeat: false,
  });
  assert.ok(snapshot.items.some((i) => i.id === "keep-this" && i.text === "До перезапуска"));
  const image = await fetch(origin + "/api/" + path + "/assets/" + assetId, { headers: { cookie } });
  assert.equal(image.status, 200);
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), png);
  console.log(
    "PASS installation, licenses, migrations, login, restart, unchanged password, saved note and image",
  );
} finally {
  await stop();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 400 });
}
