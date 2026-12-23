import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { defineConfig } from 'void/config';

export const CONFIG_NAME = 'opentodo.config.json';
const CONFIG_FILE = fileURLToPath(new URL(`../${CONFIG_NAME}`, import.meta.url));
export const EXAMPLE_FILE = fileURLToPath(new URL('../opentodo.config.example.json', import.meta.url));

export interface Settings {
  name: string;
  accountId: string;
  domain: string;
  database?: string;
  databaseId?: string;
  bucket?: string;
  access: { teamDomain: string; aud: string; allowedEmails: string[] | 'everyone'; agentClientIds?: string[] };
  connections?: { observationUrl?: string; yonabeUrl?: string };
  limits?: { attachmentBytes?: number; attachmentQuotaBytes?: number; opsPerUser?: number };
  sourceUrl?: string;
  killSwitch?: boolean;
}

export const ASSET_ROUTING = { html_handling: 'none', not_found_handling: 'none' } as const;
export const DEFAULT_LIMITS = {
  attachmentBytes: 10 * 1024 * 1024,
  attachmentQuotaBytes: 100 * 1024 * 1024,
  opsPerUser: 50_000,
};

const NAME = /^[a-z0-9]([a-z0-9-]{0,52}[a-z0-9])?$/;
const BUCKET = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;
const HOST = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;
const HEX32 = /^[0-9a-f]{32}$/;
const CLIENT_ID = /^[0-9a-f]{32}\.access$/;
const HEX64 = /^[0-9a-f]{64}$/;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const TEAM_DOMAIN = /^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/;
const HTTPS_URL = /^https:\/\/[^\s/]+\.[^\s/]+(\/\S*)?$/;
const EMAIL = /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/;

type Fields = Record<string, unknown>;

function matches(shape: RegExp) {
  return (value: unknown) => typeof value === 'string' && shape.test(value);
}

const isHttpsOrigin = matches(/^https:\/\/([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}(:[0-9]{1,5})?$/);

export function parseSettings(input: unknown): Settings {
  const problems: string[] = [];
  const object = (value: unknown, at: string, keys: string[]): Fields => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      problems.push(`${at || 'the file'} must be a JSON object`);
      return {};
    }
    for (const key of Object.keys(value)) if (!keys.includes(key)) problems.push(`unknown key "${at ? `${at}.` : ''}${key}"`);
    return value as Fields;
  };
  const check = (value: unknown, at: string, valid: (value: unknown) => boolean, what: string, optional = false) => {
    if (value === undefined && optional) return;
    if (!valid(value)) problems.push(`${at} ${value === undefined ? 'is missing: it' : ''} must be ${what}`.replace(/ +/g, ' '));
  };
  const wholeNumber = (value: unknown) => Number.isSafeInteger(value) && (value as number) >= 1;

  const root = object(input, '', ['name', 'accountId', 'domain', 'database', 'databaseId', 'bucket', 'access', 'connections', 'limits', 'sourceUrl', 'killSwitch']);
  check(root.name, 'name', matches(NAME), 'the Worker name: 1-54 lowercase letters, digits or hyphens');
  check(root.accountId, 'accountId', matches(HEX32), 'your Cloudflare account ID: 32 hex characters');
  check(root.domain, 'domain', matches(HOST), 'a hostname such as todo.example.com, without https://');
  check(root.database, 'database', matches(NAME), 'a D1 database name', true);
  check(root.databaseId, 'databaseId', matches(UUID), 'the ID of an existing D1 database', true);
  check(root.bucket, 'bucket', matches(BUCKET), 'an R2 bucket name', true);
  check(root.sourceUrl, 'sourceUrl', matches(HTTPS_URL), 'the https address of the source code you run', true);
  check(root.killSwitch, 'killSwitch', (value) => typeof value === 'boolean', 'true or false', true);

  const access = object(root.access ?? {}, 'access', ['teamDomain', 'aud', 'allowedEmails', 'agentClientIds']);
  check(access.teamDomain, 'access.teamDomain', matches(TEAM_DOMAIN), 'https://<team>.cloudflareaccess.com');
  check(access.aud, 'access.aud', matches(HEX64), 'the AUD tag of the Access application: 64 hex characters');
  check(
    access.allowedEmails,
    'access.allowedEmails',
    (value) => value === 'everyone' || (Array.isArray(value) && value.length > 0 && value.every(matches(EMAIL))),
    'a list of at least one email address, or "everyone" to leave the choice to the Access policy',
  );

  check(
    access.agentClientIds,
    'access.agentClientIds',
    (value) => Array.isArray(value) && value.every(matches(CLIENT_ID)),
    'a list of the Client IDs of Access service tokens, each 32 hex characters and ".access"',
    true,
  );

  const connections = object(root.connections ?? {}, 'connections', ['observationUrl', 'yonabeUrl']);
  for (const key of ['observationUrl', 'yonabeUrl']) check(connections[key], `connections.${key}`, isHttpsOrigin, 'an https origin without a path, such as https://app.example.com', true);

  const limits = object(root.limits ?? {}, 'limits', Object.keys(DEFAULT_LIMITS));
  for (const key of Object.keys(DEFAULT_LIMITS)) check(limits[key], `limits.${key}`, wholeNumber, 'a whole number of at least 1', true);

  if (problems.length > 0) throw new Error(`${CONFIG_NAME} is not ready:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`);
  return input as Settings;
}

export function readSettings(file = process.env.OPENTODO_CONFIG || CONFIG_FILE): Settings {
  if (!existsSync(file)) {
    throw new Error(`${file} does not exist. Copy worker/opentodo.config.example.json to worker/${CONFIG_NAME} and put your own values in it.`);
  }
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    throw new Error(`${file} is not valid JSON.`);
  }
  const settings = parseSettings(json);
  if (resolve(file) !== EXAMPLE_FILE) rejectExampleValues(settings);
  return settings;
}

function rejectExampleValues(s: Settings): void {
  const values: [string, string | undefined][] = [
    ['accountId', s.accountId],
    ['domain', s.domain],
    ['access.teamDomain', s.access.teamDomain],
    ['access.aud', s.access.aud],
    ...[s.access.allowedEmails].flat().map((email): [string, string] => ['access.allowedEmails', email]),
    ['connections.observationUrl', s.connections?.observationUrl],
    ['connections.yonabeUrl', s.connections?.yonabeUrl],
  ];
  const left = values.filter(([, value]) => value && /^0+$|[.@]example\.com$|^https:\/\/example\./.test(value)).map(([at]) => at);
  if (left.length > 0) throw new Error(`${CONFIG_NAME} is not ready:\n${left.map((at) => `  - ${at} still has the example value`).join('\n')}`);
}

export function workerVars(s: Settings): Record<string, string> {
  const limits = { ...DEFAULT_LIMITS, ...s.limits };
  return {
    CF_ACCESS_TEAM_DOMAIN: s.access.teamDomain,
    CF_ACCESS_AUD: s.access.aud,
    ...(s.access.allowedEmails === 'everyone' ? {} : { ACCESS_ALLOWED_EMAILS: s.access.allowedEmails.join(',') }),
    ...(s.access.agentClientIds?.length ? { AGENT_CLIENT_IDS: s.access.agentClientIds.join(',') } : {}),
    KILL_SWITCH: s.killSwitch ? '1' : '0',
    MAX_ATTACHMENT_BYTES: String(limits.attachmentBytes),
    ATTACHMENT_QUOTA_BYTES: String(limits.attachmentQuotaBytes),
    MAX_OPS_PER_USER: String(limits.opsPerUser),
    ...(s.sourceUrl ? { SOURCE_URL: s.sourceUrl } : {}),
    ...(s.connections?.observationUrl ? { OBSERVATION_URL: s.connections.observationUrl } : {}),
    ...(s.connections?.yonabeUrl ? { YONABE_URL: s.connections.yonabeUrl } : {}),
  };
}

export function voidConfig(s: Settings): Parameters<typeof defineConfig>[0] {
  return {
    target: 'cloudflare',
    inference: { build: 'node scripts/stage-web.mjs && node_modules/.bin/vite build' },
    cloudflare: {
      name: s.name,
      account_id: s.accountId,
      main: 'src/index.ts',
      compatibility_date: '2026-08-06',
      workers_dev: false,
      preview_urls: false,
      routes: [{ pattern: s.domain, custom_domain: true }],
      version_metadata: { binding: 'VERSION' },
      assets: {
        directory: '.void-web',
        binding: 'ASSETS',
        ...ASSET_ROUTING,
        run_worker_first: ['/api/*', '/healthz', '/__void/*'],
      },
      d1_databases: [{ binding: 'DB', database_name: s.database ?? `${s.name}-db`, ...(s.databaseId ? { database_id: s.databaseId } : {}) }],
      r2_buckets: [{ binding: 'BLOBS', bucket_name: s.bucket ?? `${s.name}-blobs` }],
      migrations: [{ tag: 'v1', new_sqlite_classes: ['UserSyncDO', 'ProjectScopeDO'] }],
    },
    worker: { vars: workerVars(s) },
  };
}
