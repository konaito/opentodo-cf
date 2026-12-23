import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const web = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../web');

export async function loadWebClient(send) {
  await import(pathToFileURL(createRequire(path.join(web, 'package.json')).resolve('fake-indexeddb/auto')).href);
  globalThis.fetch = async (input, init) => send(new URL(String(input), 'http://web.test').pathname, init);
  const lib = (name) => import(path.join(web, 'src/lib', `${name}.ts`));
  const [{ mutate }, { syncNow, syncSnapshot }, { db, getMeta }] = await Promise.all([lib('ops'), lib('sync'), lib('db')]);
  return {
    mutate,
    syncNow,
    syncSnapshot,
    held: () => getMeta('heldOps', []),
    queued: () => db.outbox.count(),
    task: (id) => db.tasks.get(id),
  };
}
