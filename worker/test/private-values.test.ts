import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OWN_FILES = ['worker', '.claude/skills/verify-opentodo-cf', '.github/README.md', '.github/README.ja.md', '.github/workflows', 'CLOUDFLARE.md', 'CLAUDE.md', ':!worker/bun.lock'];
const REPOSITORY_LINK = /https:\/\/github\.com\/[A-Za-z0-9-]+\/(opentodo-cf|observation|yonabe)\b/g;

const SHAPES: [string, RegExp][] = [
  ['a 32 or 64 digit ID', /(?<![0-9a-f])(?!([0-9a-f])\1+(?![0-9a-f]))(?:[0-9a-f]{64}|[0-9a-f]{32})(?![0-9a-f])/],
  ['a UUID', /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/],
  ['a workers.dev name', /(?<![a-z0-9-])(?!example\.)[a-z0-9-]+\.workers\.dev/],
  ['an Access team name', /(?<![a-z0-9-])(?!example\.)[a-z0-9-]+\.cloudflareaccess\.com/],
  ['an email address', /[A-Za-z0-9._%+-]+@(?!example\.)[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.(?:com|net|org|jp|dev|io|ac|me)\b/],
  ['a local path', /\/Users\/[A-Za-z0-9._-]+|\/home\/[a-z0-9._-]+|~\/Documents/],
  ['a secret', /sk-ant-[a-z]+\d*-[A-Za-z0-9_-]{24,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----/],
];

function findPrivateValues(text: string, own: string[]): string[] {
  return text.split('\n').flatMap((raw, index) => {
    const line = raw.replace(REPOSITORY_LINK, '');
    const shapes = SHAPES.filter(([, shape]) => shape.test(line)).map(([what]) => what);
    const words = own.flatMap((word, n) => (line.toLowerCase().includes(word.toLowerCase()) ? [`entry ${n + 1} of .private-values`] : []));
    return [...shapes, ...words].map((what) => `${index + 1}: ${what}`);
  });
}

test('no value of a real deployment is in the files this fork owns', () => {
  const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...OWN_FILES], { cwd: root, encoding: 'utf8' })
    .split('\0')
    .filter((file) => file && existsSync(path.join(root, file)));
  expect(files.length).toBeGreaterThan(40);
  const list = path.join(root, '.private-values');
  const own = existsSync(list) ? readFileSync(list, 'utf8').split('\n').map((line) => line.trim()).filter(Boolean) : [];
  expect(files.flatMap((file) => findPrivateValues(readFileSync(path.join(root, file), 'utf8'), own).map((found) => `${file}:${found}`))).toEqual([]);
});

test('the check finds each kind of value and passes the example ones', () => {
  const hex = '9f'.repeat(16);
  const uuid = [8, 4, 4, 4, 12].map((length) => '9f'.repeat(length / 2)).join('-');
  const real = [hex, hex + hex, uuid, `app.my-team.${'workers'}.dev`, `acme.${'cloudflareaccess'}.com`, `someone@${'mail'}.com`, `/${'Users'}/someone/x`, `ghp_${'a'.repeat(36)}`, 'Own.Example'];
  for (const value of real) expect([value, findPrivateValues(value, ['own.example']).length]).toEqual([value, 1]);
  const examples = ['0'.repeat(32), 'b'.repeat(64), 'https://example.cloudflareaccess.com', 'me@example.com', 'https://github.com/someone/opentodo-cf.git'];
  expect(findPrivateValues(examples.join('\n'), ['someone'])).toEqual([]);
});
