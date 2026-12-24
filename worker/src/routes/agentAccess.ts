import type { Context, Hono, MiddlewareHandler } from 'hono';
import { AgentActions, MAX_PAGE, type Outcome } from '../agents/actions.ts';
import { idempotencyKeyIn, InputError, isId, memoIn, newTaskIn, nothingIn, readBody } from '../agents/input.ts';
import { type AgentCaller, callerOfKey, spend } from '../agents/store.ts';
import { type AuthContextVars, isAllowedEmail, resolveAccessCaller } from '../auth.ts';
import { isKillSwitchActive } from '../ratelimit.ts';
import type { Env } from '../types.ts';
import { apiError } from '../utils.ts';

export const AGENT_KEY_HEADER = 'X-OpenTodo-Agent-Key';
const BASE = '/api/v1/agent';

type AgentApp = Hono<{ Bindings: Env; Variables: AuthContextVars }>;
type AgentContext = Context<{ Bindings: Env; Variables: AuthContextVars & { agent: AgentCaller } }>;

const agentClientIds = (env: Env) => (env.AGENT_CLIENT_IDS ?? '').split(',').map((id) => id.trim()).filter(Boolean);
export const isAgentAccessOn = (env: Env) => agentClientIds(env).length > 0;

const requireAgent: MiddlewareHandler<{ Bindings: Env; Variables: AuthContextVars & { agent: AgentCaller } }> = async (c, next) => {
  c.header('Cache-Control', 'no-store');
  const caller = await resolveAccessCaller(c.req.raw, c.env);
  if (!caller) return apiError(c, 401, 'unauthorized', 'Cloudflare Access authentication required');
  if (caller.kind !== 'service' || !agentClientIds(c.env).includes(caller.commonName)) {
    return apiError(c, 403, 'forbidden', 'this Cloudflare Access identity is not one agents may use');
  }

  const now = Date.now();
  const agent = await callerOfKey(c.env.DB, c.req.header(AGENT_KEY_HEADER) ?? null, now);
  if (!agent) return apiError(c, 401, 'invalid_agent_key', `${AGENT_KEY_HEADER} is missing or does not work`);
  if (agent.owner.status !== 'active' || !isAllowedEmail(agent.owner.email, c.env)) {
    return apiError(c, 403, 'forbidden', 'the owner of this key may not use this installation');
  }
  if (agent.encrypted) return apiError(c, 409, 'encryption_enabled', 'the owner of this key uses end-to-end encryption, so agents have no access');

  const isWrite = c.req.method !== 'GET' && c.req.method !== 'HEAD';
  if (isWrite && isKillSwitchActive(c.env)) return apiError(c, 503, 'service_unavailable', 'writes are temporarily paused by the operator');
  const refused = await spend(c.env.DB, agent, isWrite, now);
  if (refused) {
    c.header('Retry-After', String(refused.retryAfter));
    return apiError(c, 429, 'rate_limited', 'too many requests; wait for the seconds in Retry-After');
  }
  c.set('agent', agent);
  return next();
};

function answer(c: Context, outcome: Outcome<unknown>): Response {
  if (!outcome.ok) return apiError(c, outcome.refusal.status, outcome.refusal.code, outcome.refusal.message);
  return c.json(outcome.value as object, outcome.isNew ? 201 : 200);
}

function pageOf(c: Context, allowed: string[] = []) {
  const query = c.req.query();
  const unknown = Object.keys(query).find((name) => !['limit', 'cursor', ...allowed].includes(name));
  if (unknown !== undefined) throw new InputError(`${unknown.slice(0, 64)}: unknown parameter`);
  const limit = query.limit === undefined ? 50 : Number(query.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE) throw new InputError(`limit: must be 1 to ${MAX_PAGE}`);
  return { limit, ...(query.cursor === undefined ? {} : { cursor: query.cursor }) };
}

const handled =
  (run: (c: AgentContext, actions: AgentActions) => Promise<Response>) =>
  async (c: Context): Promise<Response> => {
    try {
      return await run(c as AgentContext, new AgentActions(c.env, (c as AgentContext).get('agent')));
    } catch (err) {
      if (err instanceof InputError) return apiError(c, err.status, err.status === 413 ? 'too_large' : 'invalid_input', err.message);
      throw err;
    }
  };

export function registerAgentAccessRoutes(app: AgentApp): void {
  app.use(BASE, requireAgent as MiddlewareHandler);
  app.use(`${BASE}/*`, requireAgent as MiddlewareHandler);

  app.get(
    `${BASE}/tasks`,
    handled(async (c, actions) => {
      const page = pageOf(c, ['project_id', 'area_id', 'urgent']);
      const { project_id: projectId, area_id: areaId, urgent } = c.req.query();
      if (projectId !== undefined && !isId(projectId)) throw new InputError('project_id: must be a project id');
      if (areaId !== undefined && !isId(areaId)) throw new InputError('area_id: must be an area id');
      if (urgent !== undefined && urgent !== 'true') throw new InputError('urgent: must be true');
      return c.json(await actions.listTasks(page, { projectId, areaId, urgent: urgent === 'true' }));
    }),
  );
  app.post(
    `${BASE}/tasks`,
    handled(async (c, actions) => {
      const key = idempotencyKeyIn(c.req.header('Idempotency-Key'));
      return answer(c, await actions.createTask(newTaskIn(await readBody(c.req.raw)), key));
    }),
  );
  app.get(`${BASE}/tasks/:id`, handled(async (c, actions) => answer(c, await actions.readTask(c.req.param('id')!))));
  app.post(
    `${BASE}/tasks/:id/urgent`,
    handled(async (c, actions) => {
      nothingIn(await readBody(c.req.raw));
      return answer(c, await actions.markUrgent(c.req.param('id')!));
    }),
  );
  app.post(
    `${BASE}/tasks/:id/comments`,
    handled(async (c, actions) => {
      const key = idempotencyKeyIn(c.req.header('Idempotency-Key'));
      return answer(c, await actions.addMemo(c.req.param('id')!, memoIn(await readBody(c.req.raw)), key));
    }),
  );
  for (const [plural, entity] of [
    ['projects', 'project'],
    ['labels', 'label'],
  ] as const) {
    app.get(
      `${BASE}/${plural}`,
      handled(async (c, actions) => {
        const page = pageOf(c);
        const { found, next } = await (entity === 'project' ? actions.listProjects(page) : actions.listLabels(page));
        return c.json({ [plural]: found, next });
      }),
    );
  }

  const refuseRest = (c: Context) => apiError(c, 403, 'forbidden', 'agents may read tasks, add one, mark one urgent and add a comment, and nothing else');
  app.all(BASE, refuseRest);
  app.all(`${BASE}/*`, refuseRest);
}
