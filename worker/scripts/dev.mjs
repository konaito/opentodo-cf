import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { fetch as outboundFetch, Miniflare } from 'miniflare';
import { ASSET_ROUTING, DEFAULT_LIMITS } from '../lib/settings.ts';
import { createFakeAccess, createRequestLog } from './fake-access.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TEAM_DOMAIN = 'https://example.cloudflareaccess.com';
const AUD_TAG = 'local-dev-access-aud';
const DEV_EMAIL = process.env.DEV_ACCESS_EMAIL || 'dev@example.com';
const connections = Object.fromEntries(
  ['OBSERVATION_URL', 'YONABE_URL', 'OBSERVATION_CLIENT_ID', 'OBSERVATION_CLIENT_SECRET', 'ACCESS_ALLOWED_EMAILS', 'SOURCE_URL', 'AGENT_CLIENT_IDS']
    .filter((name) => process.env[name])
    .map((name) => [name, process.env[name]]),
);
const connectedOrigins = new Set([connections.OBSERVATION_URL].filter(Boolean).map((url) => new URL(url).origin));

async function start() {
  const assetsDir = path.join(root, 'worker/.void-web');
  if (!existsSync(assetsDir)) {
    console.error('Staged web assets missing. Run `bun run stage:web` in worker/ first.');
    process.exit(1);
  }

  const persistDir = path.join(root, 'worker/.cloudflare/state/dev');
  mkdirSync(persistDir, { recursive: true });
  const bundlePath = path.join(persistDir, 'worker.mjs');
  await esbuild.build({
    entryPoints: [path.join(root, 'worker/src/index.ts')],
    outfile: bundlePath,
    bundle: true,
    format: 'esm',
    target: 'es2024',
    platform: 'browser',
    conditions: ['workerd', 'worker', 'browser'],
    external: ['cloudflare:*'],
  });

  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const publicJwk = { ...(await exportJWK(publicKey)), kid: 'local-dev-1', alg: 'RS256', use: 'sig' };
  const jwksBody = JSON.stringify({ keys: [publicJwk] });

  const mf = new Miniflare({
    port: 0,
    host: '127.0.0.1',
    modules: true,
    scriptPath: bundlePath,
    compatibilityDate: '2026-08-06',
    assets: {
      directory: assetsDir,
      binding: 'ASSETS',
      routerConfig: {
        has_user_worker: true,
        invoke_user_worker_ahead_of_assets: true,
      },
      assetConfig: {
        ...ASSET_ROUTING,
      },
    },
    d1Databases: {
      DB: 'opentodo-db-local',
    },
    d1Persist: path.join(persistDir, 'd1'),
    r2Buckets: {
      BLOBS: 'opentodo-blobs-local',
    },
    r2Persist: path.join(persistDir, 'r2'),
    durableObjects: {
      UserSyncDO: { className: 'UserSyncDO', useSQLite: true },
      ProjectScopeDO: { className: 'ProjectScopeDO', useSQLite: true },
    },
    durableObjectsPersist: path.join(persistDir, 'do'),
    bindings: {
      CF_ACCESS_TEAM_DOMAIN: TEAM_DOMAIN,
      CF_ACCESS_AUD: AUD_TAG,
      KILL_SWITCH: '0',
      MAX_ATTACHMENT_BYTES: String(DEFAULT_LIMITS.attachmentBytes),
      ATTACHMENT_QUOTA_BYTES: String(DEFAULT_LIMITS.attachmentQuotaBytes),
      MAX_OPS_PER_USER: String(DEFAULT_LIMITS.opsPerUser),
      ...connections,
    },
    outboundService(request) {
      if (request.url === `${TEAM_DOMAIN}/cdn-cgi/access/certs`) {
        return new Response(jwksBody, { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (connectedOrigins.has(new URL(request.url).origin)) return outboundFetch(request, { redirect: 'manual' });
      return new Response('blocked external fetch in local dev', { status: 502 });
    },
  });

  await mf.ready;
  const db = await mf.getD1Database('DB');
  const migrationsDir = path.join(root, 'worker/db/migrations');
  for (const f of readdirSync(migrationsDir).sort()) {
    if (!f.endsWith('.sql')) continue;
    const cleaned = readFileSync(path.join(migrationsDir, f), 'utf8')
      .split('\n')
      .filter((l) => !l.trim().startsWith('--'))
      .join('\n');
    for (const stmt of cleaned.split(';').map((s) => s.trim()).filter(Boolean)) {
      await db.prepare(stmt).run();
    }
  }

  const port = Number(process.env.PORT || 8787);
  const access = createFakeAccess(TEAM_DOMAIN);
  const log = createRequestLog(process.env.REQUEST_LOG);
  const proxy = http.createServer(async (req, res) => {
    try {
      const gate = access({ url: req.url || '/', headers: req.headers });
      res.on('finish', () => log({ method: req.method, url: req.url, status: res.statusCode, signedIn: gate.signedIn, to: gate.headers?.Location ?? res.getHeader('location') }));
      if (gate.status) {
        res.writeHead(gate.status, gate.headers);
        res.end();
        return;
      }
      const serviceToken = req.headers['cf-access-client-id'];
      const jwt = await new SignJWT(serviceToken ? { common_name: serviceToken, sub: '' } : { email: DEV_EMAIL, sub: `dev_${DEV_EMAIL}` })
        .setProtectedHeader({ alg: 'RS256', kid: 'local-dev-1' })
        .setIssuer(TEAM_DOMAIN)
        .setAudience(AUD_TAG)
        .setIssuedAt()
        .setExpirationTime('10m')
        .sign(privateKey);

      const url = `http://127.0.0.1:${port}${req.url || '/'}`;
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
      }
      if (!headers.has('cf-access-jwt-assertion')) {
        headers.set('cf-access-jwt-assertion', jwt);
      }
      const chunks = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : Buffer.concat(chunks);

      const mfRes = await mf.dispatchFetch(url, { method: req.method, headers, body, redirect: 'manual' });
      const outHeaders = {};
      mfRes.headers.forEach((v, k) => {
        outHeaders[k] = v;
      });
      res.writeHead(mfRes.status, outHeaders);
      const buf = Buffer.from(await mfRes.arrayBuffer());
      res.end(buf);
    } catch (err) {
      res.writeHead(500);
      res.end(String(err));
    }
  });

  proxy.listen(port, '127.0.0.1', () => {
    console.log(`[dev] OpenTodo Cloudflare Access dev proxy running at http://127.0.0.1:${port} as ${DEV_EMAIL}`);
  });

  const shutdown = async () => {
    proxy.close();
    await mf.dispose();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

start().catch((err) => {
  console.error(err);
  process.exit(1);
});
