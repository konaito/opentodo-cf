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

// no-transform on the HTML entry points: the konaito.com zone's Search for Agents
// adds <meta name="agent:*"> to HTML, which breaks index.html's hash in the signed
// app manifest (web/src/lib/appInstall.ts).
writeFileSync(
  path.join(stageDir, '_headers'),
  [
    '/*',
    '  X-Robots-Tag: noindex, nofollow',
    '  X-Content-Type-Options: nosniff',
    '  Referrer-Policy: no-referrer',
    '/',
    '  Cache-Control: public, max-age=0, must-revalidate, no-transform',
    '/index.html',
    '  Cache-Control: public, max-age=0, must-revalidate, no-transform',
    '/t.html',
    '  Cache-Control: public, max-age=0, must-revalidate, no-transform',
    '/t',
    '  Cache-Control: public, max-age=0, must-revalidate, no-transform',
    '',
  ].join('\n'),
);

console.log(`[stage-web] ${webDist} -> ${stageDir}`);
