import { createHash } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createServer } from "node:net";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { createLocalAccess, showPassword } from "./local-access.mjs";

const projectRoot = fileURLToPath(new URL("../", import.meta.url));
const windows = process.platform === "win32";
const port = Number(process.env.TRILK_LOCAL_PORT || 8787);
const host = "127.0.0.1";
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error("Недопустимый порт");
const url = "http://" + host + ":" + port;
const state = join(projectRoot, ".trilk", "launcher");
const manifest = "dist/server/wrangler.json";

function run(program, args) {
  const result = spawnSync(program, args, { stdio: "inherit", env: { ...process.env, CI: "true" } });
  if (result.error) throw result.error;
  if (result.status !== 0) throw Error("Команда завершилась с ошибкой. Проверьте сообщение выше.");
}

function fingerprint(files, seed = "") {
  const hash = createHash("sha256").update(seed);
  for (const file of files.sort()) hash.update(file).update("\0").update(readFileSync(file)).update("\0");
  return hash.digest("hex");
}

function cached(step, signature, valid, execute) {
  const key = join(state, step);
  if (valid && existsSync(key) && readFileSync(key, "utf8") === signature) return;
  execute();
  writeFileSync(key, signature);
}

function prepare() {
  mkdirSync(state, { recursive: true });
  const deps = fingerprint(
    ["package.json", "package-lock.json"],
    [process.platform, process.arch, process.versions.node].join("/"),
  );
  const installed = ["wrangler", "vinext", "vite", "react", "typescript"].every((name) =>
    existsSync(join("node_modules", name, "package.json")),
  );
  cached("packages", deps, installed, () => {
    console.log("Устанавливаю зависимости…");
    // Only the fixed command needs cmd.exe. The checkout path is never part of it.
    if (windows) run(process.env.ComSpec || "cmd.exe", ["/d", "/c", "npm.cmd ci"]);
    else run("npm", ["ci"]);
  });
  console.log("Проверяю локальную базу данных…");
  run(process.execPath, [
    "./node_modules/wrangler/bin/wrangler.js",
    "d1",
    "migrations",
    "apply",
    "DB",
    "--local",
    "--config",
    "wrangler.local.jsonc",
    "--persist-to",
    ".wrangler/state",
  ]);

  const files = JSON.parse(readFileSync("scripts/source-files.json", "utf8"));
  const build = fingerprint(
    files,
    JSON.stringify([deps, process.env.TRILK_ROOM_EVENTS ?? "on", process.env.TRILK_SOURCE_URL]),
  );
  const complete =
    [manifest, "dist/client/LICENSE.txt", "dist/client/THIRD_PARTY_NOTICES.txt"].every(existsSync);
  cached("build", build, complete, () => {
    console.log("Собираю доску…");
    run(process.execPath, ["node_modules/vinext/dist/cli.js", "build"]);
    if (!existsSync(manifest)) throw Error("Сборка не создала конфигурацию сервера.");
  });
}

function available() {
  return new Promise((resolve, reject) => {
    const socket = createServer();
    socket.once("error", (e) => (e.code === "EADDRINUSE" ? resolve(false) : reject(e)));
    socket.listen(port, host, () => socket.close(() => resolve(true)));
  });
}

async function ready() {
  try {
    const get = (path) => fetch(url + path, { redirect: "error", signal: AbortSignal.timeout(2000) });
    const response = await get("/api/access");
    if (!response.ok || (await response.json()).authorized !== false) return false;
    const page = await get("/");
    return page.ok && (await page.text()).includes("Trilk");
  } catch {
    return false;
  }
}

function openBoard() {
  console.log("Trilk открыт на этом компьютере. " + url);
  if (process.env.TRILK_NO_OPEN === "1") return;
  if (windows) {
    spawnSync("rundll32.exe", ["url.dll,FileProtocolHandler", url], { windowsHide: true });
  } else if (process.platform === "darwin") {
    spawnSync("/usr/bin/open", [url]);
  }
}

async function main() {
  if (!(await available())) {
    if (await ready()) return openBoard();
    throw Error("Порт " + port + " занят другим приложением. Закройте его и повторите запуск.");
  }
  prepare();
  const password = await createLocalAccess();
  // Show the first password after startup output, including on a failed start.
  let displayed = false;
  function displayOnce() {
    if (password && !displayed) {
      displayed = true;
      showPassword(password);
    }
  }
  if (password) process.once("exit", displayOnce);
  console.log("Оставьте окно открытым. Чтобы остановить доску, нажмите Ctrl+C.");
  const child = spawn(
    process.execPath,
    ["scripts/start-local.mjs", "--port", String(port), "--log-level", "warn"],
    {
      stdio: "inherit",
      env: { ...process.env, CI: "true" },
    },
  );
  child.on("error", (e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
  child.on("exit", (code, signal) => {
    process.exitCode = signal === "SIGINT" ? 0 : (code ?? 1);
  });
  for (let i = 0; i < 120 && child.exitCode === null && child.signalCode === null; i++) {
    await wait(500);
    if (await ready()) {
      displayOnce();
      return openBoard();
    }
  }
  displayOnce();
  if (child.exitCode === null) console.error("Доска ещё не отвечает. Проверьте сообщения сервера выше.");
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
