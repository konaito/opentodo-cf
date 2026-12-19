import { Hono } from 'hono';
import type { Env } from '../types.ts';
import type { AuthContextVars } from '../auth.ts';
import { requireAuth } from '../auth.ts';
import { apiError, parseIntEnv, randomId, readJsonBody, sha256Hex } from '../utils.ts';
import { SyncCoordinator } from '../sync/coordinator.ts';
import { SERVER_DEVICE } from '../sync/schema.ts';

function inlineType(mime: string): string | null {
  const m = mime.toLowerCase().split(';')[0].trim();
  if (m === 'image/png' || m === 'image/jpeg' || m === 'image/gif' || m === 'image/webp' || m === 'image/avif') {
    return m;
  }
  if (m === 'application/pdf' || m === 'text/plain') {
    return `${m}; charset=utf-8`;
  }
  return null;
}

export function registerAttachmentRoutes(app: Hono<{ Bindings: Env; Variables: AuthContextVars }>): void {
  const sync = (env: Env) => new SyncCoordinator(env);

  app.get('/api/v1/attachments/limits', requireAuth, async (c) => {
    const user = c.get('user')!;
    const maxFileBytes = parseIntEnv(c.env.MAX_ATTACHMENT_BYTES, 10 * 1024 * 1024);
    const quotaBytes = parseIntEnv(c.env.ATTACHMENT_QUOTA_BYTES, 100 * 1024 * 1024);
    const row = await c.env.DB.prepare(`SELECT storage_used_bytes FROM users WHERE id = ?1`)
      .bind(user.id)
      .first<{ storage_used_bytes: number }>();
    return c.json({
      enabled: true,
      max_file_bytes: maxFileBytes,
      quota_bytes: quotaBytes,
      used_bytes: row?.storage_used_bytes ?? 0,
    });
  });

  app.put('/api/v1/attachments/:id/content', requireAuth, async (c) => {
    const user = c.get('user')!;
    const id = c.req.param('id');
    const coord = sync(c.env);
    const found = await coord.getEntity(user.id, 'attachment', id);
    if (!found || (found.doc.deleted_at !== undefined && found.doc.deleted_at !== null)) {
      return apiError(c, 404, 'not_found', 'attachment not found');
    }
    const a = found.doc;
    if (a.author_id !== user.id) {
      return apiError(c, 403, 'forbidden', 'only the author can upload attachment bytes');
    }
    if (typeof a.file_id === 'string' && a.file_id) {
      return apiError(c, 409, 'attachment_copy', 'copied attachments use their source file');
    }
    if (a.uploaded_at !== undefined && a.uploaded_at !== null) {
      return c.body(null, 204);
    }

    const expectedSize = typeof a.size === 'number' ? a.size : -1;
    const expectedSha = typeof a.sha256 === 'string' ? a.sha256.toLowerCase() : '';
    const maxFileBytes = parseIntEnv(c.env.MAX_ATTACHMENT_BYTES, 10 * 1024 * 1024);
    const quotaBytes = parseIntEnv(c.env.ATTACHMENT_QUOTA_BYTES, 100 * 1024 * 1024);

    if (expectedSize <= 0 || expectedSize > maxFileBytes) {
      return apiError(c, 413, 'attachment_too_large', 'the file is larger than allowed');
    }

    const cl = c.req.header('Content-Length');
    if (cl && Number(cl) > expectedSize) {
      return apiError(c, 400, 'attachment_mismatch', 'upload is larger than declared size');
    }

    const userRow = await c.env.DB.prepare(`SELECT storage_used_bytes FROM users WHERE id = ?1`)
      .bind(user.id)
      .first<{ storage_used_bytes: number }>();
    if ((userRow?.storage_used_bytes ?? 0) + expectedSize > quotaBytes) {
      return apiError(c, 403, 'quota_exceeded', 'account attachment storage quota reached');
    }

    const buf = new Uint8Array(await c.req.raw.arrayBuffer());
    if (buf.byteLength !== expectedSize) {
      return apiError(c, 400, 'attachment_mismatch', 'uploaded byte count does not match metadata');
    }
    const digest = await sha256Hex(buf);
    if (expectedSha && digest !== expectedSha) {
      return apiError(c, 400, 'attachment_mismatch', 'SHA-256 digest mismatch');
    }

    const scopeId = found.projectId ? `project:${found.projectId}` : `user:${user.id}`;
    const r2Key = `${scopeId}/${id}`;
    const mime = typeof a.mime === 'string' && a.mime ? a.mime : 'application/octet-stream';
    await c.env.BLOBS.put(r2Key, buf, {
      httpMetadata: { contentType: mime },
      customMetadata: { ownerId: user.id, attachmentId: id, sha256: digest },
    });

    const now = Date.now();
    await c.env.DB.batch([
      c.env.DB
        .prepare(
          `INSERT INTO attachment_refs(id, owner_id, scope_id, size, sha256, r2_key, uploaded_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
           ON CONFLICT(id) DO UPDATE SET uploaded_at = excluded.uploaded_at`,
        )
        .bind(id, user.id, scopeId, expectedSize, digest, r2Key, now),
      c.env.DB
        .prepare(`UPDATE users SET storage_used_bytes = storage_used_bytes + ?1 WHERE id = ?2`)
        .bind(expectedSize, user.id),
    ]);

    const applied = await coord.applyStrict(user.id, [
      { id: randomId('op'), entity: 'attachment', entityId: id, field: 'uploaded_at', value: now, ts: now, device: SERVER_DEVICE },
    ]);
    if (!applied.ok) {
      await c.env.BLOBS.delete(r2Key);
      return apiError(c, 500, 'internal', 'could not mark attachment uploaded');
    }

    return c.body(null, 204);
  });

  app.get('/api/v1/attachments/:id/content', requireAuth, async (c) => {
    const user = c.get('user')!;
    const id = c.req.param('id');
    const coord = sync(c.env);
    const found = await coord.getEntity(user.id, 'attachment', id);
    if (!found || (found.doc.deleted_at !== undefined && found.doc.deleted_at !== null)) {
      return apiError(c, 404, 'not_found', 'attachment not found');
    }
    const a = found.doc;
    if (a.uploaded_at === undefined || a.uploaded_at === null) {
      return apiError(c, 404, 'not_found', 'file has not been uploaded yet');
    }

    const fileId = typeof a.file_id === 'string' && a.file_id ? a.file_id : id;
    const ref = await c.env.DB.prepare(`SELECT r2_key, sha256 FROM attachment_refs WHERE id = ?1`)
      .bind(fileId)
      .first<{ r2_key: string; sha256: string }>();
    if (!ref) return apiError(c, 404, 'not_found', 'file not found on storage');

    const etag = `"${ref.sha256}"`;
    if (c.req.header('If-None-Match') === etag) {
      return c.body(null, 304);
    }

    const obj = await c.env.BLOBS.get(ref.r2_key);
    if (!obj) return apiError(c, 404, 'not_found', 'file missing in object storage');

    const name = typeof a.name === 'string' ? a.name : 'attachment';
    const mime = typeof a.mime === 'string' ? a.mime : 'application/octet-stream';
    const encrypted = a.encrypted === true;
    const safeInline = !encrypted && c.req.query('download') !== '1' ? inlineType(mime) : null;
    const disposition = safeInline ? 'inline' : 'attachment';

    const headers = new Headers();
    headers.set('Content-Type', safeInline ?? 'application/octet-stream');
    headers.set('Content-Disposition', `${disposition}; filename*=UTF-8''${encodeURIComponent(name)}`);
    headers.set('Content-Security-Policy', "default-src 'none'; sandbox");
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('Cache-Control', 'private, no-cache');
    headers.set('ETag', etag);
    return new Response(obj.body, { status: 200, headers });
  });

  app.patch('/api/v1/attachments/:id', requireAuth, async (c) => {
    const user = c.get('user')!;
    const id = c.req.param('id');
    const coord = sync(c.env);
    const found = await coord.getEntity(user.id, 'attachment', id);
    if (!found || (found.doc.deleted_at !== undefined && found.doc.deleted_at !== null)) {
      return apiError(c, 404, 'not_found', 'attachment not found');
    }
    if (found.doc.author_id !== user.id) {
      return apiError(c, 403, 'forbidden', 'only the author can rename an attachment');
    }
    const body = await readJsonBody<{ name?: unknown }>(c.req.raw, 16 * 1024);
    if (!body || typeof body.name !== 'string') {
      return apiError(c, 400, 'invalid_input', 'body must be {"name": "..."}');
    }
    const now = Date.now();
    const res = await coord.applyStrict(user.id, [
      { id: randomId('op'), entity: 'attachment', entityId: id, field: 'name', value: body.name, ts: now, device: SERVER_DEVICE },
    ]);
    if (!res.ok) return apiError(c, 403, res.reason, res.reason);
    const updated = await coord.getEntity(user.id, 'attachment', id);
    return c.json(updated?.doc ?? found.doc);
  });

  app.delete('/api/v1/attachments/:id', requireAuth, async (c) => {
    const user = c.get('user')!;
    const id = c.req.param('id');
    const coord = sync(c.env);
    const found = await coord.getEntity(user.id, 'attachment', id);
    if (!found || (found.doc.deleted_at !== undefined && found.doc.deleted_at !== null)) {
      return apiError(c, 404, 'not_found', 'attachment not found');
    }
    const now = Date.now();
    const res = await coord.applyStrict(user.id, [
      { id: randomId('op'), entity: 'attachment', entityId: id, field: 'deleted_at', value: now, ts: now, device: SERVER_DEVICE },
    ]);
    if (!res.ok) return apiError(c, 403, res.reason, res.reason);
    return c.body(null, 204);
  });

  for (const [prefix, fkField, parentEntity] of [
    ['/api/v1/tasks/:id/attachments', 'task_id', 'task'],
    ['/api/v1/notes/:id/attachments', 'note_id', 'note'],
  ] as const) {
    app.post(prefix, requireAuth, async (c) => {
      const user = c.get('user')!;
      const parentId = c.req.param('id');
      const coord = sync(c.env);
      const parent = await coord.getEntity(user.id, parentEntity, parentId);
      if (!parent || (parent.doc.deleted_at !== undefined && parent.doc.deleted_at !== null)) {
        return apiError(c, 404, 'not_found', `${parentEntity} not found`);
      }
      const body = await readJsonBody<{ name?: unknown; url?: unknown }>(c.req.raw, 32 * 1024);
      const urlStr = typeof body?.url === 'string' ? body.url.trim() : '';
      if (!urlStr) return apiError(c, 400, 'invalid_input', 'url is required');
      const name = typeof body?.name === 'string' && body.name.trim() ? body.name.trim() : urlStr;
      const attId = randomId('att', 12);
      const now = Date.now();
      const res = await coord.applyStrict(user.id, [
        { id: randomId('op'), entity: 'attachment', entityId: attId, field: fkField, value: parentId, ts: now, device: SERVER_DEVICE },
        { id: randomId('op'), entity: 'attachment', entityId: attId, field: 'author_id', value: user.id, ts: now, device: SERVER_DEVICE },
        { id: randomId('op'), entity: 'attachment', entityId: attId, field: 'name', value: name, ts: now, device: SERVER_DEVICE },
        { id: randomId('op'), entity: 'attachment', entityId: attId, field: 'url', value: urlStr, ts: now, device: SERVER_DEVICE },
        { id: randomId('op'), entity: 'attachment', entityId: attId, field: 'mime', value: 'text/uri-list', ts: now, device: SERVER_DEVICE },
        { id: randomId('op'), entity: 'attachment', entityId: attId, field: 'size', value: 0, ts: now, device: SERVER_DEVICE },
        { id: randomId('op'), entity: 'attachment', entityId: attId, field: 'sha256', value: '', ts: now, device: SERVER_DEVICE },
        { id: randomId('op'), entity: 'attachment', entityId: attId, field: 'encrypted', value: false, ts: now, device: SERVER_DEVICE },
        { id: randomId('op'), entity: 'attachment', entityId: attId, field: 'created_at', value: now, ts: now, device: SERVER_DEVICE },
      ]);
      if (!res.ok) return apiError(c, 403, res.reason, res.reason);
      const created = await coord.getEntity(user.id, 'attachment', attId);
      return c.json(created?.doc ?? { id: attId, name, url: urlStr }, 201);
    });
  }
}
