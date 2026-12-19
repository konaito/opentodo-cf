import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { Miniflare } from 'miniflare';
import voidConfig from '../void.config.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const INDEX = '<!doctype html><html><head></head><body><div id=root></div></body></html>';
const TASK_PAGE = '<!doctype html><html><head></head><body>task</body></html>';

describe('static assets are served as the signed app list expects (signed-web-app D7)', () => {
  let mf: Miniflare;
  let baseUrl: string;
  const tmpDir = path.join(root, 'worker/.cloudflare/test-assets');

  beforeAll(async () => {
    rmSync(tmpDir, { recursive: true, force: true });
    const assetsDir = path.join(tmpDir, 'assets');
    mkdirSync(path.join(assetsDir, 'assets'), { recursive: true });
    writeFileSync(path.join(assetsDir, 'index.html'), INDEX);
    writeFileSync(path.join(assetsDir, 't.html'), TASK_PAGE);
    writeFileSync(path.join(assetsDir, 'sw.js'), 'self.x = 1');
    writeFileSync(path.join(assetsDir, 'assets/main-abc.js'), 'console.log(1)');
    const bundleFile = path.join(tmpDir, 'worker.mjs');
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
    const assets = voidConfig.cloudflare?.assets as { html_handling: string; not_found_handling: string };
    mf = new Miniflare({
      modules: true,
      scriptPath: bundleFile,
      compatibilityDate: '2026-08-06',
      assets: {
        directory: assetsDir,
        binding: 'ASSETS',
        routerConfig: { has_user_worker: true, invoke_user_worker_ahead_of_assets: true },
        assetConfig: {
          html_handling: assets.html_handling as 'none',
          not_found_handling: assets.not_found_handling as 'single-page-application',
        },
      },
      d1Databases: { DB: 'test-db' },
      r2Buckets: { BLOBS: 'test-blobs' },
      durableObjects: {
        UserSyncDO: { className: 'UserSyncDO', useSQLite: true },
        ProjectScopeDO: { className: 'ProjectScopeDO', useSQLite: true },
      },
      bindings: { CF_ACCESS_TEAM_DOMAIN: 'https://example.cloudflareaccess.com', CF_ACCESS_AUD: 'aud' },
    });
    baseUrl = (await mf.ready).origin;
  });

  afterAll(async () => {
    await mf?.dispose();
    rmSync(tmpDir, { recursive: true, force: true });
  });

  async function get(p: string, navigate = false) {
    const res = await fetch(baseUrl + p, {
      redirect: 'manual',
      headers: navigate ? { 'Sec-Fetch-Mode': 'navigate', Accept: 'text/html' } : {},
    });
    return { status: res.status, body: await res.text() };
  }

  it('answers the files of the signed list by name with 200, never a redirect', async () => {
    expect(await get('/index.html')).toEqual({ status: 200, body: INDEX });
    expect(await get('/t.html')).toEqual({ status: 200, body: TASK_PAGE });
    expect((await get('/sw.js')).status).toBe(200);
  });

  it('serves the page for the root and client routes', async () => {
    expect(await get('/')).toEqual({ status: 200, body: INDEX });
    expect(await get('/today', true)).toEqual({ status: 200, body: INDEX });
    expect(await get('/projects/abc')).toEqual({ status: 200, body: INDEX });
  });

  it('answers a missing file with 404, not the page', async () => {
    expect((await get('/assets/main-old.js')).status).toBe(404);
    expect((await get('/missing.png')).status).toBe(404);
    expect((await get('/assets/main-abc.js')).status).toBe(200);
  });
});
