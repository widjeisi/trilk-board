import { Miniflare } from "miniflare";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve("dist/server");
const config = JSON.parse(readFileSync(root + "/wrangler.json", "utf8"));
assert.ok(config.durable_objects.bindings.some((b) => b.class_name === "RoomEvents"));

export async function localWorker(bindings, id) {
  const mf = new Miniflare({
    modulesRoot: root,
    modules: [
      config.main,
      ...readdirSync(root, { recursive: true }).filter((f) => f !== config.main && f.endsWith(".js")),
    ].map((f) => ({ type: "ESModule", path: resolve(root, f) })),
    compatibilityDate: config.compatibility_date,
    compatibilityFlags: config.compatibility_flags,
    bindings,
    d1Databases: ["DB"],
    durableObjects: { ROOM_EVENTS: { className: "RoomEvents", useSQLite: true } },
    host: "127.0.0.1",
    port: 0,
  });
  try {
    const db = await mf.getD1Database("DB");
    for (const f of readdirSync("drizzle")
      .filter((n) => n.endsWith(".sql"))
      .sort()) {
      for (const sql of readFileSync("drizzle/" + f, "utf8").split("--> statement-breakpoint")) {
        if (sql.trim()) await db.prepare(sql.trim()).run();
      }
    }
    await db
      .prepare("INSERT INTO rooms(id,title,created) VALUES(?,?,?)")
      .bind(id, "Worker", Date.now())
      .run();
    return { mf, db };
  } catch (error) {
    await mf.dispose();
    throw error;
  }
}
