// Локальная диагностика Trilk для Node.js 24. Первый аргумент — путь к корню проекта.
// Миграции и обработчики приложения работают только с SQLite в памяти и заглушкой R2.
import { createRequire, registerHooks } from "node:module";
import { pbkdf2Sync } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { resolve, join } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const root = resolve(process.argv[2] || fileURLToPath(new URL("../", import.meta.url)));
const local = (file) => pathToFileURL(join(root, file)).href;
const moduleFrom = (source) => ({
  url: "data:text/javascript," + encodeURIComponent(source),
  shortCircuit: true,
});
const req = createRequire(import.meta.url);
const { chromium } = req(process.env.PLAYWRIGHT_MODULE || "playwright");
const { build } = createRequire(join(root, "package.json"))("esbuild");
const profile = process.argv[3] || "auto";
assert.ok(["recovery", "language", "auto", "rtc", "poll", "stream", "themes", "triangles", "marks", "fill", "equality", "panels", "windows", "reserve", "tools", "editing", "notes", "reconnect", "login", "media", "stress", "drafts"].includes(profile));
const client = (
  await build({
    stdin: {
      contents:
        "import {createRoot} from 'react-dom/client';import App from './app/page';createRoot(document.getElementById('root')).render(<App/>)",
      loader: "tsx",
      resolveDir: root,
    },
    absWorkingDir: root,
    alias: { "@": root },
    jsx: "automatic",
    write: false,
    platform: "browser",
    bundle: true,
    define: { "process.env.NODE_ENV": '"production"' },
  })
).outputFiles[0].text;
const { initialAppearanceScript } = await import(local("lib/appearance.ts"));
const css = ["globals.css", "appearance.css", "geometry-guide.css", "settings.css", "typography.css", "interface.css"]
  .map((file) => readFileSync(join(root, "app", file), "utf8"))
  .join("\n")
  .replace(/^@(?:import|source) .*;$/gm, "")
  .replace(/url\("\.\/fonts\/([a-z-]+\.woff2)"\)/g, (_, font) =>
    "url(data:font/woff2;base64," + readFileSync(join(root, "app", "fonts", font)).toString("base64") + ")");
const hook = registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "cloudflare:workers") return moduleFrom("export const env = globalThis.testEnv");
    if (spec === "react")
      return moduleFrom("export const {useRef,useState,useEffect,useMemo} = globalThis.testHooks");
    if (spec.startsWith("@/")) return { url: local(spec.slice(2) + ".ts"), shortCircuit: true };
    if (spec.startsWith(".") && !/\.[a-z]+$/i.test(spec)) return next(spec + ".ts", ctx);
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
    delete: async (key) => files.delete(key),
    get: async key => files.has(key) ? {body:files.get(key),httpEtag:'"local"'} : null,
  },
  BOARD_PASSWORD_HASH:
    "v1:100000:" +
    "0".repeat(32) +
    ":" +
    pbkdf2Sync("123456", Buffer.alloc(16), 100000, 32, "sha256").toString("hex"),
  BOARD_SESSION_SECRET: crypto.randomUUID(),
};
const { createBoardSession } = await import(local("lib/board-access.ts"));
let expireNext = false,
  expired = false;
let cookie = "trilk-access=" + (await createBoardSession(testEnv));
const board = await import(local("app/api/board/[id]/route.ts"));

const assets = await import(local("app/api/board/[id]/assets/route.ts"));
const asset = await import(local("app/api/board/[id]/assets/[asset]/route.ts"));
const stroke = await import(local("app/api/board/[id]/stroke/route.ts"));
const access = await import(local("app/api/access/route.ts"));
const rooms = await import(local("app/api/rooms/route.ts"));
hook.deregister();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const id = crypto.randomUUID().replaceAll("-", "");
sql.prepare("INSERT INTO rooms(id,title,created) VALUES(?, 'Тест браузера', ?)").run(id, Date.now());
if (profile === "stress") {
  const { seedLargeBoard } = await import("./stress-browser.mjs");
  seedLargeBoard(sql,id);
}
if (profile === "panels") {
  const note = {id:"note-1", kind:"note", text:"Проверка", x:500, y:230, w:150, h:100, size:15, color:"#fff6d9"};
  sql.prepare("INSERT INTO items(room,id,kind,payload,points,created,version) VALUES(?,?,?,?,?,?,1)")
    .run(id, note.id, note.kind, JSON.stringify(note), note.text.length, Date.now());
  sql.prepare("UPDATE rooms SET revision=1 WHERE id=?").run(id);
}
if (profile === "reserve") {
  const write = sql.prepare("INSERT INTO items(room,id,kind,payload,points,created,version) VALUES(?,?,?,?,0,?,1)");
  for (const [i, text] of ["Старый стикер", "Я".repeat(2000)].entries()) {
    const item = {id:"sample-"+i, kind:i?"text":"note", x:350, y:200+i*200, w:160,h:120,color:"#fff6d9",size:15,text};
    write.run(id,item.id,item.kind,JSON.stringify(item),i+1);
  }
  sql.prepare("UPDATE rooms SET revision=1 WHERE id=?").run(id);
}
if (profile === "themes") {
  const { seedItems } = await import(local("lib/board.ts"));
  const insert = sql.prepare(
    "INSERT INTO items(room,id,kind,payload,points,created,version) VALUES(?,?,?,?,?,?,1)",
  );
  for (const [index, item] of seedItems().entries()) {
    insert.run(id, item.id, item.kind, JSON.stringify(item), item.points?.length ?? 0, Date.now() + index);
  }
  sql.prepare("UPDATE rooms SET title='Мастерская', revision=1 WHERE id=?").run(id);
}
const worker =
  profile === "stream"
    ? await (
        await import("./worker-fixture.mjs")
      ).localWorker(
        {
          BOARD_PASSWORD_HASH: testEnv.BOARD_PASSWORD_HASH,
          BOARD_SESSION_SECRET: testEnv.BOARD_SESSION_SECRET,
        },
        id,
      )
    : null;
const sockets = [];
const attempts = [];
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
  channel: process.env.TRILK_BROWSER_CHANNEL || undefined,
  headless: true,
  args: ["--disable-background-networking"],
});
const errors = [],
  latency = [],
  http = 40;
// A long poll may still be running after the last tab has closed.
const pending = new Set();
async function track(request) {
  pending.add(request);
  try {
    return await request;
  } finally {
    pending.delete(request);
  }
}
const counter = { read: 0, parked: 0, changed: 0, bytes: 0 };
try {
  const testSignIn = profile === "login" || profile === "language";
  const boardUrl = "http://localhost/?syncMetrics=1&board=" + id;
  const ctx = await browser.newContext({
    locale: profile === "language" ? "en-US" : "ru-RU",
    viewport: { width: 1250, height: 840 },
    hasTouch: ["triangles","marks","fill","panels","windows"].includes(profile),
  });
  const pages = await Promise.all(
    [0, 1].map(async (index) => {
      let loggedOut = testSignIn;
      const p = await ctx.newPage();
      if (profile === "windows" && (index === 1 || process.platform !== "win32")) {
        await p.addInitScript((platform) => {
          Object.defineProperty(navigator, "platform", { value: platform });
          Object.defineProperty(navigator, "userAgentData", { value: undefined });
        }, index === 0 ? "Win32" : "MacIntel");
      }
      p.on("pageerror", (e) => {
        errors.push(e.message);
        console.error(e.message);
      });
      p.setDefaultTimeout(9000);
      await p.addInitScript(
        ({ profile }) => {
          window.syncLog = [];
          window.addEventListener("trilk:sync", (event) => window.syncLog.push(event.detail));
          const native = window.RTCPeerConnection;
          // Keep auto offline for CI. Only rtc uses the application's ICE servers.
          if (profile === "auto" && native) {
            window.RTCPeerConnection = class Local extends native {
              constructor() {
                super({ iceServers: [] });
              }
            };
          } else if (profile === "reconnect") {
            window.rtcAttempts = 0;
            window.RTCPeerConnection = class {
              constructor() {
                window.rtcAttempts++;
                throw new DOMException("Unavailable in this browser", "NotSupportedError");
              }
            };
          } else if (profile !== "rtc") {
            window.RTCPeerConnection = undefined;
          }
          const time = () => performance.timeOrigin + performance.now();
          window.events = { packet: [], live: [], base: [], rect: [] };
          window.addEventListener("pointerup", () => (window.released = time()), true);
          const prototype = CanvasRenderingContext2D.prototype,
            paint = prototype.stroke;
          prototype.stroke = function (...args) {
            const result = paint.apply(this, args);
            if (this.canvas.matches(".live-canvas")) {
              const i = +this.canvas.dataset.receivedInk;
              if (i) window.events.live[i - 1] ??= time();
            } else if (this.canvas.matches(".ink-canvas")) {
              const row = Math.round((this.getTransform().f / devicePixelRatio - 195) / 45);
              window.events.base[row] ??= time();
            }
            return result;
          };
          new MutationObserver((records) => {
            for (const r of records) {
              if (r.attributeName === "data-received-ink")
                window.events.packet[+r.target.dataset.receivedInk - 1] = time();
              if (r.type === "childList")
                for (const el of r.addedNodes)
                  if (el.matches?.(".board-shape.rectangle")) window.events.rect.push(time());
            }
          }).observe(document, {
            subtree: true,
            childList: true,
            attributes: true,
            attributeFilter: ["data-received-ink"],
          });
        },
        { index, profile },
      );
      if (worker)
        await p.routeWebSocket("**/events", async (route) => {
          const origin = "http://localhost";
          const r = await worker.mf.dispatchFetch(origin + "/api/board/" + id + "/events", {
            headers: { origin, cookie, Upgrade: "websocket" },
          });
          assert.equal(r.status, 101);
          const ws = r.webSocket;
          ws.accept();
          sockets.push(ws);
          ws.addEventListener("message", async (event) => {
            await sleep(http);
            if (!p.isClosed())
              route.send(typeof event.data === "string" ? event.data : Buffer.from(event.data));
          });
          route.onClose(() => ws.close(1000));
        });
      await p.route("**/*", async (r) => {
        const incoming = r.request(),
          url = new URL(incoming.url()),
          path = url.pathname;
        if (url.origin !== "http://localhost") return r.abort();
        if (path === "/")
          return r.fulfill({
            contentType: "text/html",
            body:
              '<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0}' +
              css +
              "</style><script>" +
              initialAppearanceScript() +
              '</script><div id="root"></div><script src="/client.js"></script>',
          });
        if (path === "/client.js") return r.fulfill({ contentType: "application/javascript", body: client });
        const room = testSignIn ? path.match(/^\/api\/board\/([a-f0-9]{32})$/)?.[1] ?? id : id;
        const base = "/api/board/" + room;
        const assetId = path.startsWith(base + "/assets/") ? path.slice(base.length + 8) : "";
        if (!["/api/access", "/api/rooms", base, base + "/stroke", base + "/assets"].includes(path) &&
            !/^[a-f0-9]{32}$/.test(assetId))
          return r.fulfill({ status: 404, body: "" });
        if (index === 0 && expireNext && path.endsWith("/stroke")) {
          expireNext = false;
          expired = true;
        }
        const request = new Request(url, {
          headers: { ...incoming.headers(), cookie: loggedOut || (expired && index === 0) ? "" : cookie },
          method: incoming.method(),
          body: incoming.postDataBuffer() || undefined,
        });
        await sleep(http);
        if (p.isClosed()) return;
        const payload =
          path === "/api/board/" + room && request.headers.get("content-type")?.startsWith("application/json")
            ? incoming.postDataJSON()
            : null;
        const read = index === 1 && payload?.op === "sync";
        if (read) {
          counter.read++;
          if (payload.wait) counter.parked++;
        }
        if (p.isClosed()) return;
        const response = await track(
          worker
            ? worker.mf.dispatchFetch(url.href, {
                headers: { ...incoming.headers(), cookie },
                method: incoming.method(),
                body: incoming.postDataBuffer() || undefined,
              })
            : path === "/api/access"
              ? access[request.method](request)
              : path === "/api/rooms" ? rooms.POST(request)
              : assetId ? asset.GET(request, {params:Promise.resolve({id:room,asset:assetId})})
              : path === base + "/assets" ? assets.POST(request, {params:Promise.resolve({id:room})})
              : (path.endsWith("/stroke") ? stroke : board).POST(request, {
                  params: Promise.resolve({ id:room }),
                }),
        );
        if (path === "/api/access" && request.method === "DELETE" && response.ok) loggedOut = true;
        if (path === "/api/access" && request.method === "POST" && response.ok) {
          cookie = response.headers.get("set-cookie").split(";")[0];
          loggedOut = false;
          expired = false;
        }
        const body = Buffer.from(await response.arrayBuffer());
        if (profile === "reconnect" && index === 0 && path.endsWith("/stroke") && response.ok) {
          attempts.push(JSON.parse(request.headers.get("x-board-command")).operationId);
          if (attempts.length === 1) return r.abort("connectionreset");
        }
        if (read) {
          counter.bytes += body.length;
          if (body[0] !== 123 || JSON.parse(body).items?.length || JSON.parse(body).patch) counter.changed++;
        }

        if (!response.ok && !((expired || loggedOut && path === "/api/access") && response.status === 401))
          errors.push([path, response.status, body.toString().slice(0, 100)]);
        await sleep(http);
        if (!p.isClosed())
          await r
            .fulfill({
              status: response.status,
              body,
              contentType: response.headers.get("content-type") || "application/json",
            })
            .catch(() => {});
      });
      // The tools test installs its own login routes before either tab joins the room.
      if (profile !== "tools") await p.goto(boardUrl);
      return p;
    }),
  );
  if (["media","stress","drafts"].includes(profile)) {
    const { check } = await import("./" + profile + "-browser.mjs");
    const renewSession = async () => {
      cookie = "trilk-access=" + (await createBoardSession(testEnv));
    };
    await check(pages, sql, id, renewSession);
    assert.deepEqual(errors, []);
  } else if (profile === "rtc") {
    await checkDirectInk(pages);
    assert.deepEqual(errors, []);
  } else if (profile === "language") {
    const { checkLanguage } = await import("./language-browser.mjs");
    await checkLanguage(pages, sql, id);
    assert.deepEqual(errors, []);
  } else if (profile === "login") {
    const { checkLogin } = await import("./login-browser.mjs");
    await checkLogin(pages,id);
    assert.deepEqual(errors, []);
  } else if (profile === "reconnect") {
    const { checkReconnect } = await import("./reconnect-browser.mjs");
    await checkReconnect(pages, sql, id, attempts);
    assert.deepEqual(errors, []);
  } else if (profile === "notes") {
    const { checkNoteLayout } = await import("./note-layout-browser.mjs");
    await checkNoteLayout(pages);
    assert.deepEqual(errors, []);
  } else if (profile === "recovery") {
    const {checkRecovery}=await import("./recovery-browser.mjs");
    await checkRecovery(pages,sql,id,()=>{expired=true;});
    assert.equal(errors.length,1);
    assert.deepEqual(errors[0].slice(0,2),["/api/board/"+id,409]);
    assert.match(errors[0][2],/Объект изменился/);
  } else if (profile === "editing") {
    const { checkEditing } = await import("./editing-browser.mjs");
    await checkEditing(pages, sql, id);
    assert.deepEqual(errors, []);
  } else if (profile === "tools") {
    const { checkTools } = await import("./tools-browser.mjs");
    await checkTools(pages, sql, id, boardUrl);
    assert.deepEqual(errors, []);
  } else if (profile === "reserve") {
    const [author, peer] = pages;
    const note = p => p.locator(".board-note").filter({hasText:"Старый стикер"});
    const resize = async (p, value) => {
      await p.locator(".board-settings").click();
      const slider = p.locator("#ink-limit");
      await slider.press("Home");
      if (value === 3000) await slider.press("ArrowRight");
      await p.getByRole("button",{name:"Сохранить лимит"}).click();
    };
    for (const p of pages) await note(p).waitFor();
    await resize(author,2000);
    for (const p of pages) await note(p).waitFor({state:"detached"});
    await peer.reload();
    await peer.getByText("Всё сохранено",{exact:true}).waitFor();
    assert.equal(await note(peer).count(),0);
    await peer.locator(".board-settings").click();
    assert.equal(await peer.locator("progress").last().getAttribute("value"),String("Старый стикер".length));
    await peer.keyboard.press("Escape");
    await resize(peer,3000);
    for (const p of pages) await note(p).waitFor();
    assert.deepEqual(errors, []);
    console.log("PASS hidden reserve, reload, two clients, recovery by increasing the limit");
  } else if (profile === "windows") {

    const { checkWindows } = await import("./windows-browser.mjs");
    await checkWindows(pages, sql, id);
    assert.deepEqual(errors, []);
  } else if (profile === "themes") {
    const { checkThemes } = await import("./theme-browser.mjs");
    await checkThemes(pages, sql, id);
    assert.deepEqual(errors, []);
  } else if (profile === "triangles") {
    const { checkTriangles } = await import("./triangle-browser.mjs");
    await checkTriangles(pages);
    assert.deepEqual(errors, []);
  } else if (profile === "fill") {
    const { checkFill } = await import("./fill-browser.mjs");
    await checkFill(pages, sql, id);
    assert.deepEqual(errors, []);
  } else if (profile === "equality") {
    const { checkEquality } = await import("./equality-browser.mjs");
    await checkEquality(pages);
    assert.deepEqual(errors, []);
  } else if (profile === "panels") {
    const { checkPanels } = await import("./panels-browser.mjs");
    await checkPanels(pages);
    assert.deepEqual(errors, []);
  } else if (profile === "marks") {
    const { checkMarks } = await import("./marks-browser.mjs");
    await checkMarks(pages, sql, id);
    assert.deepEqual(errors, []);
  } else await checkSync(pages);
} finally {
  await browser.close();
  await Promise.allSettled(pending);
  sql.close();
  await worker?.mf.dispose();
}

async function checkDirectInk(pages) {
  try {
    await Promise.all(pages.map((page) =>
      page.locator('main[data-realtime-peers="1"]').waitFor({ timeout: 15000 })));
  } catch (error) {
    if (error.name !== "TimeoutError") throw error;
    throw new Error("No WebRTC channel opened in 15 s. Check browser WebRTC support and STUN connectivity.", { cause: error });
  }
  for (const [side, sender] of pages.entries()) {
    const receiver = pages[1 - side];
    await sender.keyboard.press("p");
    await sender.locator(".tool-pen").waitFor();
    for (let i = 0; i < 3; i++) {
      // Hold the write until the other tab receives this exact stroke over WebRTC.
      const gate = Promise.withResolvers();
      await sender.route("**/stroke", async (route) => {
        await gate.promise;
        await route.fallback();
      }, { times: 1 });
      const y = 250 + 60 * i;
      let operationId;
      try {
        const x = 330 + 260 * side;
        await sender.mouse.move(x, y);
        await sender.mouse.down();
        await sender.mouse.move(x + 145, y + 25, { steps: 8 });
        const [request] = await Promise.all([sender.waitForRequest("**/stroke"), sender.mouse.up()]);
        operationId = JSON.parse(await request.headerValue("x-board-command")).operationId;
        assert.ok(operationId);
        await receiver.waitForFunction((id) => window.syncLog.some((e) =>
          e.operationId === id && e.stage === "preview" && e.transport === "rtc"), operationId, { timeout: 4500 });
      } finally {
        gate.resolve();
      }
      await Promise.all([
        sender.waitForFunction((id) => window.syncLog.some((e) =>
          e.operationId === id && e.stage === "accepted"), operationId),
        receiver.waitForFunction((id) => window.syncLog.some((e) =>
          e.operationId === id && e.stage === "applied"), operationId),
      ]);
    }
  }
  console.log("PASS WebRTC · 3 strokes each way before HTTP writes, all saved and applied");
}

async function checkSync(pages) {
  const [author, receiver] = pages;
  await sleep(7600);
  const hasPeer = () =>
    Promise.all(pages.map((p) => p.evaluate(() => document.querySelector("main")?.dataset.realtimePeers)));
  const peers = await hasPeer();
  const direct = peers.join() === "1,1";
  console.error("peer counts", peers);
  assert.ok(direct || peers.join() === "0,0");
  await receiver.evaluate(() => {
    window.events = { packet: [], live: [], base: [], rect: [] };
  });
  Object.keys(counter).forEach((k) => (counter[k] = 0));
  const keys = direct ? ["packet", "live", "base"] : ["base"];
  for (let i = 0; i < 10; i++) {
    for (const kind of ["pen", "rect"]) {
      await author.keyboard.press(kind === "pen" ? "p" : "r");
      await author.waitForSelector(".tool-" + kind);
      const x = kind === "pen" ? 330 : 660,
        y = 195 + i * 45;
      await author.mouse.move(x, y);
      await author.mouse.down();
      await author.mouse.move(x + 72, y + 25, { steps: 4 });
      await author.mouse.move(x + 145, y + 12, { steps: 4 });
      if (profile !== "auto") await sleep((i * 311 + (kind === "pen" ? 0 : 233)) % 601);
      await author.mouse.up();
      assert.deepEqual(await hasPeer(), peers);
      const released = await author.evaluate(() => window.released);
      assert.ok(Number.isFinite(released));
      await receiver.waitForFunction(
        ([kind, i]) => window.events[kind === "pen" ? "base" : "rect"][i] > 0,
        [kind, i],
      );
      const marks = await receiver.evaluate(
        (i) => Object.fromEntries(Object.entries(window.events).map(([k, a]) => [k, a[i]])),
        i,
      );
      if (kind === "pen")
        latency.push(Object.fromEntries(keys.map((k) => [k, +((marks[k] || 0) - released).toFixed(2)])));
      else latency[i].rect = +(marks.rect - released).toFixed(2);
    }
  }
  if (worker) {
    assert.equal(sockets.length, 2);
    const count = await worker.db
      .prepare("SELECT count(*) AS n FROM items WHERE room=? AND deleted=0")
      .bind(id)
      .first();
    assert.equal(count.n, 20);
  } else
    assert.equal(sql.prepare("SELECT count(*) AS n FROM items WHERE room=? AND deleted=0").get(id).n, 20);
  assert.deepEqual(errors, []);
  console.error(latency);
  const stats = {};
  for (const k of [...keys, "rect"]) {
    const values = latency.map((v) => v[k]).sort((a, b) => a - b);
    assert.ok(values[0] >= 0);
    stats[k] = { p50: values[4], p95: values[9] };
  }
  const values = latency.flatMap((v) => [v.base, v.rect]).sort((a, b) => a - b);
  stats.combined = { p50: values[9], p95: values[18] };
  await receiver.waitForFunction(() => window.syncLog.some((e) => e.stage === "frame"));
  const logs = await Promise.all(pages.map((p) => p.evaluate(() => window.syncLog)));
  const received = new Set(logs[1].filter((e) => e.stage === "applied").map((e) => e.operationId));
  assert.equal(logs[0].filter((e) => e.stage === "queued" && received.has(e.operationId)).length, 20);
  if (worker) assert.ok(logs[1].some((e) => e.transport === "ws"));
  const measured = { ...counter };
  if (profile === "poll") {
    // Reauthenticate with a new cookie after the client has persisted a stroke.
    const savedRows = () =>
      author.evaluate(
        () =>
          new Promise((resolve, reject) => {
            const open = indexedDB.open("trilk-board-outbox");
            open.onerror = () => reject(open.error);
            open.onsuccess = () => {
              const req = open.result.transaction("writes").objectStore("writes").getAll();
              req.onsuccess = () => resolve(req.result.length);
              req.onerror = () => reject(req.error);
              open.result.close();
            };
          }),
      );
    await author.keyboard.press("p");
    await author.waitForSelector(".tool-pen");
    expireNext = true;
    await author.mouse.move(350, 680);
    await author.mouse.down();
    await author.mouse.move(480, 715, { steps: 10 });
    await author.mouse.up();
    await author.waitForSelector("#board-password");
    assert.equal(await savedRows(), 1);
    const dialogs = [];
    author.on("dialog", async (dialog) => {
      dialogs.push(dialog.message());
      await dialog.accept();
    });
    await author.fill("#board-password", "123456");
    await author.click(".access-submit");
    await author.waitForSelector(".tool-pen");
    for (let n = 0; n < 100 && (await savedRows()); n++) await sleep(50);
    assert.ok(
      dialogs.some((m) => m.includes("Восстановить")),
      JSON.stringify(dialogs),
    );
    assert.equal(await savedRows(), 0);
    assert.equal(sql.prepare("SELECT count(*) AS n FROM items WHERE room=? AND deleted=0").get(id).n, 21);
    await receiver.waitForFunction(() => window.events.base[11] > 0);
    assert.deepEqual(errors, []);
    console.error("PASS · 401, IndexedDB, re-login, one replay, received by second tab");
  }
  console.log(
    JSON.stringify(
      {
        version: browser.version(),
        httpDelayEachWay: http,
        profile,
        counter: measured,
        rtc:
          profile !== "auto"
            ? "disabled"
            : direct
              ? "local native, no STUN"
              : "HTTP fallback (local candidates only, no STUN)",
        n: 10,
        stats,
        latency,
      },
      null,
      2,
    ),
  );
}
