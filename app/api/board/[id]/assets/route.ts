import { RESERVED } from "@/lib/ink-buffer";
import { requireBoardAccess } from "@/lib/board-access";
import { env } from "cloudflare:workers";
import { inspectRaster, readImageBody, MAX_IMAGE_BYTES } from "@/lib/image-format";
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const denied = await requireBoardAccess(request, env);
  if (denied) return denied;
  const { id } = await context.params;
  const json = (data: unknown, status = 200) =>
    Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
  if (!/^[a-f0-9]{32}$/.test(id)) return json({ error: "Доска не найдена" }, 404);
  if (request.headers.get("origin") && request.headers.get("origin") !== new URL(request.url).origin)
    return json({ error: "Недопустимый источник" }, 403);
  if (Number(request.headers.get("content-length")) > MAX_IMAGE_BYTES)
    return json({ error: "Изображение должно быть не больше 8 МБ" }, 413);
  const db = env.DB!,
    bucket = env.BUCKET;
  if (!bucket) return json({ error: "Хранилище изображений недоступно" }, 503);
  if (!(await db.prepare("SELECT id FROM rooms WHERE id=?").bind(id).first()))
    return json({ error: "Доска не найдена" }, 404);
  let bytes: ArrayBuffer;
  try {
    bytes = await readImageBody(request.body);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Не удалось прочитать изображение" }, 413);
  }
  let info;
  try {
    info = inspectRaster(bytes);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Неподдерживаемое изображение" }, 400);
  }
  const asset = crypto.randomUUID().replaceAll("-", ""),
    key = `${id}/${asset}`;
  try {
    // The conditional INSERT reserves both quotas in one statement, including simultaneous uploads.
    const now = Date.now();
    // Start the grace period when the last reference disappears, not at upload.
    // Legacy ready files receive a full day to be recovered on the first sweep.
    await db
      .prepare(
        `UPDATE assets SET orphaned_at=? WHERE room=? AND orphaned_at IS NULL AND pending=0
    AND NOT EXISTS(SELECT 1 FROM items WHERE room=assets.room AND deleted IN (0,${RESERVED}) AND kind='image'
      AND json_extract(payload,'$.assetId')=assets.id)`,
      )
      .bind(now, id)
      .run();
    const stale = await db
      .prepare(
        `UPDATE assets SET pending=2 WHERE room=? AND
    (pending=2 OR (pending=1 AND created<?) OR (pending=0 AND orphaned_at<?))
    AND NOT EXISTS(SELECT 1 FROM items WHERE room=assets.room AND deleted IN (0,${RESERVED}) AND kind='image'
      AND json_extract(payload,'$.assetId')=assets.id) RETURNING id`,
      )
      .bind(id, now - 3600000, now - 86400000)
      .all<{ id: string }>();
    if (stale.results.length) {
      const ids = stale.results.map((row) => row.id);
      await bucket.delete(ids.map((asset) => id + "/" + asset));
      await db
        .prepare("DELETE FROM assets WHERE room=? AND pending=2 AND id IN (SELECT value FROM json_each(?))")
        .bind(id, JSON.stringify(ids))
        .run();
    }
    const reserved = await db
      .prepare(
        `INSERT INTO assets(room,id,mime,width,height,bytes,created,pending)
    SELECT ?,?,?,?,?,?,?,1 WHERE (SELECT COUNT(*) FROM assets WHERE room=?)<200
      AND (SELECT COALESCE(SUM(bytes),0) FROM assets WHERE room=?)+?<=134217728
    RETURNING id`,
      )
      .bind(id, asset, info.mime, info.width, info.height, bytes.byteLength, now, id, id, bytes.byteLength)
      .first();
    if (!reserved) return json({ error: "На этой доске заполнено хранилище изображений" }, 409);
    try {
      await bucket.put(key, bytes, { httpMetadata: { contentType: info.mime } });
      const ready = await db
        .prepare("UPDATE assets SET pending=0,orphaned_at=? WHERE room=? AND id=? AND pending=1 RETURNING id")
        .bind(now, id, asset)
        .first();
      if (!ready) {
        await bucket.delete(key);
        throw Error("Резерв истёк");
      }
    } catch (error) {
      const abandoned = await db
        .prepare("DELETE FROM assets WHERE room=? AND id=? AND pending=1 RETURNING id")
        .bind(id, asset)
        .first();
      if (abandoned) await bucket.delete(key);
      throw error;
    }
    return json({ id: asset, ...info, bytes: bytes.byteLength }, 201);
  } catch {
    return json({ error: "Не удалось сохранить изображение. Попробуйте ещё раз." }, 503);
  }
}
