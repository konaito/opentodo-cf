import { appendFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

const COOKIE = 'CF_Authorization';
const LOGIN = '/cdn-cgi/access/login';
const LOGOUT = '/cdn-cgi/access/logout';

const cookieOf = (header) =>
  (header ?? '')
    .split(';')
    .map((part) => part.trim().split('='))
    .find(([name]) => name === COOKIE)?.[1];

// The app signs out here, then on the team's domain, which returns to the app.
// That domain does not exist locally, so its own returnTo is followed at once.
function afterSignOut(target, teamDomain, host) {
  if (!target?.startsWith(`${teamDomain}${LOGOUT}`)) return '/';
  const back = new URL(new URL(target).searchParams.get('returnTo') ?? '/', `http://${host}`);
  return back.host === host ? localPath(back.pathname) : '/';
}

function localPath(target) {
  return target && target.startsWith('/') && !target.startsWith('//') ? target : '/';
}

// Cloudflare Access answers a request without its cookie with a redirect to the
// team's sign-in page, on another origin. The person here is always let in, so a
// page load comes back with the cookie at once; everything else stays refused.
export function createFakeAccess(teamDomain, session = randomBytes(16).toString('hex')) {
  return function gate({ url, headers }) {
    const { pathname, searchParams } = new URL(url, 'http://local.invalid');
    const signedIn = cookieOf(headers.cookie) === session;
    if (pathname === LOGIN) {
      return {
        status: 302,
        signedIn,
        headers: {
          Location: localPath(searchParams.get('redirect_url')),
          'Set-Cookie': `${COOKIE}=${session}; Path=/; HttpOnly; SameSite=Lax`,
          'Cache-Control': 'no-store',
        },
      };
    }
    if (pathname === LOGOUT) {
      return {
        status: 302,
        signedIn,
        headers: {
          Location: afterSignOut(searchParams.get('returnTo'), teamDomain, headers.host),
          'Set-Cookie': `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`,
          'Cache-Control': 'no-store',
        },
      };
    }
    if (headers['cf-access-client-id'] || signedIn) return { signedIn };
    const back = encodeURIComponent(url);
    const Location =
      headers['sec-fetch-mode'] === 'navigate'
        ? `${LOGIN}?redirect_url=${back}`
        : `${teamDomain}${LOGIN}/local?redirect_url=${back}`;
    return { status: 302, signedIn, headers: { Location, 'Cache-Control': 'no-store' } };
  };
}

export function createRequestLog(file) {
  if (!file) return () => {};
  return (entry) => appendFileSync(file, `${JSON.stringify({ at: Date.now(), ...entry })}\n`);
}
