import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { exportJWK, generateKeyPair, SignJWT, type CryptoKey } from 'jose';
import { Miniflare } from 'miniflare';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TEAM_DOMAIN = 'https://example.cloudflareaccess.com';
const AUD_TAG = 'test-access-aud-opentodo';

describe('OpenTodo Cloudflare Worker integration (Cloudflare Access + D1 + DO SQLite + R2)', () => {
  let mf: Miniflare;
  let baseUrl: string;
  let privateKey: CryptoKey;
  const tmpDir = path.join(root, 'worker/.cloudflare/test-tmp');

  async function signUserJwt(email: string, sub = `sub_${email}`): Promise<string> {
    return new SignJWT({ email, sub })
      .setProtectedHeader({ alg: 'RS256', kid: 'test-key-1' })
      .setIssuer(TEAM_DOMAIN)
      .setAudience(AUD_TAG)
      .setIssuedAt()
      .setExpirationTime('10m')
      .sign(privateKey);
  }

  async function signServiceJwt(commonName: string): Promise<string> {
    return new SignJWT({ common_name: commonName })
      .setProtectedHeader({ alg: 'RS256', kid: 'test-key-1' })
      .setIssuer(TEAM_DOMAIN)
      .setAudience(AUD_TAG)
      .setIssuedAt()
      .setExpirationTime('10m')
      .sign(privateKey);
  }

  beforeAll(async () => {
    rmSync(tmpDir, { recursive: true, force: true });
    mkdirSync(tmpDir, { recursive: true });
    const bundleFile = path.join(tmpDir, 'worker.mjs');
    const assetsDir = path.join(tmpDir, 'assets');
    mkdirSync(assetsDir, { recursive: true });

    const pair = await generateKeyPair('RS256');
    privateKey = pair.privateKey;
    const publicJwk = { ...(await exportJWK(pair.publicKey)), kid: 'test-key-1', alg: 'RS256', use: 'sig' };
    const jwksBody = JSON.stringify({ keys: [publicJwk] });

    await esbuild.build({
      entryPoints: [path.join(root, 'worker/src/index.ts')],
      outfile: bundleFile,
      bundle: true,
      format: 'esm',
      target: 'es2024',
      platform: 'browser',
      conditions: ['workerd', 'worker', 'browser'],
      external: ['cloudflare:*'],
    });

    mf = new Miniflare({
      modules: true,
      scriptPath: bundleFile,
      compatibilityDate: '2026-08-06',
      assets: {
        directory: assetsDir,
        binding: 'ASSETS',
        routerConfig: {
          has_user_worker: true,
          invoke_user_worker_ahead_of_assets: true,
        },
        assetConfig: {
          html_handling: 'auto-trailing-slash',
          not_found_handling: 'single-page-application',
        },
      },
      d1Databases: { DB: 'test-db' },
      r2Buckets: { BLOBS: 'test-blobs' },
      durableObjects: {
        UserSyncDO: { className: 'UserSyncDO', useSQLite: true },
        ProjectScopeDO: { className: 'ProjectScopeDO', useSQLite: true },
      },
      bindings: {
        CF_ACCESS_TEAM_DOMAIN: TEAM_DOMAIN,
        CF_ACCESS_AUD: AUD_TAG,
        ACCESS_ALLOWED_EMAILS: 'Alice@example.com,bob@example.com',
        KILL_SWITCH: '0',
        MAX_ATTACHMENT_BYTES: String(1024 * 1024),
        ATTACHMENT_QUOTA_BYTES: String(2 * 1024 * 1024),
        MAX_OPS_PER_USER: '50000',
      },
      outboundService(request: { url: string }) {
        const u = new URL(request.url);
        if (u.href === `${TEAM_DOMAIN}/cdn-cgi/access/certs`) {
          return new Response(jwksBody, { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        return new Response('blocked external fetch in tests', { status: 502 });
      },
    });

    const url = await mf.ready;
    baseUrl = url.origin;
    const db = await mf.getD1Database('DB');
    for (const f of readdirSync(path.join(root, 'worker/db/migrations')).sort()) {
      if (!f.endsWith('.sql')) continue;
      const cleaned = readFileSync(path.join(root, 'worker/db/migrations', f), 'utf8')
        .split('\n')
        .filter((l) => !l.trim().startsWith('--'))
        .join('\n');
      for (const stmt of cleaned.split(';').map((s) => s.trim()).filter(Boolean)) {
        await db.prepare(stmt).run();
      }
    }
  });

  afterAll(async () => {
    if (mf) await mf.dispose();
    if (existsSync(tmpDir)) rmSync(tmpDir, { recursive: true, force: true });
  });

  async function req(
    pathname: string,
    opts: { method?: string; jwt?: string; body?: unknown; rawBody?: Uint8Array; headers?: Record<string, string> } = {},
  ) {
    const headers: Record<string, string> = {
      Origin: baseUrl,
      ...(opts.headers ?? {}),
    };
    if (opts.jwt) headers['Cf-Access-Jwt-Assertion'] = opts.jwt;
    let body: unknown;
    if (opts.rawBody) {
      body = opts.rawBody;
    } else if (opts.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(opts.body);
    }
    const res = await mf.dispatchFetch(`${baseUrl}${pathname}`, {
      method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'),
      headers,
      body: body as any,
    });
    const text = await res.text();
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = text;
    }
    return { status: res.status, headers: res.headers, json, text };
  }

  it('rejects unauthenticated requests & service tokens on user routes while allowing valid Access JWTs', async () => {
    // 1. Missing JWT fails
    expect((await req('/healthz')).status).toBe(401);
    expect((await req('/api/v1/me')).status).toBe(401);
    const anonStatus = await req('/api/v1/auth/status');
    expect(anonStatus.status).toBe(200);
    expect(anonStatus.json.authenticated).toBe(false);
    expect(anonStatus.json.accessAuth).toBe(true);
    expect(anonStatus.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');

    // 2. Forged/wrong JWT fails
    expect((await req('/api/v1/me', { jwt: 'not.a.jwt' })).status).toBe(401);

    // 3. Service token passes /healthz & /api/v1/health but is denied on user routes
    const svcJwt = await signServiceJwt('deploy-client-id');
    expect((await req('/healthz', { jwt: svcJwt })).status).toBe(200);
    expect((await req('/api/v1/health', { jwt: svcJwt })).status).toBe(200);
    expect((await req('/api/v1/me', { jwt: svcJwt })).status).toBe(403);
  });

  it('lets a non-browser client with a user identity mark a task urgent and unmark it, and refuses a service token', async () => {
    const jwt = await signUserJwt('alice@example.com');
    const call = async (method: string, pathname: string, body?: unknown, token = jwt) => {
      const res = await mf.dispatchFetch(`${baseUrl}${pathname}`, {
        method,
        headers: { 'Cf-Access-Jwt-Assertion': token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      return { status: res.status, json: (await res.json()) as any };
    };
    const created = await call('POST', '/api/v1/tasks', { title: 'From an agent', priority: 1 });
    expect([created.status, created.json.priority]).toEqual([201, 1]);
    const path = `/api/v1/tasks/${created.json.id}`;
    expect((await call('PATCH', path, { priority: 4 })).json.priority).toBe(4);
    expect((await call('PATCH', path, { priority: 1 })).json.priority).toBe(1);
    expect((await call('GET', '/api/v1/tasks')).json.tasks.find((x: any) => x.id === created.json.id).priority).toBe(1);
    expect((await call('PATCH', path, { priority: 0 })).status).toBe(400);

    const service = await call('PATCH', path, { priority: 4 }, await signServiceJwt('agent-client-id'));
    expect([service.status, service.json.error.code]).toEqual([403, 'forbidden']);
    expect((await call('GET', path)).json.priority).toBe(1);
  });

  it('refuses an email outside ACCESS_ALLOWED_EMAILS that Access let through, and creates no user for it', async () => {
    const jwt = await signUserJwt('mallory@example.com');
    expect((await req('/api/v1/me', { jwt })).status).toBe(401);
    expect((await req('/healthz', { jwt })).status).toBe(401);
    const status = await req('/api/v1/auth/status', { jwt });
    expect(status.json.authenticated).toBe(false);
    expect(status.json.accessRefused.email).toBe('mallory@example.com');
    const db = await mf.getD1Database('DB');
    expect(await db.prepare(`SELECT COUNT(*) AS n FROM users WHERE email = 'mallory@example.com'`).first('n')).toBe(0);
  });

  it('ends the Access session on the app host, then on the team host, then returns to the login', async () => {
    const refused = await req('/api/v1/auth/status', { jwt: await signUserJwt('mallory@example.com') });
    const jwt = await signUserJwt('alice@example.com');
    const signOut = await req('/api/v1/auth/logout', { method: 'POST', jwt });
    const everywhere = await req('/api/v1/me/sign-out-everywhere', { method: 'POST', jwt });
    for (const url of [refused.json.accessRefused.signOutUrl, signOut.json.redirect, everywhere.json.redirect]) {
      const appSignOut = new URL(url);
      expect(appSignOut.origin + appSignOut.pathname).toBe(`${baseUrl}/cdn-cgi/access/logout`);
      const teamSignOut = new URL(appSignOut.searchParams.get('returnTo')!);
      expect(teamSignOut.origin + teamSignOut.pathname).toBe(`${TEAM_DOMAIN}/cdn-cgi/access/logout`);
      expect(teamSignOut.searchParams.get('returnTo')).toBe(`${baseUrl}/api/v1/auth/continue`);
    }
  });

  it('names a refused email only from a verified user token', async () => {
    const forged = `${(await signUserJwt('mallory@example.com')).split('.').slice(0, 2).join('.')}.AAAA`;
    for (const jwt of [undefined, 'not.a.jwt', forged, await signServiceJwt('deploy-client-id'), await signUserJwt('alice@example.com')]) {
      expect((await req('/api/v1/auth/status', { jwt })).json).not.toHaveProperty('accessRefused');
    }
  });

  it('returns from Access to the app only, whatever the query asks for', async () => {
    for (const query of ['', '?returnTo=https://evil.example', '?next=//evil.example']) {
      const res = await mf.dispatchFetch(`${baseUrl}/api/v1/auth/continue${query}`, { redirect: 'manual' });
      expect(res.status).toBe(302);
      expect(res.headers.get('Location')).toBe('/');
      expect(res.headers.get('Cache-Control')).toBe('no-store');
    }
  });

  it('answers the Void deploy readiness check only behind Access', async () => {
    expect((await req('/__void/ready')).status).toBe(401);
    const ready = await req('/__void/ready', { jwt: await signServiceJwt('deploy-client-id') });
    expect(ready.status).toBe(200);
    expect(ready.json.ready).toBe(true);
    expect(ready.headers.get('Cache-Control')).toBe('no-store');
  });

  it('auto-provisions Access users, enforces DO tenant isolation, LWW sync, sharing, R2, export, logout redirect, and DELETE /api/v1/me', async () => {
    const jwtA = await signUserJwt('alice@example.com');
    const jwtB = await signUserJwt('bob@example.com');

    // 1. Auth status auto-provisions Alice & returns accessAuth metadata
    const stA = await req('/api/v1/auth/status', { jwt: jwtA });
    expect(stA.status).toBe(200);
    expect(stA.json.authenticated).toBe(true);
    expect(stA.json.accessAuth).toBe(true);
    expect(stA.json.signupAllowed).toBe(false);
    const aliceId = stA.json.user.id;

    // Profile indicates Cloudflare Access manages email
    const profA = await req('/api/v1/me/profile', { jwt: jwtA });
    expect(profA.json.emailManagedBy).toBe('Cloudflare Access');

    // 2. Alice pushes project + task
    const syncA1 = await req('/api/v1/sync', {
      jwt: jwtA,
      body: {
        device: 'devA1',
        cursor: 0,
        features: ['clock_skew', 'backfill_ack', 'latest_docs'],
        ops: [
          { id: 'op1', entity: 'project', entityId: 'proj1', field: 'name', value: 'Work', ts: 1000, device: 'devA1' },
          { id: 'op2', entity: 'task', entityId: 'task1', field: 'title', value: 'Ship CF Access', ts: 1001, device: 'devA1' },
          { id: 'op3', entity: 'task', entityId: 'task1', field: 'project_id', value: 'proj1', ts: 1001, device: 'devA1' },
          { id: 'op4', entity: 'task', entityId: 'task1', field: 'priority', value: 1, ts: 1001, device: 'devA1' },
        ],
      },
    });
    expect(syncA1.status).toBe(200);
    expect(syncA1.json.applied).toBe(4);

    // 3. Bob syncs -> isolated, 0 ops
    const syncB1 = await req('/api/v1/sync', {
      jwt: jwtB,
      body: { device: 'devB1', cursor: 0, ops: [] },
    });
    expect(syncB1.json.ops).toHaveLength(0);

    // 4. Alice shares proj1 with Bob (email provisioned by Bob's first sync above)
    const shareRes = await req('/api/v1/projects/proj1/members', {
      jwt: jwtA,
      body: { email: 'bob@example.com', role: 'editor' },
    });
    expect(shareRes.status).toBe(201);
    expect(shareRes.json.members).toHaveLength(2);

    // Bob pulls proj1 backfill + edits as editor
    const syncB2 = await req('/api/v1/sync', {
      jwt: jwtB,
      body: { device: 'devB1', cursor: syncB1.json.cursor, features: ['backfill_ack'], ops: [] },
    });
    expect(syncB2.json.ops.some((o: any) => o.entityId === 'task1' && o.field === 'title')).toBe(true);

    const syncB3 = await req('/api/v1/sync', {
      jwt: jwtB,
      body: {
        device: 'devB1',
        cursor: syncB2.json.cursor,
        features: ['backfill_ack'],
        backfillAck: syncB2.json.backfillSeq,
        ops: [
          { id: 'bop1', entity: 'task', entityId: 'task1', field: 'title', value: 'Ship With Access', ts: 2000, device: 'devB1' },
          { id: 'bop2', entity: 'project', entityId: 'proj1', field: 'deleted_at', value: 2000, ts: 2000, device: 'devB1' },
        ],
      },
    });
    expect(syncB3.json.applied).toBe(1);
    expect(syncB3.json.rejected[0].reason).toBe('forbidden');

    // 5. Attachment R2 upload/download + SHA check
    const data = new TextEncoder().encode('hello access r2');
    const shaBuf = await crypto.subtle.digest('SHA-256', data);
    const shaHex = Array.from(new Uint8Array(shaBuf), (b) => b.toString(16).padStart(2, '0')).join('');
    await req('/api/v1/sync', {
      jwt: jwtA,
      body: {
        device: 'devA1',
        cursor: syncA1.json.cursor,
        ops: [
          { id: 'aop1', entity: 'attachment', entityId: 'att1', field: 'task_id', value: 'task1', ts: 3000, device: 'devA1' },
          { id: 'aop2', entity: 'attachment', entityId: 'att1', field: 'author_id', value: aliceId, ts: 3000, device: 'devA1' },
          { id: 'aop3', entity: 'attachment', entityId: 'att1', field: 'name', value: 'note.txt', ts: 3000, device: 'devA1' },
          { id: 'aop4', entity: 'attachment', entityId: 'att1', field: 'mime', value: 'text/plain', ts: 3000, device: 'devA1' },
          { id: 'aop5', entity: 'attachment', entityId: 'att1', field: 'size', value: data.byteLength, ts: 3000, device: 'devA1' },
          { id: 'aop6', entity: 'attachment', entityId: 'att1', field: 'sha256', value: shaHex, ts: 3000, device: 'devA1' },
          { id: 'aop7', entity: 'attachment', entityId: 'att1', field: 'created_at', value: 3000, ts: 3000, device: 'devA1' },
        ],
      },
    });
    expect((await req('/api/v1/attachments/att1/content', { method: 'PUT', jwt: jwtA, rawBody: data })).status).toBe(204);
    const dl = await req('/api/v1/attachments/att1/content', { jwt: jwtB });
    expect(dl.status).toBe(200);
    expect(dl.text).toBe('hello access r2');

    // 6. Export + REST collection + CSRF check + Self-delete (退会)
    const exp = await req('/api/v1/export', { jwt: jwtA });
    expect(exp.json.format).toBe('opentodo-export');
    expect((await req('/api/v1/tasks', { jwt: jwtA, headers: { Origin: 'https://evil.example' }, body: { title: 'No' } })).status).toBe(403);

    const createTask = await req('/api/v1/tasks', { jwt: jwtB, body: { title: 'Bob task', priority: 2 } });
    expect(createTask.status).toBe(201);
    const tid = createTask.json.id;
    expect((await req(`/api/v1/tasks/${tid}`, { method: 'DELETE', jwt: jwtB })).status).toBe(204);
    expect((await req(`/api/v1/tasks/${tid}/purge`, { method: 'DELETE', jwt: jwtB })).status).toBe(204);

    // Delete Alice's account permanently
    const delA = await req('/api/v1/me', {
      method: 'DELETE',
      jwt: jwtA,
      body: { confirmEmail: 'alice@example.com' },
    });
    expect(delA.status).toBe(204);

    // Alice's R2 blob & old project data must be completely gone!
    expect((await req('/api/v1/attachments/att1/content', { jwt: jwtB })).status).toBe(404);
    // If Alice returns with Access JWT later, a fresh empty userId is provisioned with 0 old tasks
    const stA2 = await req('/api/v1/auth/status', { jwt: jwtA });
    expect(stA2.json.user.id).not.toBe(aliceId);
    const tasksA2 = await req('/api/v1/tasks', { jwt: jwtA });
    expect(tasksA2.json.tasks).toHaveLength(0);
  });
});
