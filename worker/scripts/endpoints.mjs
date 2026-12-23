import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const webSrc = path.join(root, 'web/src');
const METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
const SERVER_PATH = /^\/(api\/v1|branding|oauth|feeds|dav|mcp|healthz)(\/|$)/;
const NOT_THE_APP = /(\.(test|stories|contract)\.|\/(test|proposals|generated|locales|ui\/workbench)\/)/;

function sourceFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(file);
    return /\.(ts|tsx|js)$/.test(entry.name) && !NOT_THE_APP.test(file) ? [file] : [];
  });
}

function each(node, visit) {
  visit(node);
  node.forEachChild((child) => each(child, visit));
}

function enclosing(node, test) {
  for (let n = node.parent; n; n = n.parent) if (test(n)) return n;
  return null;
}

const unwrap = (node) => {
  while (node && (ts.isParenthesizedExpression(node) || ts.isAsExpression(node))) node = node.expression;
  return node;
};

function readFile(file) {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const values = new Map();
  each(source, (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) values.set(node.name.text, unwrap(node.initializer));
    if (ts.isFunctionDeclaration(node) && node.name) values.set(node.name.text, node);
  });
  return { source, values };
}

function returned(fn) {
  if (fn.body && !ts.isBlock(fn.body)) return unwrap(fn.body);
  let out = null;
  if (fn.body) each(fn.body, (n) => { if (ts.isReturnStatement(n) && n.expression) out ??= unwrap(n.expression); });
  return out;
}

function choices(expression, from) {
  const name = ts.isIdentifier(expression) ? expression.text : null;
  if (!name) return null;
  for (let n = from; n; n = n.parent) {
    const parameter = n.parameters?.find((p) => p.name.getText() === name);
    if (!parameter) continue;
    const types = parameter.type && ts.isUnionTypeNode(parameter.type) ? parameter.type.types : [];
    const words = types.filter((t) => ts.isLiteralTypeNode(t) && ts.isStringLiteral(t.literal)).map((t) => t.literal.text);
    return words.length ? words : null;
  }
  return null;
}

function pathsOf(node, values, depth = 0) {
  node = unwrap(node);
  if (!node || depth > 4) return null;
  if (ts.isStringLiteralLike(node)) return [node.text];
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) return pathsOf(node.left, values, depth + 1);
  if (ts.isIdentifier(node) && values.has(node.text)) {
    const value = values.get(node.text);
    return ts.isFunctionLike(value) ? null : pathsOf(value, values, depth + 1);
  }
  if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
    const fn = values.get(node.expression.text);
    return fn && ts.isFunctionLike(fn) ? pathsOf(returned(fn), values, depth + 1) : null;
  }
  if (!ts.isTemplateExpression(node)) return null;
  let out = [node.head.text];
  for (const [i, span] of node.templateSpans.entries()) {
    if (i === 0 && node.head.text === '') {
      out = pathsOf(span.expression, values, depth + 1);
      if (!out) return null;
    } else {
      const words = choices(span.expression, node);
      out = out.flatMap((text) => {
        if (text.includes('?')) return [text];
        if (words) return words.map((word) => text + word);
        return [text.endsWith('/') ? `${text}:id` : `${text}?`];
      });
    }
    out = out.map((text) => (text.includes('?') ? text : text + span.literal.text));
  }
  return out;
}

function methodWords(node) {
  const words = [];
  each(node, (n) => { if (ts.isStringLiteralLike(n) && METHODS.has(n.text)) words.push(n.text); });
  return words;
}

function methodsOfCall(call, from, values) {
  const found = [];
  for (const argument of call.arguments) {
    if (argument.pos <= from.pos && argument.end >= from.end) continue;
    if (ts.isStringLiteralLike(argument) && METHODS.has(argument.text)) found.push(argument.text);
    if (ts.isObjectLiteralExpression(argument)) {
      const method = argument.properties.find((p) => p.name?.getText() === 'method');
      if (!method) continue;
      const words = methodWords(method);
      if (words.length) found.push(...words);
      else return null;
    }
    if (ts.isConditionalExpression(argument)) found.push(...methodWords(argument));
  }
  if (found.length) return found;
  const callee = ts.isIdentifier(call.expression) ? values.get(call.expression.text) : null;
  if (callee && ts.isFunctionLike(callee)) {
    each(callee, (n) => { if (ts.isPropertyAssignment(n) && n.name.getText() === 'method') found.push(...methodWords(n)); });
  }
  return found.length ? [...new Set(found)] : ['GET'];
}

function requestsIn(file) {
  const { source, values } = readFile(file);
  const relative = path.relative(root, file);
  const out = [];
  const seen = new Set();

  const add = (paths, methods, node) => {
    const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
    for (const raw of paths) {
      const clean = raw.split('?')[0].replace(/\/$/, '');
      for (const method of methods ?? ['?']) out.push({ method, path: clean, from: `${relative}:${line}` });
    }
  };

  const trace = (node, paths, depth = 0) => {
    const owner = enclosing(node, (n) => ts.isCallExpression(n) || ts.isVariableDeclaration(n) || ts.isFunctionLike(n) || ts.isJsxAttribute(n) || ts.isPropertyAssignment(n) || ts.isStatement(n));
    if (owner && ts.isCallExpression(owner)) {
      const callee = owner.expression.getText();
      if (/(^|\.)(startsWith|test|includes|navigate|set|has|encodeURIComponent)$/.test(callee)) return;
      add(paths, methodsOfCall(owner, node, values), node);
      return;
    }
    let name = null;
    if (owner && ts.isVariableDeclaration(owner)) name = owner.name.getText();
    else if (owner) {
      const fn = ts.isFunctionLike(owner) ? owner : ts.isReturnStatement(owner) ? enclosing(owner, ts.isFunctionLike) : null;
      if (fn) name = fn.name?.getText() ?? (fn.parent && ts.isVariableDeclaration(fn.parent) ? fn.parent.name.getText() : null);
    }
    let uses = 0;
    if (name && depth < 3) {
      each(source, (n) => {
        if (!ts.isIdentifier(n) || n.text !== name || n.parent === owner || n.parent.name === n) return;
        uses++;
        const use = ts.isCallExpression(n.parent) && n.parent.expression === n ? n.parent : n;
        const template = use.parent && ts.isTemplateSpan(use.parent) ? use.parent.parent : null;
        if (template) {
          if (!seen.has(template)) { seen.add(template); const full = pathsOf(template, values); if (full) trace(template, full, depth + 1); }
        } else trace(use, paths, depth + 1);
      });
    }
    if (!uses) add(paths, ['GET'], node);
  };

  each(source, (node) => {
    if (ts.isCallExpression(node) && node.expression.getText() === 'ownerSwitch' && ts.isStringLiteralLike(node.arguments[0])) {
      add([`/api/v1/settings/${node.arguments[0].text}`], ['GET', 'PUT'], node);
      return;
    }
    const literal = ts.isStringLiteralLike(node) ? node.text : ts.isTemplateExpression(node) ? node.head.text : null;
    if (literal === null || !SERVER_PATH.test(literal)) return;
    if (enclosing(node, (n) => n.name?.getText?.() === 'ownerSwitch')) return;
    const paths = pathsOf(node, values);
    if (paths) trace(node, paths);
  });
  return out;
}

const once = (make) => {
  let made;
  return () => (made ??= make());
};

export const clientRequests = once(() => {
  const found = new Map();
  for (const file of sourceFiles(webSrc)) {
    for (const request of requestsIn(file)) {
      const key = `${request.path} ${request.method}`;
      if (!found.has(key)) found.set(key, { method: request.method, path: request.path, from: [] });
      found.get(key).from.push(request.from);
    }
  }
  return [...found.values()].sort((a, b) => (a.path + a.method < b.path + b.method ? -1 : 1));
});

const partsAsked = once(() => {
  const names = new Set();
  const collect = (node) => each(node, (n) => { if (ts.isStringLiteral(n)) names.add(n.text); });
  for (const file of sourceFiles(webSrc)) {
    if (!readFileSync(file, 'utf8').includes('vailable')) continue;
    each(readFile(file).source, (node) => {
      if (ts.isCallExpression(node) && /^(isAvailable)$/.test(node.expression.getText())) node.arguments.forEach(collect);
      if (ts.isPropertyAssignment(node) && /^(needs|rowNeeds)$/.test(node.name.getText())) collect(node.initializer);
      if (ts.isVariableDeclaration(node) && node.name.getText() === 'ROUTE_PARTS' && node.initializer) collect(node.initializer);
    });
  }
  return names;
});

export const workerRoutes = once(async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'opentodo-routes-'));
  const outfile = path.join(dir, 'app.mjs');
  try {
    await esbuild.build({
      stdin: {
        contents: `export { app } from './src/app.ts'; export { PLURAL_TO_ENTITY } from './src/sync/schema.ts'; export { UNAVAILABLE, OUT_OF_REACH } from './lib/unavailable.ts';`,
        resolveDir: path.join(root, 'worker'),
      },
      outfile,
      bundle: true,
      format: 'esm',
      target: 'es2024',
      platform: 'node',
      plugins: [{
        name: 'cloudflare-workers',
        setup(build) {
          build.onResolve({ filter: /^cloudflare:/ }, (args) => ({ path: args.path, namespace: 'cloudflare' }));
          build.onLoad({ filter: /.*/, namespace: 'cloudflare' }, () => ({ contents: 'export const exports = {}; export class DurableObject {}' }));
        },
      }],
    });
    const { app, PLURAL_TO_ENTITY, UNAVAILABLE, OUT_OF_REACH } = await import(pathToFileURL(outfile).href);
    const routes = app.routes
      .filter((route) => route.path !== '/*' && route.path !== '*' && route.path !== '/api/*')
      .map(({ method, path: pattern }) => ({ method, pattern, matches: matcher(pattern, new Set(Object.keys(PLURAL_TO_ENTITY))) }));
    return { routes, unavailable: UNAVAILABLE, outOfReach: OUT_OF_REACH };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

function matcher(pattern, collections) {
  const parts = pattern.split('/');
  return (requested) => {
    const asked = requested.split('/');
    return asked.length === parts.length && parts.every((part, i) => {
      if (part === ':collection') return collections.has(asked[i]);
      return part.startsWith(':') || part === asked[i];
    });
  };
}

const covers = (pattern, { path: requested }) =>
  pattern.endsWith('/*') ? requested === pattern.slice(0, -2) || requested.startsWith(pattern.slice(0, -1)) : pattern === requested;

export async function compare({ arrived = [], ...given } = {}) {
  const { outOfReach, ...here } = await workerRoutes();
  const unavailable = given.unavailable ?? here.unavailable;
  const routes = [...here.routes, ...arrived.map(({ method, path: pattern }) => ({ method, pattern, matches: matcher(pattern, new Set()) }))];
  const requests = clientRequests();
  const missing = requests
    .filter((r) => !routes.some((route) => (route.method === r.method || route.method === 'ALL') && route.matches(r.path)))
    .map((r) => ({ ...r, feature: Object.keys(unavailable).find((name) => unavailable[name].some((p) => covers(p, r))) ?? null, reason: Object.keys(outOfReach).find((why) => outOfReach[why].some((p) => covers(p, r))) ?? null }));
  const patterns = [...Object.values(unavailable).flat(), ...Object.values(outOfReach).flat()].filter((p) => !p.includes('?'));
  const asked = partsAsked();
  return {
    requests,
    missing,
    unresolved: requests.filter((r) => r.method === '?' || !SERVER_PATH.test(r.path)),
    unexplained: missing.filter((r) => !r.feature && !r.reason),
    stillShown: Object.keys(unavailable).filter((name) => !asked.has(name)),
    unknown: [...asked].filter((name) => !(name in unavailable)),
    stale: patterns.filter((p) => !missing.some((r) => covers(p, r))),
  };
}

export function table({ requests, missing }) {
  const section = (name) => {
    const groups = Map.groupBy(missing.filter((r) => r[name]), (r) => r[name]);
    return [...groups].sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, list]) => {
      const calls = [...Map.groupBy(list, (r) => r.path)].map(([p, l]) => `\`${l.map((r) => r.method).join(' ')} ${p}\``).join('<br>');
      return `| ${name === 'feature' ? `\`${key}\`` : key} | ${calls} |`;
    }).join('\n');
  };
  return `# Endpoints the app calls and the Workers edition does not have

Generated by \`bun run endpoints\` from \`web/src\` and the Worker's router. Do not edit. The names on the left are in \`lib/unavailable.ts\`; the server sends them and the app leaves out what needs them.

The app calls ${requests.length} endpoints. ${requests.length - missing.length} are here and ${missing.length} are not.

| Left out of the app as | Missing endpoints |
| --- | --- |
${section('feature')}

## Out of reach

No screen of this edition asks these.

| Why | Missing endpoints |
| --- | --- |
${section('reason')}
`;
}

export const TABLE_FILE = path.join(root, 'worker/ENDPOINTS.md');

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await compare();
  if (process.argv.includes('--json')) console.log(JSON.stringify(result, null, 2));
  else {
    writeFileSync(TABLE_FILE, table(result));
    console.log(`${TABLE_FILE}: ${result.missing.length} of ${result.requests.length} endpoints are missing`);
  }
  for (const r of result.unresolved) console.error(`cannot read: ${r.method} ${r.path} at ${r.from.join(', ')}`);
  for (const r of result.unexplained) console.error(`missing and in neither list of lib/unavailable.ts: ${r.method} ${r.path} at ${r.from.join(', ')}`);
  for (const p of result.stale) console.error(`listed in lib/unavailable.ts, but nothing is missing there: ${p}`);
  for (const p of result.stillShown) console.error(`in UNAVAILABLE, but the app never asks about it, so what needs it still shows: ${p}`);
  for (const p of result.unknown) console.error(`the app asks about it, but lib/unavailable.ts does not name it: ${p}`);
  if (['unresolved', 'unexplained', 'stale', 'stillShown', 'unknown'].some((k) => result[k].length)) process.exitCode = 1;
}
