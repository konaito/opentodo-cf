import { execSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, unlinkSync, writeFileSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import * as esbuild from 'esbuild';
import { loadAndParseConfig, SettingsSchema } from '@cloudflare/config';
import {
  cleanBuildOutputDir,
  getWorkerBundleDir,
  writeAssets,
  writeRootConfig,
  writeWorkerConfig,
} from '@cloudflare/build-output-utils';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const modeArg = process.argv.includes('--mode') ? process.argv[process.argv.indexOf('--mode') + 1] : undefined;
const isPreview = process.env.CLOUDFLARE_PREVIEW_BUILD === 'true';

async function main() {
  // 1. Build web PWA into internal/web/dist
  const webNm = path.join(root, 'web/node_modules');
  if (!existsSync(webNm)) {
    throw new Error('web/node_modules is missing. Run `npm --prefix web ci` first.');
  }
  console.log('[build] Building web frontend...');
  execSync('npm --prefix web run build', { cwd: root, stdio: 'inherit' });

  // 2. Prepare uncompressed Workers Assets copy in .cloudflare/web-dist
  const webDist = path.join(root, 'internal/web/dist');
  const stageDir = path.join(root, '.cloudflare/web-dist');
  rmSync(stageDir, { recursive: true, force: true });
  mkdirSync(stageDir, { recursive: true });
  cpSync(webDist, stageDir, { recursive: true });

  const assetsDir = path.join(stageDir, 'assets');
  if (existsSync(assetsDir)) {
    for (const name of readdirSync(assetsDir)) {
      if (!name.endsWith('.gz')) continue;
      const gzPath = path.join(assetsDir, name);
      const rawPath = gzPath.slice(0, -3);
      writeFileSync(rawPath, gunzipSync(readFileSync(gzPath)));
      unlinkSync(gzPath);
    }
  }

  writeFileSync(
    path.join(stageDir, '_headers'),
    [
      '/*',
      '  X-Robots-Tag: noindex, nofollow',
      '  X-Content-Type-Options: nosniff',
      '  Referrer-Policy: no-referrer',
      '',
    ].join('\n'),
  );

  // 3. Parse cloudflare.config.ts
  const configPath = path.join(root, 'cloudflare.config.ts');
  const parsed = await loadAndParseConfig(configPath, { isPreview, mode: modeArg });
  const workerConfig = parsed.config.worker;
  if (!workerConfig) {
    throw new Error('cloudflare.config.ts must define `worker`');
  }

  // 4. Write Build Output Specification tree (.cloudflare/output/v1)
  await cleanBuildOutputDir(root);
  const bundleDir = getWorkerBundleDir(root);
  mkdirSync(bundleDir, { recursive: true });

  console.log('[build] Bundling Worker with esbuild...');
  await esbuild.build({
    entryPoints: [path.join(root, 'worker/src/index.ts')],
    outfile: path.join(bundleDir, 'index.js'),
    bundle: true,
    format: 'esm',
    target: 'es2024',
    platform: 'browser',
    conditions: ['workerd', 'worker', 'browser'],
    external: ['cloudflare:*'],
    minify: true,
    sourcemap: true,
  });

  const settings = SettingsSchema.parse(parsed.config);
  await writeRootConfig({
    root,
    settings,
    buildContext: { isPreview, ...(modeArg ? { mode: modeArg } : {}) },
    producer: { name: 'opentodo-cf-build', version: '1.0.0' },
  });

  await writeWorkerConfig({
    root,
    config: workerConfig,
    manifest: {
      type: 'complete',
      mainModule: 'index.js',
      modules: { 'index.js': { type: 'esm' } },
    },
  });

  await writeAssets({
    root,
    sourceDirectory: stageDir,
  });

  console.log('[build] Build Output written cleanly to .cloudflare/output/v1');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
