import { readdirSync } from 'node:fs';
import { expect, test } from 'vitest';

const OWN_WORKFLOWS = ['void-check.yml', 'void-deploy.yml'];

test('only this fork\'s workflows are active; move new upstream ones to .github/upstream-workflows', () => {
  const active = readdirSync(new URL('../../.github/workflows', import.meta.url));
  expect(active.filter((name) => !OWN_WORKFLOWS.includes(name))).toEqual([]);
});
