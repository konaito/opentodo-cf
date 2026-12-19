import type { MiddlewareHandler } from 'hono';
import type { Env } from './types.ts';

export function isKillSwitchActive(env: Env): boolean {
  return env.KILL_SWITCH === '1' || env.KILL_SWITCH === 'true';
}

export const securityHeadersMiddleware: MiddlewareHandler<{ Bindings: Env }> = async (c, next) => {
  await next();
  c.res.headers.set('X-Robots-Tag', 'noindex, nofollow');
  c.res.headers.set('X-Content-Type-Options', 'nosniff');
  c.res.headers.set('Referrer-Policy', 'no-referrer');
  c.res.headers.set('X-Frame-Options', 'DENY');
};
