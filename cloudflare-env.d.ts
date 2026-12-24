declare namespace Cloudflare {
  interface Env {
    BOARD_PASSWORD_HASH?: string;
    BOARD_SESSION_SECRET?: string;
    ROOM_EVENTS?: DurableObjectNamespace;
    BUCKET?: R2Bucket;
    DB?: D1Database;
  }
}
