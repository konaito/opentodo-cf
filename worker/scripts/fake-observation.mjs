import http from 'node:http';
import { answerAsObservation, CLIENT_ID, SCENARIOS, SECRET } from '../test/fixtures/fake-observation.mjs';

let scenario = process.argv[2] ?? 'many';
const requests = [];
const startedAt = Date.now();

const server = http.createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  const [, control, name] = pathname.split('/');
  if (control === 'scenario' && SCENARIOS.includes(name)) {
    scenario = name;
    requests.length = 0;
    return res.end(`${name}\n`);
  }
  if (control === 'requests') return res.end(JSON.stringify(requests));
  if (control !== 'api') return res.writeHead(200, { 'content-type': 'text/html' }).end(`<!doctype html><title>observation</title><h1 data-observation-page="${control === 'inbox' ? 'inbox' : 'other'}">observation (fake)</h1>`);
  requests.push(pathname);
  const answer = await answerAsObservation(scenario, pathname, req.headers, startedAt);
  res.writeHead(answer.status, answer.headers).end(answer.body);
});

server.listen(Number(process.env.FAKE_OBSERVATION_PORT || 0), '127.0.0.1', () => {
  console.log(JSON.stringify({ OBSERVATION_URL: `http://127.0.0.1:${server.address().port}`, OBSERVATION_CLIENT_ID: CLIENT_ID, OBSERVATION_CLIENT_SECRET: SECRET }));
});
