// Локальная диагностика Trilk для Node 24. Запуск: node tests/server-suites.mjs
// Миграции и обработчики приложения работают только с SQLite в памяти и заглушкой R2.
import { registerHooks } from "node:module";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { resolve, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import assert from "node:assert/strict";

const root = resolve(process.argv[2] || fileURLToPath(new URL("../", import.meta.url)));
const local = (file) => pathToFileURL(join(root, file)).href;
const moduleFrom = (source) => ({
  url: "data:text/javascript," + encodeURIComponent(source),
  shortCircuit: true,
});
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "cloudflare:workers") return moduleFrom("export const env = globalThis.testEnv");
    if (spec === "react")
      return moduleFrom("export const {useRef,useState,useEffect} = globalThis.testHooks");
    if (spec.startsWith("@/")) return { url: local(spec.slice(2) + ".ts"), shortCircuit: true };
    if (spec.startsWith(".") && spec.endsWith("route")) return next(spec + ".ts", ctx);
    return next(spec, ctx);
  },
});
globalThis.fetch = () => {
  throw Error("Сеть отключена в диагностике");
};
const sql = new DatabaseSync(":memory:");
for (const name of readdirSync(join(root, "drizzle"))
  .filter((n) => n.endsWith(".sql"))
  .sort()) {
  sql.exec(readFileSync(join(root, "drizzle", name), "utf8"));
}
const DB = {
  prepare(query) {
    const stmt = sql.prepare(query);
    return {
      bind(...values) {
        return {
          first: async () => stmt.get(...values),
          all: async () => ({ results: stmt.all(...values) }),
          run: async () => stmt.run(...values),
          execute: () => ({ results: stmt.all(...values) }),
        };
      },
    };
  },
  async batch(commands) {
    sql.exec("BEGIN");
    try {
      const results = commands.map((command) => command.execute());
      sql.exec("COMMIT");
      return results;
    } catch (e) {
      sql.exec("ROLLBACK");
      throw e;
    }
  },
};
const files = new Map();
globalThis.testEnv = {
  DB,
  BUCKET: {
    put: async (key, bytes) => files.set(key, bytes),
    delete: async keys => {
      for (const key of [keys].flat()) files.delete(key);
    },
  },
  BOARD_PASSWORD_HASH: "v1:100000:" + "0".repeat(32) + ":" + "0".repeat(64),
  BOARD_SESSION_SECRET: crypto.randomUUID(),
};
const board = await import(local("app/api/board/[id]/route.ts"));
const assets = await import(local("app/api/board/[id]/assets/route.ts"));

import { pbkdf2Sync } from "node:crypto";
const password = crypto.randomUUID();
process.env.BOARD_TEST_PASSWORD = password;
process.env.TEST_ORIGIN = process.env.BOARD_TEST_ORIGIN = "http://127.0.0.1:5173";
testEnv.BOARD_PASSWORD_HASH =
  "v1:100000:" +
  "0".repeat(32) +
  ":" +
  pbkdf2Sync(password, Buffer.alloc(16), 100000, 32, "sha256").toString("hex");
testEnv.BUCKET.get = async (k) => (files.has(k) ? { body: files.get(k), httpEtag: '"local"' } : null);
const controllers = {
  rooms: await import(local("app/api/rooms/route.ts")),
  access: await import(local("app/api/access/route.ts")),
  board,
  assets,
  stroke: await import(local("app/api/board/[id]/stroke/route.ts")),
  asset: await import(local("app/api/board/[id]/assets/[asset]/route.ts")),
};
globalThis.fetch = async (input, init) => {
  const request = new Request(input, init);
  const url = new URL(request.url);
  assert.equal(url.origin, process.env.TEST_ORIGIN);
  const [, , base, id, sub, asset] = url.pathname.split("/");
  const key = asset ? "asset" : sub || base;
  const operation = key === "board" ? await request.clone().json().catch(() => null) : null;
  const r = await controllers[key][request.method](request, { params: Promise.resolve({ id, asset }) });
  if (r.status >= 400 && operation?.item?.geometry)
    console.log("HTTP", r.status, operation.item.geometry.type);
  return r;
};
await import(local("tests/" + process.argv[3] + ".mjs"));
