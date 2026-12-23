import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { EXAMPLE_FILE, parseSettings, readSettings, type Settings, voidConfig, workerVars } from '../lib/settings.ts';

const dir = mkdtempSync(path.join(tmpdir(), 'opentodo-settings-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const minimal: Settings = {
  name: 'todo',
  accountId: 'a'.repeat(32),
  domain: 'todo.my-own.test',
  access: { teamDomain: 'https://example.cloudflareaccess.com', aud: 'b'.repeat(64), allowedEmails: ['me@example.com'] },
};

describe('opentodo.config.json', () => {
  test('a missing file says which file to copy', () => {
    expect(() => readSettings(path.join(dir, 'none.json'))).toThrow(/does not exist\. Copy worker\/opentodo\.config\.example\.json/);
  });

  test('every missing setting is listed at once', () => {
    const message = (() => {
      try {
        parseSettings({});
      } catch (err) {
        return String(err);
      }
    })();
    for (const at of ['name', 'accountId', 'domain', 'access.teamDomain', 'access.aud', 'access.allowedEmails']) {
      expect(message).toContain(`- ${at} is missing`);
    }
  });

  test('a misspelled key, an empty list of emails and a URL with a path are refused', () => {
    expect(() => parseSettings({ ...minimal, acess: {} })).toThrow('unknown key "acess"');
    expect(() => parseSettings({ ...minimal, access: { ...minimal.access, allowedEmails: [] } })).toThrow('access.allowedEmails must be');
    expect(() => parseSettings({ ...minimal, connections: { observationUrl: 'https://a.example.com/x' } })).toThrow('connections.observationUrl must be');
    expect(() => parseSettings({ ...minimal, connections: { yonabeUrl: 'http://a.example.com' } })).toThrow('connections.yonabeUrl must be');
  });

  test('the example is valid, and a copy with its values left in is refused', () => {
    expect(readSettings(EXAMPLE_FILE).name).toBe('opentodo');
    const copy = path.join(dir, 'copy.json');
    writeFileSync(copy, readFileSync(EXAMPLE_FILE));
    expect(() => readSettings(copy)).toThrow(/accountId still has the example value[\s\S]*access\.allowedEmails still has/);
  });

  test('resources take their names from the Worker, and an existing database keeps its ID', () => {
    const cloudflare = voidConfig(minimal).cloudflare!;
    expect(cloudflare.d1_databases).toEqual([{ binding: 'DB', database_name: 'todo-db' }]);
    expect(cloudflare.r2_buckets).toEqual([{ binding: 'BLOBS', bucket_name: 'todo-blobs' }]);
    expect(cloudflare).toMatchObject({ workers_dev: false, preview_urls: false, routes: [{ pattern: 'todo.my-own.test', custom_domain: true }] });
    const databaseId = ['c'.repeat(8), 'c'.repeat(4), 'c'.repeat(4), 'c'.repeat(4), 'c'.repeat(12)].join('-');
    expect(voidConfig({ ...minimal, databaseId }).cloudflare!.d1_databases).toEqual([{ binding: 'DB', database_name: 'todo-db', database_id: databaseId }]);
  });

  test('connections reach the Worker only when they are set', () => {
    expect(Object.keys(workerVars(minimal))).not.toEqual(expect.arrayContaining(['OBSERVATION_URL']));
    expect(workerVars(minimal)).not.toHaveProperty('YONABE_URL');
    expect(workerVars({ ...minimal, connections: { observationUrl: 'https://o.example.com', yonabeUrl: 'https://y.example.com' } })).toMatchObject({
      OBSERVATION_URL: 'https://o.example.com',
      YONABE_URL: 'https://y.example.com',
    });
  });

  test('sourceUrl reaches the Worker, and only as an https address', () => {
    expect(workerVars(minimal)).not.toHaveProperty('SOURCE_URL');
    expect(workerVars({ ...minimal, sourceUrl: 'https://git.example.com/me/my-fork' }).SOURCE_URL).toBe('https://git.example.com/me/my-fork');
    for (const sourceUrl of ['http://git.example.com/me', 'javascript:alert(1)', 'my-fork']) {
      expect(() => parseSettings({ ...minimal, sourceUrl })).toThrow('sourceUrl must be');
    }
  });

  test('"everyone" leaves the choice to Access', () => {
    expect(workerVars(minimal).ACCESS_ALLOWED_EMAILS).toBe('me@example.com');
    expect(workerVars({ ...minimal, access: { ...minimal.access, allowedEmails: 'everyone' } })).not.toHaveProperty('ACCESS_ALLOWED_EMAILS');
  });

  test('lets agents in only for the Client IDs that are listed', () => {
    const withIds = (agentClientIds: unknown) => ({ ...minimal, access: { ...minimal.access, agentClientIds } });
    const id = `${'0'.repeat(32)}.access`;
    expect(workerVars(parseSettings(withIds([id, id])))).toMatchObject({ AGENT_CLIENT_IDS: `${id},${id}` });
    for (const off of [minimal, withIds([])]) expect(workerVars(parseSettings(off))).not.toHaveProperty('AGENT_CLIENT_IDS');
    for (const bad of ['x', ['x'], ['everyone'], [id.slice(0, 32)], [5]]) expect(() => parseSettings(withIds(bad))).toThrow('access.agentClientIds must be');
  });
});
