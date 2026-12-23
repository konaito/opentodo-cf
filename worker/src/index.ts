import type { Env } from './types.ts';
import { app } from './app.ts';

export { UserSyncDO } from './do/userSyncDO.ts';
export { ProjectScopeDO } from './do/projectScopeDO.ts';

const isClientRoute = (pathname: string) => !pathname.startsWith('/assets/') && !/\.[^/]*$/.test(pathname);

async function serveAsset(request: Request, url: URL, env: Env): Promise<Response> {
  const res = await env.ASSETS.fetch(request);
  if (res.status !== 404 || !isClientRoute(url.pathname)) return new Response(res.body, res);
  const page = await env.ASSETS.fetch(new Request(new URL('/index.html', url), request));
  const out = new Response(page.body, page);
  out.headers.set('Cache-Control', 'no-cache, no-transform');
  return out;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/') || url.pathname === '/healthz' || url.pathname.startsWith('/__void/')) {
      return app.fetch(request, env, ctx);
    }
    const out = await serveAsset(request, url, env);
    out.headers.set('X-Robots-Tag', 'noindex, nofollow');
    return out;
  },
} satisfies ExportedHandler<Env>;
