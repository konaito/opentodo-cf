import { mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { Miniflare } from 'miniflare';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const TEAM_DOMAIN = 'https://example.cloudflareaccess.com';
const AUD_TAG = 'test-access-aud-agents';

export interface Call {
  method?: string;
  jwt?: string;
  key?: string;
  body?: unknown;
  text?: string;
  headers?: Record<string, string>;
}

export interface Answer {
  status: number;
  headers: Headers;
  text: string;
  json: any;
}

export type ExtraFields = Record<string, Record<string, string>>;

const patchedSchema = (code: string): esbuild.Plugin => ({
  name: 'patched-schema',
  setup(build) {
    build.onLoad({ filter: /generatedSchema\.ts$/ }, ({ path: file }) => ({
      loader: 'ts',
      contents: `${readFileSync(file, 'utf8')}\n${code}\n`,
    }));
  },
});

const schemaWith = (fields: ExtraFields) =>
  patchedSchema(`for (const [entity, fields] of Object.entries(${JSON.stringify(fields)} as Record<string, Record<string, FieldShape>>)) {
  SCHEMA_ENTITIES[entity] = { ...SCHEMA_ENTITIES[entity], ...fields };
}`);

const schemaWithout = (fields: Record<string, string[]>) =>
  patchedSchema(`for (const [entity, names] of Object.entries(${JSON.stringify(fields)})) {
  SCHEMA_ENTITIES[entity] = Object.fromEntries(Object.entries(SCHEMA_ENTITIES[entity]).filter(([name]) => !names.includes(name)));
}`);

export async function startWorker(name: string, bindings: Record<string, string> = {}, olderWithout?: Record<string, string[]>, entry = 'worker/src/index.ts') {
  const tmpDir = path.join(root, `worker/.cloudflare/test-${name}-tmp`);
  rmSync(tmpDir, { recursive: true, force: true });
  const assetsDir = path.join(tmpDir, 'assets');
  mkdirSync(assetsDir, { recursive: true });
  const bundleFile = path.join(tmpDir, 'worker.mjs');
  const bundle = (outfile: string, plugins: esbuild.Plugin[] = []) =>
    esbuild.build({
      entryPoints: [path.join(root, entry)],
      outfile,
      bundle: true,
      format: 'esm',
      target: 'es2024',
      platform: 'browser',
      conditions: ['workerd', 'worker', 'browser'],
      external: ['cloudflare:*'],
      plugins,
    });
  await bundle(bundleFile, olderWithout ? [schemaWithout(olderWithout)] : []);

  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwksBody = JSON.stringify({ keys: [{ ...(await exportJWK(publicKey)), kid: 'test-key-1', alg: 'RS256', use: 'sig' }] });
  const sign = (claims: Record<string, unknown>, expires = '10m') =>
    new SignJWT(claims)
      .setProtectedHeader({ alg: 'RS256', kid: 'test-key-1' })
      .setIssuer(TEAM_DOMAIN)
      .setAudience(AUD_TAG)
      .setIssuedAt()
      .setExpirationTime(expires)
      .sign(privateKey);

  const options = {
    modules: true,
    scriptPath: bundleFile,
    compatibilityDate: '2026-08-06',
    assets: { directory: assetsDir, binding: 'ASSETS', routerConfig: { has_user_worker: true, invoke_user_worker_ahead_of_assets: true } },
    d1Databases: { DB: `${name}-db` },
    r2Buckets: { BLOBS: `${name}-blobs` },
    durableObjects: {
      UserSyncDO: { className: 'UserSyncDO', useSQLite: true },
      ProjectScopeDO: { className: 'ProjectScopeDO', useSQLite: true },
    },
    bindings: { CF_ACCESS_TEAM_DOMAIN: TEAM_DOMAIN, CF_ACCESS_AUD: AUD_TAG, KILL_SWITCH: '0', MAX_OPS_PER_USER: '50000', ...bindings },
    outboundService: (request: { url: string }) =>
      request.url === `${TEAM_DOMAIN}/cdn-cgi/access/certs`
        ? new Response(jwksBody, { status: 200, headers: { 'Content-Type': 'application/json' } })
        : new Response('blocked external fetch in tests', { status: 502 }),
  } as ConstructorParameters<typeof Miniflare>[0];
  const mf = new Miniflare(options);

  let { origin } = await mf.ready;
  const db = await mf.getD1Database('DB');
  const migrations = path.join(root, 'worker/db/migrations');
  for (const file of readdirSync(migrations).filter((f) => f.endsWith('.sql')).sort()) {
    for (const statement of readFileSync(path.join(migrations, file), 'utf8').split(';').map((s) => s.trim()).filter(Boolean)) {
      await db.prepare(statement).run();
    }
  }

  async function call(pathname: string, { method, jwt, key, body, text, headers = {} }: Call = {}): Promise<Answer> {
    const payload = text ?? (body === undefined ? undefined : JSON.stringify(body));
    const res = await mf.dispatchFetch(`${origin}${pathname}`, {
      method: method ?? (payload === undefined ? 'GET' : 'POST'),
      headers: {
        ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(jwt ? { 'Cf-Access-Jwt-Assertion': jwt } : {}),
        ...(key ? { 'X-OpenTodo-Agent-Key': key } : {}),
        ...headers,
      },
      ...(payload === undefined ? {} : { body: payload }),
    });
    const answered = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(answered);
    } catch {
      json = null;
    }
    return { status: res.status, headers: res.headers as unknown as Headers, text: answered, json };
  }

  return {
    db,
    call,
    person: (email: string) => sign({ email, sub: `sub_${email}` }),
    service: (commonName: string, expires?: string) => sign({ common_name: commonName, sub: '' }, expires),
    async deployWithFields(fields: ExtraFields) {
      const scriptPath = path.join(tmpDir, 'worker-with-fields.mjs');
      await bundle(scriptPath, [schemaWith(fields)]);
      await mf.setOptions({ ...options, scriptPath } as ConstructorParameters<typeof Miniflare>[0]);
      ({ origin } = await mf.ready);
    },
    async stop() {
      await mf.dispose();
      rmSync(tmpDir, { recursive: true, force: true });
    },
  };
}

export type TestWorker = Awaited<ReturnType<typeof startWorker>>;
