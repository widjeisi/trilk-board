type AccessConfig = { BOARD_PASSWORD_HASH?: string; BOARD_SESSION_SECRET?: string };
const encoder = new TextEncoder(),
  SESSION_SECONDS = 7 * 86400;
const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
const unhex = (text: string) => Uint8Array.from(text.match(/../g) || [], (v) => parseInt(v, 16));
const keys = new Map<string, Promise<CryptoKey>>();
function signingKey(secret: string) {
  let key = keys.get(secret);
  if (!key) {
    if (keys.size >= 2) keys.delete(keys.keys().next().value!);
    key = crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
      "sign",
      "verify",
    ]);
    keys.set(secret, key);
  }
  return key;
}
function passwordParts(config: AccessConfig) {
  const match = config.BOARD_PASSWORD_HASH?.match(/^v1:(100000):([0-9a-f]{32}):([0-9a-f]{64})$/);
  return match ? { iterations: Number(match[1]), salt: unhex(match[2]), hash: unhex(match[3]) } : null;
}
export function accessConfigured(config: AccessConfig) {
  return (
    !!passwordParts(config) &&
    typeof config.BOARD_SESSION_SECRET === "string" &&
    config.BOARD_SESSION_SECRET.length >= 32
  );
}
export function accessCookieName(request: Request) {
  return new URL(request.url).protocol === "https:" ? "__Host-trilk-access" : "trilk-access";
}
export async function verifyBoardPassword(password: string, config: AccessConfig) {
  const parts = passwordParts(config);
  if (!parts || !accessConfigured(config) || typeof password !== "string" || password.length > 128)
    return false;
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), { name: "PBKDF2" }, false, [
      "deriveBits",
    ]),
    derived = new Uint8Array(
      await crypto.subtle.deriveBits(
        { name: "PBKDF2", hash: "SHA-256", salt: parts.salt, iterations: parts.iterations },
        key,
        256,
      ),
    );
  let mismatch = 0;
  for (let n = 0; n < derived.length; n++) mismatch |= derived[n] ^ parts.hash[n];
  return mismatch === 0;
}
const message = (token: string, config: AccessConfig) =>
  encoder.encode("trilk-board-access|" + config.BOARD_PASSWORD_HASH + "|" + token);
export async function createBoardSession(config: AccessConfig, now = Date.now()) {
  if (!accessConfigured(config)) throw Error("Access configuration missing");
  const token =
      "v1." +
      (Math.floor(now / 1000) + SESSION_SECONDS) +
      "." +
      hex(crypto.getRandomValues(new Uint8Array(16))),
    signature = await crypto.subtle.sign(
      "HMAC",
      await signingKey(config.BOARD_SESSION_SECRET!),
      message(token, config),
    );
  return token + "." + hex(new Uint8Array(signature));
}
export async function verifyBoardSession(token: string, config: AccessConfig, now = Date.now()) {
  if (!accessConfigured(config) || typeof token !== "string" || token.length > 180) return false;
  const match = token.match(/^(v1\.(\d{1,12})\.[0-9a-f]{32})\.([0-9a-f]{64})$/);
  if (!match) return false;
  const expiry = Number(match[2]),
    seconds = Math.floor(now / 1000);
  if (!Number.isSafeInteger(expiry) || expiry <= seconds || expiry > seconds + SESSION_SECONDS + 60)
    return false;
  return crypto.subtle.verify(
    "HMAC",
    await signingKey(config.BOARD_SESSION_SECRET!),
    unhex(match[3]),
    message(match[1], config),
  );
}
export async function hasBoardAccess(request: Request, config: AccessConfig) {
  const name = accessCookieName(request),
    cookie = request.headers
      .get("cookie")
      ?.split(";")
      .map((part) => part.trim())
      .find((part) => part.startsWith(name + "="));
  return cookie ? verifyBoardSession(cookie.slice(name.length + 1), config) : false;
}
export function boardSessionCookie(request: Request, token: string, clear = false) {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `${accessCookieName(request)}=${clear ? "" : token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${clear ? 0 : SESSION_SECONDS}${secure}`;
}
export async function requireBoardAccess(request: Request, config: AccessConfig) {
  if (!accessConfigured(config))
    return Response.json(
      { error: "Доступ к доске временно не настроен" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  if (await hasBoardAccess(request, config)) return null;
  return Response.json(
    { error: "Введите пароль доски", code: "BOARD_PASSWORD_REQUIRED" },
    { status: 401, headers: { "Cache-Control": "no-store" } },
  );
}
export function allowedAccessOrigin(request: Request) {
  return !request.headers.get("origin") || request.headers.get("origin") === new URL(request.url).origin;
}
export async function accessAttemptKey(request: Request, config: AccessConfig) {
  const ip = request.headers.get("CF-Connecting-IP") || "local-preview",
    signature = await crypto.subtle.sign(
      "HMAC",
      await signingKey(config.BOARD_SESSION_SECRET!),
      encoder.encode("access-attempt|" + ip),
    );
  return hex(new Uint8Array(signature)).slice(0, 32);
}

/** Opaque namespace for browser drafts. Never expose the session cookie to the UI. */
export async function boardDraftScope(request: Request) {
  const name = accessCookieName(request);
  const session = request.headers
    .get("cookie")
    ?.split(";")
    .map((s) => s.trim())
    .find((s) => s.startsWith(name + "="));
  if (!session) return "";
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode("trilk-drafts|" + session))));
}
// A tab may request access to its old local queue only after authenticating
// again for the same room and with the same credential version.
export async function draftTicket(room: string, scope: string, config: AccessConfig) {
  const value = scope + "." + (Date.now() + (SESSION_SECONDS + 12 * 3600) * 1000);
  const data = message("resume|" + room + "|" + value, config);
  const signature = await crypto.subtle.sign("HMAC", await signingKey(config.BOARD_SESSION_SECRET!), data);
  return value + "." + hex(new Uint8Array(signature));
}
export async function previousDraftScope(room: string, ticket: unknown, config: AccessConfig) {
  if (typeof ticket !== "string") return;
  const parts = /^([0-9a-f]{64})\.(\d{13})\.([0-9a-f]{64})$/.exec(ticket);
  if (!parts || Number(parts[2]) < Date.now()) return;
  const data = message("resume|" + room + "|" + parts[1] + "." + parts[2], config);
  if (
    await crypto.subtle.verify("HMAC", await signingKey(config.BOARD_SESSION_SECRET!), unhex(parts[3]), data)
  )
    return parts[1];
}
