import app from "vinext/server/fetch-handler";
import { connectRoom } from "./room-events";

export { RoomEvents } from "./room-events";

const eventsPath = /^\/api\/board\/([a-f0-9]{32})\/events$/;

export default {
  async fetch(request: Request, env: Cloudflare.Env, context: ExecutionContext) {
    const match = eventsPath.exec(new URL(request.url).pathname);
    if (match) return connectRoom(request, env, match[1]);

    const page = await app.fetch(request, env, context);
    const response = new Response(page.body, page);
    response.headers.set("X-Content-Type-Options", "nosniff");
    response.headers.set("Referrer-Policy", "no-referrer");
    return response;
  },
} satisfies ExportedHandler<Cloudflare.Env>;
