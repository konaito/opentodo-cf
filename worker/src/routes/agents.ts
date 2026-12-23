import type { Context, Hono } from 'hono';
import {
  createAgent,
  createToken,
  DEFAULT_EXPIRY_DAYS,
  deleteAgent,
  deleteToken,
  findAgent,
  listAgents,
  listTokens,
  MAX_AGENTS,
  MAX_EXPIRY_DAYS,
  MAX_NAME,
  MAX_TOKENS,
  setAgentDisabled,
} from '../agents/store.ts';
import { type AuthContextVars, requireAuth } from '../auth.ts';
import type { Env } from '../types.ts';
import { apiError, readJsonBody } from '../utils.ts';
import { isAgentAccessOn } from './agentAccess.ts';

const BASE = '/api/v1/agents';
const MAX_BODY = 4 * 1024;

type Vars = { Bindings: Env; Variables: AuthContextVars };

function nameIn(value: unknown): string | null {
  const name = typeof value === 'string' ? value.trim() : '';
  return name && [...name].length <= MAX_NAME && !/[\u0000-\u001f\u007f]/.test(name) ? name : null;
}

export function registerAgentRoutes(app: Hono<Vars>): void {
  const ownerOf = (c: Context<Vars>) => c.get('user')!.id;
  const notFound = (c: Context) => apiError(c, 404, 'not_found', 'agent account not found');
  const badName = (c: Context) => apiError(c, 400, 'invalid_input', `name: must be one line of 1 to ${MAX_NAME} characters`);

  async function refusalToGrant(c: Context<Vars>): Promise<Response | null> {
    if (!isAgentAccessOn(c.env)) return apiError(c, 403, 'agents_not_configured', 'set access.agentClientIds in opentodo.config.json and deploy first');
    const encrypted = await c.env.DB.prepare(`SELECT 1 FROM encryption_keys WHERE user_id = ?1`).bind(ownerOf(c)).first();
    return encrypted ? apiError(c, 409, 'encryption_enabled', 'agents have no access to an account with end-to-end encryption') : null;
  }

  app.get(BASE, requireAuth, async (c) => c.json({ agents: await listAgents(c.env.DB, ownerOf(c)), access: isAgentAccessOn(c.env) ? 'on' : 'off' }));

  app.post(BASE, requireAuth, async (c) => {
    const refusal = await refusalToGrant(c);
    if (refusal) return refusal;
    const name = nameIn((await readJsonBody<{ name?: unknown }>(c.req.raw, MAX_BODY))?.name);
    if (!name) return badName(c);
    const agent = await createAgent(c.env.DB, ownerOf(c), name);
    return agent ? c.json(agent, 201) : apiError(c, 409, 'agent_limit', `at most ${MAX_AGENTS} agent accounts`);
  });

  for (const [action, disabled] of [
    ['disable', true],
    ['reactivate', false],
  ] as const) {
    app.post(`${BASE}/:id/${action}`, requireAuth, async (c) => {
      const agent = await setAgentDisabled(c.env.DB, ownerOf(c), c.req.param('id'), disabled);
      return agent ? c.json(agent) : notFound(c);
    });
  }

  app.delete(`${BASE}/:id`, requireAuth, async (c) => {
    const agent = await findAgent(c.env.DB, ownerOf(c), c.req.param('id'));
    if (!agent) return notFound(c);
    await deleteAgent(c.env.DB, agent.id);
    return c.body(null, 204);
  });

  app.get(`${BASE}/:id/tokens`, requireAuth, async (c) => {
    const agent = await findAgent(c.env.DB, ownerOf(c), c.req.param('id'));
    return agent ? c.json({ tokens: await listTokens(c.env.DB, agent.id) }) : notFound(c);
  });

  app.post(`${BASE}/:id/tokens`, requireAuth, async (c) => {
    const refusal = await refusalToGrant(c);
    if (refusal) return refusal;
    const agent = await findAgent(c.env.DB, ownerOf(c), c.req.param('id'));
    if (!agent) return notFound(c);
    const body = await readJsonBody<{ name?: unknown; scope?: unknown; expiresInDays?: unknown; workspaces?: unknown }>(c.req.raw, MAX_BODY);
    const name = nameIn(body?.name);
    if (!body || !name) return badName(c);
    if (body.scope !== undefined && body.scope !== 'agent') return apiError(c, 400, 'invalid_input', 'scope: must be agent');
    if (body.workspaces !== undefined) return apiError(c, 400, 'invalid_input', 'workspaces: a key cannot be limited to workspaces here');
    const { expiresInDays: days = DEFAULT_EXPIRY_DAYS } = body;
    if (typeof days !== 'number' || !Number.isInteger(days) || days < 1 || days > MAX_EXPIRY_DAYS) {
      return apiError(c, 400, 'invalid_input', `expiresInDays: must be a whole number from 1 to ${MAX_EXPIRY_DAYS}`);
    }
    const made = await createToken(c.env.DB, agent.id, name, days);
    if (!made) return apiError(c, 409, 'token_limit', `at most ${MAX_TOKENS} keys for one agent`);
    c.header('Cache-Control', 'no-store');
    return c.json(made, 201);
  });

  app.delete(`${BASE}/:id/tokens/:tokenId`, requireAuth, async (c) => {
    const agent = await findAgent(c.env.DB, ownerOf(c), c.req.param('id'));
    if (!agent || !(await deleteToken(c.env.DB, agent.id, c.req.param('tokenId')))) return notFound(c);
    return c.body(null, 204);
  });
}
