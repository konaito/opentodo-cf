import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { execSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const webDist = path.join(root, 'internal/web/dist');
const stageDir = path.join(root, 'worker/.void-web');

if (!process.argv.includes('--skip-web-build')) {
  execSync('npm --prefix web run build', { cwd: root, stdio: 'inherit' });
}
if (!existsSync(path.join(webDist, 'index.html'))) {
  throw new Error(`${webDist}/index.html is missing. Build the web app first.`);
}

rmSync(stageDir, { recursive: true, force: true });
mkdirSync(stageDir, { recursive: true });
cpSync(webDist, stageDir, { recursive: true });
rmSync(path.join(stageDir, '.gitkeep'), { force: true });

const assetsDir = path.join(stageDir, 'assets');
if (existsSync(assetsDir)) {
  for (const name of readdirSync(assetsDir)) {
    if (!name.endsWith('.gz')) continue;
    const gzPath = path.join(assetsDir, name);
    const rawPath = gzPath.slice(0, -3);
    if (!existsSync(rawPath)) writeFileSync(rawPath, gunzipSync(readFileSync(gzPath)));
    unlinkSync(gzPath);
  }
}

// The cache contract of the Go server (internal/web/web.go, signed-web-app D7).
// no-transform also keeps the konaito.com zone's Search for Agents from adding
// <meta name="agent:*"> to the HTML, whose hash is in the signed app list.
const page = 'no-cache, no-transform';
const neverCached = 'no-store, no-transform';
const rules = {
  '/*': ['X-Robots-Tag: noindex, nofollow', 'X-Content-Type-Options: nosniff', 'Referrer-Policy: no-referrer'],
  '/': [`Cache-Control: ${page}`],
  '/index.html': [`Cache-Control: ${page}`],
  '/t.html': [`Cache-Control: ${page}`],
  '/sw.js': [`Cache-Control: ${neverCached}`],
  '/registerSW.js': [`Cache-Control: ${neverCached}`],
  '/app-manifest.json': [`Cache-Control: ${neverCached}`],
  '/assets/*': ['Cache-Control: public, max-age=31536000, immutable'],
};
writeFileSync(
  path.join(stageDir, '_headers'),
  Object.entries(rules).map(([route, headers]) => [route, ...headers.map((h) => `  ${h}`)].join('\n')).join('\n') + '\n',
);

console.log(`[stage-web] ${webDist} -> ${stageDir}`);
