# Testing

**English** · [Русский](testing.ru.md) · [Project overview](../README.md)

Use Node.js 24 and run `npm ci` from the project root. The tests create temporary rooms.

In a Git checkout, `npm run check:source` compares the Git index with the file list used by the launcher and the clean-install test. CI also runs this check.

## Board logic and server

```sh
npm run typecheck
npm run lint
npm test
npm run test:server
```

`npm test` covers board tools, rendering, edit history, synchronization and English translations of interface labels and error messages. To run a single scenario, specify its path, for example `node --test tests/linked-constructions.mjs`.

`npm run test:server` runs the API handlers against an in-memory SQLite database and a mock R2 store. The message `Board storage failed fixture rollback` is expected during the transaction rollback test.

## Build and launch

```sh
npm run build
npm run test:worker
npm run test:launcher
```

- `test:worker` checks D1 and WebSocket behavior in Miniflare. If the room event channel is disabled, set `TRILK_ROOM_EVENTS=on` before building.
- `test:launcher` installs the project in a separate folder, checks sign-in and verifies that data survives a restart. It runs `Start Trilk.command` on macOS and `Start Trilk.bat` on Windows. Installing dependencies may require internet access.

## Browser tests

Install Chromium with `npx playwright install chromium` or set `CHROME_PATH` to the Chrome executable. The tests start the board automatically.

Run `npm run test:extended` to check board logic, the API, drafts, images and behavior under load. To test automatic transport selection, WebSocket, HTTP and reconnection, build with `TRILK_ROOM_EVENTS=on` and run `npm run test:sync`.

| Scenario | Command |
| --- | --- |
| Sign-in, invitations, room creation, sign-out and language switching | `npm run test:login` |
| Text selection and formatting, sticky note colors, resizing, undo and concurrent board clearing | `npm run test:editing` |
| Recovery after reload, cancellation, sticky note conflicts, menu dismissal and construction reset | `node tests/sync-browser.mjs . recovery` |
| Tool panels and export | `npm run test:panels` |
| Editing triangles and linked constructions | `npm run test:triangles` |
| Equality marks on the canvas and in PNG files | `npm run test:marks` |
| Filling individual regions | `npm run test:fill` |
| Board themes and exported colors | `npm run test:themes` |
| Pen, touch and keyboard shortcuts | `npm run test:windows` |
| Images and PNG export | `npm run test:media` |
| Scrolling during concurrent edits | `npm run test:stress` |
| Restoring drafts and displaying strokes in both tabs after a reload | `npm run test:drafts` |
| Direct WebRTC delivery in both directions | `npm run test:rtc` |
| HTTP synchronization and signing in again | `npm run test:browser` |
| Lost server responses and retries | `npm run test:reconnect` |
| Restoring objects from the reserve | `node tests/sync-browser.mjs . reserve` |
| Invitations and tool settings | `node tests/sync-browser.mjs . tools` |

To run only the language test, use `node tests/sync-browser.mjs . language`. It starts with an English browser, switches languages at sign-in and in Settings, checks that the choice survives a reload and verifies that the board retains its content. It also checks both source links and verifies that the board menu leaves the toolbar accessible at widths from 320 to 1680 pixels.

## Synchronization diagnostics

Run `npm run test:rtc` separately to verify WebRTC with the board’s default settings. The browser contacts Cloudflare’s STUN server. The test holds each HTTP write until the other tab receives the matching stroke over WebRTC, then checks that the server saves it and the other tab applies the update. It tests three strokes in each direction and fails if the direct channel does not open.

To measure latency, run `node tests/sync-browser.mjs . poll` for HTTP. Replace `poll` with `stream` for WebSocket or `auto` for automatic selection. The `auto` scenario disables external STUN servers so it can run offline in CI. The `rtc` field reports whether the tabs connected locally or fell back to HTTP. Both outcomes are valid in this scenario.

`stats.combined` aggregates measurements for 10 strokes and 10 rectangles. The test measures the time from pointer release until the object appears in a second tab. For HTTP, it adds 40 ms of latency in each direction.

To inspect an open room, append `&syncMetrics=1` to a URL that already contains the `board` parameter. Match `trilk:sync` events on `window` by `operationId`.

| Interval | Measurement |
| --- | --- |
| `queued` → `send` | Time in the queue and request preparation |
| `send` → `accepted` | Transmission and server acknowledgment |
| `applied` → `frame` | Time until the next frame on the receiving client |

[GitHub Actions](../.github/workflows/ci.yml) runs the checks on Linux and Windows on pushes and pull requests. On Windows, it also tests input in Microsoft Edge.
