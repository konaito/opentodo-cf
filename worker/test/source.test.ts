import { rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { SOURCE_PATH } from '../../web/src/lib/website.ts';
import { EXAMPLE_FILE, readSettings, workerVars } from '../lib/settings.ts';

const dir = fileURLToPath(new URL('../.cloudflare/test-source', import.meta.url));
const bundle = path.join(dir, 'worker.mjs');

beforeAll(() =>
  esbuild.build({
    entryPoints: [fileURLToPath(new URL('../src/index.ts', import.meta.url))],
    outfile: bundle,
    bundle: true,
    format: 'esm',
    target: 'es2024',
    conditions: ['workerd', 'worker', 'browser'],
    external: ['cloudflare:*'],
  }),
);
afterAll(() => rmSync(dir, { recursive: true, force: true }));

test.each([
  ['the default', undefined, 'https://github.com/konaito/opentodo-cf'],
  ['sourceUrl of the settings file', 'https://git.example.com/me/my-fork', 'https://git.example.com/me/my-fork'],
])('the source links of the app lead to %s', async (_name, sourceUrl, expected) => {
  const mf = new Miniflare({
    modules: true,
    scriptPath: bundle,
    compatibilityDate: '2026-08-06',
    durableObjects: { UserSyncDO: { className: 'UserSyncDO', useSQLite: true }, ProjectScopeDO: { className: 'ProjectScopeDO', useSQLite: true } },
    bindings: workerVars({ ...readSettings(EXAMPLE_FILE), sourceUrl }),
  });
  try {
    const res = await mf.dispatchFetch(`http://localhost${SOURCE_PATH}`, { redirect: 'manual' });
    expect([res.status, res.headers.get('Location')]).toEqual([302, expected]);
  } finally {
    await mf.dispose();
  }
});
