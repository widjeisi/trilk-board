import { readSnapshot, snapshotQueries, syncResponse } from "../lib/sync-snapshot";
import { accessCookieName, requireBoardAccess } from "../lib/board-access";
import { roomHub } from "../lib/room-events";

export async function connectRoom(request: Request, env: Cloudflare.Env, room: string) {
  if (!env.ROOM_EVENTS) return new Response(null, { status: 404 });
  if (
    request.method !== "GET" ||
    request.headers.get("Upgrade")?.toLowerCase() !== "websocket" ||
    request.headers.get("Origin") !== new URL(request.url).origin
  )
    return new Response(null, { status: 403 });
  const denied = await requireBoardAccess(request, env);
  if (denied) return denied;
  const name = accessCookieName(request) + "=";
  const token = request.headers
    .get("Cookie")!
    .split(";")
    .map((s) => s.trim())
    .find((s) => s.startsWith(name))!
    .slice(name.length);
  const until = Math.min(Date.now() + 300000, Number(token.split(".")[1]) * 1000);
  return roomHub(env.ROOM_EVENTS, room).fetch("https://room/listen", {
    headers: { Upgrade: "websocket", "X-Expires": String(until) },
  });
}

// Only the authenticated Worker can call /publish. Socket clients never write
// to the document. Each broadcast is reconstructed from a committed D1 snapshot.
export class RoomEvents {
  private state: DurableObjectState;
  private env: Cloudflare.Env;
  constructor(state: DurableObjectState, env: Cloudflare.Env) {
    this.state = state;
    this.env = env;
  }
  async fetch(request: Request) {
    if (request.headers.get("Upgrade") === "websocket") {
      const pair = new WebSocketPair();
      this.state.acceptWebSocket(pair[1]);
      pair[1].serializeAttachment({ until: Number(request.headers.get("X-Expires")) });
      return new Response(null, { status: 101, webSocket: pair[0] });
    }
    if (request.method !== "POST" || new URL(request.url).pathname !== "/publish")
      return new Response(null, { status: 404 });
    const clients = this.state.getWebSockets();
    if (clients.length) {
      const { room, revision, generation } = (await request.json()) as {
        room: string;
        revision: number;
        generation?: number;
      };
      const db = this.env.DB!;
      const base = revision - 1;
      const snapshot = readSnapshot(await db.batch(snapshotQueries(db, room, base, 4, generation)), base);
      const message = await syncResponse({ ...snapshot, base }, true).arrayBuffer();
      const data = message.byteLength > 1500000 || snapshot.full ? JSON.stringify({ revision }) : message;
      for (const client of clients) {
        try {
          if (client.deserializeAttachment()?.until > Date.now()) client.send(data);
          else client.close(1000, "renew");
        } catch {
          /* disconnected client resumes from its own cursor */
        }
      }
    }
    return new Response(null, { status: 204 });
  }
  webSocketMessage(socket: WebSocket) {
    socket.close(1008, "read only");
  }
  webSocketClose(socket: WebSocket) {
    socket.close(1000);
  }
}
