// usage: install-check.mjs <browser CDP websocket URL> <page origin>
const [, , cdp, origin] = process.argv;
const socket = new WebSocket(cdp);
const waiting = new Map();
let id = 0;
const send = (method, params = {}, sessionId) =>
  new Promise((resolve, reject) => {
    waiting.set(++id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
socket.onmessage = ({ data }) => {
  const message = JSON.parse(data);
  const call = waiting.get(message.id);
  if (!call) return;
  waiting.delete(message.id);
  if (message.error) call.reject(new Error(message.error.message));
  else call.resolve(message.result);
};
await new Promise((resolve, reject) => {
  socket.onopen = resolve;
  socket.onerror = () => reject(new Error('cannot reach the browser'));
});
const { targetInfos } = await send('Target.getTargets');
const target = targetInfos.find((t) => t.type === 'page' && new URL(t.url).origin === origin);
if (!target) throw new Error(`no page at ${origin}`);
const { sessionId } = await send('Target.attachToTarget', { targetId: target.targetId, flatten: true });
await send('Page.enable', {}, sessionId);
const manifest = await send('Page.getAppManifest', {}, sessionId);
const { installabilityErrors } = await send('Page.getInstallabilityErrors', {}, sessionId);
const parsed = manifest.data ? JSON.parse(manifest.data) : null;
console.log(
  JSON.stringify({
    url: manifest.url,
    manifestErrors: manifest.errors.map((e) => e.message),
    installabilityErrors: installabilityErrors.map((e) => e.errorId),
    start: parsed?.start_url ?? null,
    icons: parsed?.icons.map((icon) => icon.src) ?? [],
  }),
);
await send('Target.detachFromTarget', { sessionId });
socket.close();
