import { readFileSync } from "node:fs";
import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig, type Plugin } from "vite";
import vinext from "vinext";
import { database, images } from "./config/bindings.json";

const events = process.env.TRILK_ROOM_EVENTS !== "off";
const sourceOverride = process.env.TRILK_SOURCE_URL;
const source = sourceOverride ? new URL(sourceOverride) : null;
if (source && (!["https:", "http:"].includes(source.protocol) || source.username || source.password)) {
  throw new Error("Use a public HTTP(S) address for TRILK_SOURCE_URL.");
}

// Serve the same license texts in development and in the client build.
function licenses(): Plugin {
  const files = new Map([
    ["/LICENSE.txt", "LICENSE"],
    ["/THIRD_PARTY_NOTICES.txt", "THIRD_PARTY_NOTICES.txt"],
  ]);
  return {
    name: "trilk-license-files",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = (req.url ?? "").split("?")[0];
        const path = files.get(url);
        if (!path || (req.method !== "GET" && req.method !== "HEAD")) return next();
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        res.end(readFileSync(path));
      });
    },
    generateBundle() {
      if (this.environment.name !== "client") return;
      for (const [route, path] of files) {
        this.emitFile({ type: "asset", fileName: route.slice(1), source: readFileSync(path) });
      }
    },
  };
}

export default defineConfig({
  define: { TRILK_SOURCE_URL: JSON.stringify(source?.href ?? "") },
  server: {
    watch:
      process.env.TRILK_WATCH_POLLING === "1"
        ? { usePolling: true, useFsEvents: false }
        : undefined,
  },
  environments: {
    client: {
      build: {
        rolldownOptions: {
          output: {
            codeSplitting: { groups: [{ name: "text-editor", test: /node_modules[\\/]prosemirror-/ }] },
          },
        },
      },
    },
  },
  plugins: [
    licenses(),
    vinext(),
    cloudflare({
      inspectorPort: false,
      viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] },
      config: {
        name: "trilk-board",
        main: "./worker/index.ts",
        compatibility_date: "2026-05-15",
        compatibility_flags: ["nodejs_compat"],
        d1_databases: [database],
        r2_buckets: [images],
        durable_objects: events
          ? { bindings: [{ name: "ROOM_EVENTS", class_name: "RoomEvents" }] }
          : undefined,
        migrations: events ? [{ tag: "trilk-events-v1", new_sqlite_classes: ["RoomEvents"] }] : undefined,
      },
    }),
  ],
});
