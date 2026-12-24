# Trilk technical overview

**English** · [Русский](TECHNICAL_DESCRIPTION.ru.md) · [PDF](docs/technical-description.pdf) · [Project overview](README.md)

## Architecture

The React and TypeScript client renders the board and sends changes to a Cloudflare Worker. The Worker stores board objects in D1 and image files in R2. Each room has its own revision sequence.

Camera controls live in `app/use-board-camera.ts`. The gesture handlers in `app/use-board-gestures.ts` translate pointer events into board commands. The history module in `app/use-board-history.ts` handles edits, undo and redo.

```mermaid
flowchart TB
  A["Author’s browser"] <-->|WebRTC| B["Participant’s browser"]
  A <-->|HTTP| W[Cloudflare Worker]
  B <-->|HTTP| W
  W <--> D[(D1)]
  W <--> R[(R2)]
  W --> E[RoomEvents]
  E -->|WebSocket| B
```

### Opening a room

1. The client checks the session with `GET /api/access`. If needed, `app/page.tsx` displays the sign-in form.
2. The controller in `app/use-board.ts` reads the `board` parameter from the URL. If it is missing, the controller looks up the most recent room in `localStorage` or creates a new one.
3. The client loads a board snapshot, checks for local drafts and starts fetching changes from the last confirmed revision.

### Interface language

`lib/language.ts` reads the saved choice from `trilk-ui-language` in `localStorage`. Without a saved preference, Russian browsers use Russian and all others use English. The picker in `app/language.tsx` updates the current tab without reloading the board.

### Transports

| Transport | Purpose |
| --- | --- |
| HTTP | Submit commands, request a snapshot and fetch missed changes. |
| WebSocket | Broadcast confirmed changes through `RoomEvents`. |
| WebRTC | Send data directly between browsers. A participant can see a stroke before the server responds. |

The server acknowledges a write after the D1 transaction commits. If the direct connection drops, the client continues to synchronize over HTTP.

## Document model

The `BoardItem` type in `lib/board.ts` describes a single board object. Its `id` identifies it within the room and its `kind` determines which fields it carries. The server validates those fields in `lib/clean-board-item.ts` before writing.

| Object type | Data |
| --- | --- |
| `stroke` | Points, brush, width, color and smoothing settings. |
| `text`, `note` | Content, dimensions and styling. |
| `rect`, `ellipse`, `arrow` | Position and dimensions of a basic shape or arrow. |
| `geometry` | Construction type, reference points and links to source objects. |
| `fill`, `image` | Contours and opacity for a fill, or an `assetId` reference to an image file. |

### Text and sticky notes

The inline editor uses ProseMirror. The board stores plain text in `text`. When formatting varies within a block, each entry in `runs` contains the exclusive end offset in UTF-16 code units and a bitmask for bold (1), italic (2) and underline (4). The board and PNG export share the line layout in `lib/note-layout.ts`.

### Rendering

The client draws the active stroke on a separate Canvas layer. When the gesture ends, `lib/ink-renderer.ts` updates the affected area of the main layer. Panning or zooming redraws the entire layer. The client renders shapes, labels and images with SVG and HTML.

### Geometry

A median references a triangle and one of its vertices. When the triangle changes, `lib/geometry.ts` recalculates the midpoint of the opposite side. The module `lib/construction-marks.ts` compares lengths and angles before rounding the displayed values.

The server checks object references and rejects circular dependencies. Deleting a source object removes its dependent constructions in the same transaction.

### Writing modes

The browser uses `lib/shape-recognition.ts` to straighten lines and fit closed shapes. A single undo restores all the original strokes of a shape. In calligraphy mode, `lib/calligraphy.ts` calculates line width from the direction of the pen.

## Data storage

The D1 schema is in `db/schema.ts` and the migrations in `drizzle/`. The server writes object changes and updates the room revision in one transaction.

| Table | Contents |
| --- | --- |
| `rooms` | Room title, buffer limit, generation, current revision and the earliest available revision, `min_revision`. |
| `items` | Object data, version, creation time, size and deletion status. The key combines the room and object IDs. |
| `board_operations` | Command ID, request fingerprint, revision and movement parameters. |
| `assets` | R2 file metadata, upload status and the time the last reference was removed. |
| `presence`, `signals` | Participant information and messages used to establish WebRTC connections. |
| `access_attempts` | Sign-in attempt counters. |

### Buffer and reserve

A room holds up to 800 active objects. The buffer defaults to 40,000 units and can range from 2,000 to 100,000. Each stroke point or text character costs one unit. An empty label costs one unit and any other object costs 50.

When the buffer fills up, `lib/ink-buffer.ts` selects the oldest objects by creation time. Linked constructions move out of view with their source objects. The newest stroke stays intact.

The reserve (`deleted=2`) holds 3,000 units. Raising the limit or sending `settings` with `restoreReserve: true` at the current limit restores the most recently hidden objects that fit with their dependencies. Overflow permanently removes the oldest entries. The `clear` command empties the reserve too.

### Images

The client accepts up to 20 PNG, JPEG and WebP files up to 32 MiB and resizes large images before upload. The server accepts up to 8 MiB per file. Each room can store up to 200 files totaling at most 128 MiB. On each upload, the server removes files that have had no references for more than 24 hours.

## Synchronization

Protocol version 4 tracks object state and room state separately. The module `lib/board-document.ts` keeps confirmed data separate from local edits.

| Field | Meaning |
| --- | --- |
| `commit` | ID of the most recent change to an object, including a local edit. |
| `version` | Revision in which the server last changed the object. |
| `operationId` | ID of a single command. Retries reuse this ID. |
| `revision` | Sequence number of a confirmed change in the room. |
| `generation` | Room generation. Clearing the board changes this value. |

### Writing a command

1. The queue in `lib/mutation-queue.ts` sends up to four independent commands in parallel. Changes to the same object run in sequence.
2. The server checks the room generation and the object states in `expected`. For a clear command it also checks `expectedRevision`. On conflict, the server returns HTTP 409 and the client requests the latest data.
3. The server records the result in `board_operations`. If the client retries the same command within 24 hours, the server returns the original revision. Reusing the ID with different content causes a conflict.

### Receiving changes

The client sends its last known revision in `cursor`. The server returns changed objects and deletion markers. If the only missed commands are up to 32 moves in the same generation, the server can return the displacements in `patch`.

The client receives a full snapshot when the generation changes or the cursor falls outside the available history. After purging deletion markers, the server updates `min_revision`.

### Drafts

While the editor is active, `lib/board-drafts.ts` saves changed text locally at 250 ms intervals. Each draft belongs to one board and session. After a reload, board clear or session timeout, recovery is manual. Escape discards the current edit. Confirming it replaces the draft with a queued command in one IndexedDB transaction.

Before sending a command, `lib/board-outbox.ts` tries to store it in IndexedDB and removes it after acknowledgment. Only commands from the current generation less than 12 hours old qualify for retry. Conflicting edits need review. If local storage fails, closing the tab can lose unconfirmed changes.

## Room API

A board URL has the form `/?board=<id>`, where `id` contains 32 hexadecimal characters. In the table, `B` stands for `/api/board/<id>`. HTTP handlers are in `app/api/` and the WebSocket entry point is `worker/index.ts`.

| Method and path | Action |
| --- | --- |
| `GET /api/access` | Check the session. On the same path, `POST` signs in and `DELETE` ends the session. |
| `POST /api/rooms` | Create a room. `X-Trilk-Language: en` sets an English title and sample content. The default is Russian. HTTP 201 returns the room ID. |
| `POST B` | Fetch changes (`sync`), update presence (`live`) or submit a write command. |
| `POST B/stroke` | Save one stroke. The `X-Board-Command` header carries the operation, generation and expected state. |
| `GET B/events` | Open a WebSocket for room events. |
| `POST B/assets` | Upload an image. Retrieve it with `GET B/assets/<asset>`. |

### Commands and formats

The `op` field selects the action. The commands `put`, `delete`, `batch` and `move` modify objects. The commands `title` and `settings` change the room title and buffer limit, respectively. Use `clear` to empty the room.

The main endpoint accepts JSON up to 1 MiB and `application/x-trilk-v4` binary payloads up to 16 MiB. Individual strokes use `application/x-trilk-stroke`. One stroke can contain up to 16,384 points.

### Errors

| HTTP status | Cause |
| --- | --- |
| `400`, `413` | Invalid data or an oversized request. |
| `401`, `403` | No valid session or a request from a disallowed origin. |
| `409` | State conflict, duplicate ID with different content or a limit violation. |
| `429`, `503` | Rate limit exceeded or service unavailable. |

## Moving a sticky note

In a room at generation 2 and revision 41, sticky note `note-7` is at (100, 60). Its last change was `edit-17`. The client moves it 24 units to the right and 8 units up.

### Request

The client sends the command to `POST /api/board/<id>`. The `expected` field describes the note before the move.

```json
{
  "op": "move",
  "operationId": "move-42",
  "generation": 2,
  "dx": 24,
  "dy": -8,
  "expected": [
    {"id": "note-7", "exists": true, "commit": "edit-17"}
  ]
}
```

### Server response

If no other changes intervene, the server stores the coordinates (124, 52), sets `commit` to `move-42` and returns the new revision.

```json
{"ok": true, "duplicate": false, "revision": 42}
```

### What another participant receives

A client with `cursor=41` and `generation=2` receives one move in `patch`.

```json
{
  "base": 41,
  "generation": 2,
  "moves": [
    {"operationId": "move-42", "dx": 24, "dy": -8, "ids": ["note-7"]}
  ]
}
```

While the operation record exists, retrying the original command returns `duplicate=true` and revision 42. A new command with a stale `commit` returns HTTP 409.

## Deployment

A shared server requires Cloudflare Workers, a D1 database and an R2 bucket. The build uses Vite and vinext. Resource bindings are defined in `vite.config.ts` and `config/bindings.json`. Local settings live in `wrangler.local.jsonc`. The source link opens the Trilk repository on GitHub. To change the source link, set `TRILK_SOURCE_URL` before building.

### Resources and secrets

| Variable or binding | Value |
| --- | --- |
| `DB` | D1 database with the migrations from `drizzle/`. |
| `BUCKET` | R2 bucket for images. |
| `ROOM_EVENTS` | Optional binding to the `RoomEvents` Durable Object class for WebSocket support. |
| `BOARD_PASSWORD_HASH` | Shared password hash in the format `v1:100000:<salt>:<hash>`. The 16-byte salt and 32-byte PBKDF2-SHA256 result both use lowercase hexadecimal. |
| `BOARD_SESSION_SECRET` | Random session signing key at least 32 characters long. |

Set both secrets in the Worker environment. Use separate values for local development and production. See `scripts/local-access.mjs` for an example of how to generate them.

### Updating a deployment

1. Take consistent backups of D1 and R2. Apply the migrations from `drizzle/` in order. Migration `0007` changes a limit of 20,000 to 40,000, including in rooms where someone set it manually.
2. For WebSocket support, set `TRILK_ROOM_EVENTS=on` before building and include the `RoomEvents` class migration from `vite.config.ts`. To run without Durable Objects, set `TRILK_ROOM_EVENTS=off`.
3. Run `npm run build` and deploy the Worker with the configured bindings. Reload open tabs and check that changes persist in a second session.

### Access

Anyone with the shared password can edit and clear any room whose URL they know. Sessions last seven days. Changing the password hash or signing key invalidates existing sessions. Each address can make up to 20 sign-in attempts in 15 minutes.
