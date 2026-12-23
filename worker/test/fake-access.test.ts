import { describe, expect, it } from 'vitest';
import { createFakeAccess } from '../scripts/fake-access.mjs';

const TEAM = 'https://example.cloudflareaccess.com';
const gate = createFakeAccess(TEAM, 'session');
const ask = (url: string, headers: Record<string, string> = {}) => gate({ url, headers });

describe('the stand-in for Access in local development', () => {
  it('sends a request without the cookie to the sign-in of another origin', () => {
    expect(ask('/manifest.webmanifest')).toMatchObject({ status: 302, signedIn: false, headers: { Location: `${TEAM}/cdn-cgi/access/login/local?redirect_url=%2Fmanifest.webmanifest` } });
  });

  it('refuses a cookie it did not give out', () => {
    expect(ask('/api/v1/me', { cookie: 'CF_Authorization=other' }).status).toBe(302);
  });

  it('lets the cookie and a service client through', () => {
    expect(ask('/manifest.webmanifest', { cookie: 'a=b; CF_Authorization=session' })).toEqual({ signedIn: true });
    expect(ask('/api/v1/agent/me', { 'cf-access-client-id': 'id' }).status).toBeUndefined();
  });

  it('signs a page load in and returns to the page', () => {
    expect(ask('/today', { 'sec-fetch-mode': 'navigate' }).headers?.Location).toBe('/cdn-cgi/access/login?redirect_url=%2Ftoday');
    const back = ask('/cdn-cgi/access/login?redirect_url=%2Ftoday');
    expect(back.headers).toMatchObject({ Location: '/today', 'Set-Cookie': expect.stringContaining('CF_Authorization=session') });
  });

  it('signs out and returns to the app', () => {
    const team = `${TEAM}/cdn-cgi/access/logout?returnTo=${encodeURIComponent('http://127.0.0.1:1/api/v1/auth/continue')}`;
    const out = ask(`/cdn-cgi/access/logout?returnTo=${encodeURIComponent(team)}`, { cookie: 'CF_Authorization=session', host: '127.0.0.1:1' });
    expect(out.headers).toMatchObject({ Location: '/api/v1/auth/continue', 'Set-Cookie': expect.stringContaining('Max-Age=0') });
    expect(ask('/cdn-cgi/access/logout?returnTo=https%3A%2F%2Fevil.example', { host: '127.0.0.1:1' }).headers?.Location).toBe('/');
  });

  it('returns only to its own origin', () => {
    expect(ask('/cdn-cgi/access/login?redirect_url=%2F%2Fevil.example').headers?.Location).toBe('/');
  });
});
