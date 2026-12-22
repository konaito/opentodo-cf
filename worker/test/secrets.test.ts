import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { _getRegisteredSchema } from 'void/env';
import { EXAMPLE_FILE, parseSettings, workerVars } from '../lib/settings.ts';
import '../env.ts';

const schema = _getRegisteredSchema() ?? {};
const accepts = async (name: string, value: unknown) => !(await schema[name]['~standard'].validate(value)).issues;

it('lets `void secret put` store the observation token', async () => {
  for (const name of ['OBSERVATION_CLIENT_ID', 'OBSERVATION_CLIENT_SECRET']) {
    expect(Object.keys(schema)).toContain(name);
    expect(await accepts(name, 'value')).toBe(true);
  }
});

it('deploys without any secret', async () => {
  for (const name of Object.keys(schema)) expect(await accepts(name, undefined), name).toBe(true);
});

it('declares no plain Worker variable as a secret, which stops the build', () => {
  const vars = workerVars(parseSettings({ ...JSON.parse(readFileSync(EXAMPLE_FILE, 'utf8')), sourceUrl: 'https://example.com/source' }));
  expect(Object.keys(schema).filter((name) => name in vars)).toEqual([]);
});
