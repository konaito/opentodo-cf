import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { UNAVAILABLE } from '../lib/unavailable.ts';
import { startWorker, type TestWorker } from './fixtures/startWorker.ts';

let worker: TestWorker;
let alice: string;
const status = (jwt = alice) => worker.call('/api/v1/auth/status', { jwt }).then((r) => r.json);

beforeAll(async () => {
  worker = await startWorker('unavailable');
  alice = await worker.person('alice@example.com');
});
afterAll(() => worker.stop());

describe('auth/status names what this edition lacks', () => {
  it('lists every name for an account without encryption', async () => {
    expect((await status()).unavailable).toEqual(Object.keys(UNAVAILABLE));
  });

  it('says nothing before sign-in, so the app keeps what it remembers', async () => {
    const { json } = await worker.call('/api/v1/auth/status');
    expect(json.authenticated).toBe(false);
    expect(json).not.toHaveProperty('unavailable');
  });

  it('does not take encryption from an account that has a key record', async () => {
    const jwt = await worker.person('encrypted@example.com');
    await worker.call('/api/v1/me/encryption', { jwt, method: 'PUT', body: { version: 1 } });
    const { unavailable, encryption } = await status(jwt);
    expect(encryption).toMatchObject({ version: 1 });
    expect(unavailable).toEqual(Object.keys(UNAVAILABLE).filter((name) => name !== 'encryption'));
  });

  it('answers a missing endpoint with 404 instead of taking the write', async () => {
    for (const path of ['/api/v1/push/subscriptions', '/api/v1/notification-channels', '/api/v1/import', '/api/v1/tokens']) {
      expect((await worker.call(path, { jwt: alice, body: {} })).status, path).toBe(404);
    }
  });

  it('exports JSON for format=zip, which is why the app leaves the ZIP out', async () => {
    const answer = await worker.call('/api/v1/export?format=zip', { jwt: alice });
    expect(answer.headers.get('content-type')).toContain('application/json');
  });

  it('keeps routines in the export', async () => {
    const made = await worker.call('/api/v1/rules', { jwt: alice, body: { name: 'Water the plants' } });
    expect(made.status).toBe(201);
    const answer = await worker.call('/api/v1/export', { jwt: alice });
    expect(answer.text).toContain('Water the plants');
  });
});
