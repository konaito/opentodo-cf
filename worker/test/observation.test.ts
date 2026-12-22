import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import path from 'node:path';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { exportJWK, generateKeyPair, SignJWT, type CryptoKey } from 'jose';
import { Miniflare } from 'miniflare';
// @ts-expect-error a plain module, shared with the browser check
import { answerAsObservation, CLIENT_ID, HOSTILE, SECRET } from './fixtures/fake-observation.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TEAM_DOMAIN = 'https://team.example.com';
const AUD = 'test-aud-observation';
const OBSERVATION = 'https://observation.example.com';

describe('GET /api/v1/my-turn', () => {
  let script: string;
  let privateKey: CryptoKey;
  let jwks: string;
  let scenario = 'empty';
  let calls: string[] = [];
  let logs = '';
  const running: Miniflare[] = [];

  async function start(bindings: Record<string, string>) {
    const mf = new Miniflare({
      modules: true,
      script,
      compatibilityDate: '2026-08-06',
      d1Databases: { DB: 'db' },
      r2Buckets: { BLOBS: 'blobs' },
      durableObjects: {
        UserSyncDO: { className: 'UserSyncDO', useSQLite: true },
        ProjectScopeDO: { className: 'ProjectScopeDO', useSQLite: true },
      },
      bindings: { CF_ACCESS_TEAM_DOMAIN: TEAM_DOMAIN, CF_ACCESS_AUD: AUD, ...bindings },
      handleRuntimeStdio(stdout: NodeJS.ReadableStream, stderr: NodeJS.ReadableStream) {
        stdout.on('data', (d: Buffer) => { logs += d; });
        stderr.on('data', (d: Buffer) => { logs += d; });
      },
      async outboundService(request: { url: string; headers: Iterable<[string, string]> }) {
        const url = new URL(request.url);
        if (url.href === `${TEAM_DOMAIN}/cdn-cgi/access/certs`) return new Response(jwks, { headers: { 'content-type': 'application/json' } });
        calls.push(url.href);
        const answer = await answerAsObservation(scenario, url.pathname, Object.fromEntries(request.headers));
        return new Response(answer.body, { status: answer.status, headers: answer.headers });
      },
    });
    running.push(mf);
    await mf.ready;
    const db = await mf.getD1Database('DB');
    for (const file of readdirSync(path.join(root, 'worker/db/migrations')).sort().filter((f) => f.endsWith('.sql'))) {
      const sql = readFileSync(path.join(root, 'worker/db/migrations', file), 'utf8').split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
      for (const stmt of sql.split(';').map((s) => s.trim()).filter(Boolean)) await db.prepare(stmt).run();
    }
    return mf;
  }

  const sign = (claims: Record<string, string>) =>
    new SignJWT(claims).setProtectedHeader({ alg: 'RS256', kid: 'k' }).setIssuer(TEAM_DOMAIN).setAudience(AUD).setIssuedAt().setExpirationTime('10m').sign(privateKey);

  async function read(mf: Miniflare, claims: Record<string, string> | null = { email: 'person@example.com', sub: 's' }) {
    calls = [];
    const headers: Record<string, string> = claims ? { 'Cf-Access-Jwt-Assertion': await sign(claims) } : {};
    const res = await mf.dispatchFetch('http://localhost/api/v1/my-turn', { headers });
    const text = await res.text();
    return { status: res.status, headers: [...res.headers].join('\n'), text, json: JSON.parse(text) as any };
  }

  let connected: Miniflare;
  let unconnected: Miniflare;

  beforeAll(async () => {
    const pair = await generateKeyPair('RS256');
    privateKey = pair.privateKey;
    jwks = JSON.stringify({ keys: [{ ...(await exportJWK(pair.publicKey)), kid: 'k', alg: 'RS256', use: 'sig' }] });
    const built = await esbuild.build({
      entryPoints: [path.join(root, 'worker/src/index.ts')], write: false, bundle: true, format: 'esm', target: 'es2024',
      platform: 'browser', conditions: ['workerd', 'worker', 'browser'], external: ['cloudflare:*'],
    });
    script = built.outputFiles[0].text;
    [connected, unconnected] = await Promise.all([
      start({ OBSERVATION_URL: `${OBSERVATION}/`, OBSERVATION_CLIENT_ID: CLIENT_ID, OBSERVATION_CLIENT_SECRET: SECRET, YONABE_URL: 'https://yonabe.example.com' }),
      start({}),
    ]);
  }, 60_000);

  afterAll(async () => { await Promise.all(running.map((mf) => mf.dispose())); });

  it('needs a signed-in person', async () => {
    expect((await read(connected, null)).status).toBe(401);
    expect((await read(connected, { common_name: 'a-service' })).status).toBe(403);
    expect(calls).toEqual([]);
  });

  it('is off without OBSERVATION_URL, and asks nobody', async () => {
    const { status, json } = await read(unconnected);
    expect(status).toBe(200);
    expect(json).toEqual({ conversationsUrl: null, state: 'off' });
    expect(calls).toEqual([]);
  });

  it('says so when the token is missing or the address is not https', async () => {
    for (const bindings of [{ OBSERVATION_URL: OBSERVATION }, { OBSERVATION_URL: 'http://observation.example.com', OBSERVATION_CLIENT_ID: CLIENT_ID, OBSERVATION_CLIENT_SECRET: SECRET }]) {
      const { json } = await read(await start(bindings as Record<string, string>));
      expect(json).toEqual({ conversationsUrl: null, state: 'failed', reason: 'misconfigured' });
      expect(calls).toEqual([]);
    }
  }, 30_000);

  it('reads nothing waiting as an empty list', async () => {
    scenario = 'empty';
    expect((await read(connected)).json).toEqual({ conversationsUrl: 'https://yonabe.example.com', state: 'ready', items: [], truncated: false });
  });

  it('puts approvals, reviews, questions and recent failures in decide, and unfinished runs in running', async () => {
    scenario = 'many';
    const { json, headers } = await read(connected);
    expect(headers).toContain('no-store');
    expect(calls).toHaveLength(3);
    expect(calls).toContain(`${OBSERVATION}/api/interventions?status=pending&limit=200`);
    expect(json.items.map((i: any) => [i.lane, i.kind, i.id])).toEqual([
      ['decide', 'approval', 'intervention:h_000000000001:1:approval'],
      ['decide', 'question', 'intervention:h_000000000002:7:question'],
      ['decide', 'review', 'intervention:h_000000000002:9:review'],
      ['running', 'run', 'execution:h_000000000002:1'],
      ['running', 'run', 'execution:h_000000000002:2'],
      ['decide', 'failed', 'execution:h_000000000002:3'],
    ]);
    const [approval, question] = json.items;
    expect(approval.url).toBe(`${OBSERVATION}/inbox/h_000000000001%3A1%3Aapproval`);
    expect(approval.request.fields.map((f: any) => f.name)).toEqual(['channel', 'text']);
    expect(approval.request).not.toHaveProperty('headers');
    expect(question.conversationUrl).toBe('https://yonabe.example.com/threads/run_7');
    expect(json.items[5]).toMatchObject({ title: 'Fix a labelled issue', error: 'The target answered 500 three times.', url: `${OBSERVATION}/executions/h_000000000002%3A3` });
  });

  const shown = (json: any) => json.items.map((i: any) => [i.lane, i.kind, i.id.replace(/^execution:/, '')]);

  it('titles the production list by its work: five failures of three issues are three items', async () => {
    scenario = 'limited';
    const { json } = await read(connected);
    expect(json.items.map((i: any) => [i.title, i.repo, i.failures, typeof i.retryAt])).toEqual([
      ['Dates are one day off in the weekly report', 'example/app', 1, 'object'],
      ['Export fails on large files', 'example/app', 3, 'string'],
      ['Typo on the sign-in page', 'example/site', 1, 'string'],
    ]);
    expect(json.items[1]).toMatchObject({
      id: 'execution:h_000000000002:4', lane: 'decide', kind: 'failed', hookName: 'Fix a labelled issue',
      source: { title: 'Export fails on large files', url: 'https://github.com/example/app/issues/7' },
    });
    expect(Date.parse(json.items[1].retryAt)).toBeGreaterThan(Date.now());
    expect(Date.parse(json.items[1].failedAt)).toBeLessThan(Date.now());
  });

  it('keeps what an older observation answers: the hook\'s name, no repository, every run its own item', async () => {
    scenario = 'many';
    const failed = (await read(connected)).json.items[5];
    expect(failed).toMatchObject({ title: 'Fix a labelled issue', hookName: 'Fix a labelled issue', repo: null, source: null, retryAt: null, failures: 1 });
  });

  it('reads null in any of the new fields, and never groups runs without a resource', async () => {
    scenario = 'partial';
    const { json } = await read(connected);
    expect(json.items.map((i: any) => [i.title, i.source?.url ?? null, i.repo, i.retryAt, i.error])).toEqual([
      ['Fix a labelled issue', null, null, null, 'Claude API rate limit reached. Try again later.'],
      ['A deleted hook', null, null, null, 'Claude API rate limit reached. Try again later.'],
      [null, null, null, null, 'Claude API rate limit reached. Try again later.'],
      ['Fix a labelled issue', null, null, null, 'no_reply'],
      ['A question by mail', null, null, null, 'Claude API rate limit reached. Try again later.'],
    ]);
  });

  it.each([
    ['repeated', [['decide', 'failed', 'h_000000000002:3']]],
    ['another-hook', [['decide', 'failed', 'h_000000000002:3'], ['decide', 'failed', 'h_000000000002:2'], ['decide', 'failed', 'h_000000000002:1']]],
    ['recovered', []],
    ['failed-after-success', [['decide', 'failed', 'h_000000000002:4']]],
    ['running-again', [['running', 'run', 'h_000000000002:2']]],
    ['not-run-again', [['decide', 'failed', 'h_000000000002:1']]],
    ['old-run-retried', [['running', 'run', 'h_000000000002:1']]],
  ])('%s: the newest run that did work stands for the hook and the resource', async (name, items) => {
    scenario = name;
    expect(shown((await read(connected)).json)).toEqual(items);
  });

  it('counts the failures since the last success only', async () => {
    scenario = 'failed-after-success';
    expect((await read(connected)).json.items[0].failures).toBe(2);
  });

  it('gives a retried run that fails again a later failure time under the same id', async () => {
    scenario = 'repeated';
    const [before] = (await read(connected)).json.items;
    scenario = 'failed-later';
    const [after] = (await read(connected)).json.items;
    expect(after.id).toBe(before.id);
    expect(Date.parse(after.failedAt)).toBeGreaterThan(Date.parse(before.failedAt));
  });

  it('gives an answer in observation the repository of its run', async () => {
    scenario = 'asked';
    expect((await read(connected)).json.items.map((i: any) => [i.kind, i.repo])).toEqual([['question', 'example/app']]);
  });

  it('puts 200 failures of 100 issues in 100 items, from one page', async () => {
    scenario = 'full-failures';
    const { json } = await read(connected);
    expect(json.items).toHaveLength(100);
    expect(json.items.every((i: any) => i.failures === 2)).toBe(true);
    expect(json.truncated).toBe(true);
    expect(calls).toHaveLength(3);
  });

  it.each([
    ['timeout', 'timeout'], ['down', 'unreachable'], ['forbidden', 'refused'], ['unauthorized', 'refused'], ['login', 'refused'], ['html', 'unreadable'],
  ])('%s is reported as %s, asked once', async (name, reason) => {
    scenario = name;
    const { status, json } = await read(connected);
    expect(status).toBe(200);
    expect(json).toEqual({ conversationsUrl: 'https://yonabe.example.com', state: 'failed', reason });
    expect(calls).toHaveLength(3);
  }, 20_000);

  it.each([['many', false], ['full-inbox', true], ['long-history', true]])('%s: older items were left out is %s', async (name, truncated) => {
    scenario = name;
    expect((await read(connected)).json.truncated).toBe(truncated);
  });

  it('passes outside text on as text and drops links that are not http', async () => {
    scenario = 'hostile';
    const [item, failed] = (await read(connected)).json.items;
    expect(failed).toMatchObject({ title: HOSTILE, hookName: HOSTILE, repo: HOSTILE, error: HOSTILE, source: { title: HOSTILE, url: null } });
    expect(item.title).toBe(HOSTILE);
    expect(item.source).toEqual({ title: HOSTILE, url: null });
    expect(item.conversationUrl).toBeNull();
    expect(item.artifacts).toEqual([]);
  });

  it('never gives the browser or the log the service token', async () => {
    for (const name of ['empty', 'many', 'down', 'forbidden', 'unauthorized', 'login', 'html', 'hostile', 'limited', 'partial', 'full-failures']) {
      scenario = name;
      const { text, headers } = await read(connected);
      for (const secret of [SECRET, CLIENT_ID]) expect(`${headers}\n${text}`).not.toContain(secret);
    }
    expect(logs).not.toContain(SECRET);
  });
});
