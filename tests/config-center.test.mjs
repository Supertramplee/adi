import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createStore, initialModel } from '../config-center/store.mjs';
import { createCenter } from '../config-center/server.mjs';
import { authenticate, connectModel } from '../desktop/center-client.mjs';

async function temp(t) {
  const directory = await mkdtemp(join(tmpdir(), 'platform-config-'));
  t.after(() => rm(directory, { force: true, recursive: true }));
  return directory;
}

test('account KV survives restart without exposing keys, rejects stale saves and invalidates A → B → A', async t => {
  const dir = await temp(t);
  let db = createStore(dir, 'site');
  const a = db.view('a');
  assert.equal(a.ready, true);
  assert.equal(db.resolve('a', a).apiKey, '');
  const apiKey = randomUUID();
  const saved = db.save('a', { version: a.version, apiKey });
  assert.equal(saved.configured, true);
  assert.ok(!JSON.stringify(saved).includes(apiKey));
  assert.throws(() => db.save('a', { version: a.version, apiKey: 'stale' }), { status: 409 });
  assert.throws(() => db.resolve('b', saved), { status: 409 });
  assert.equal(db.view('b').configured, false);
  for (const file of await readdir(dir)) {
    assert.ok(!(await readFile(join(dir, file))).includes(apiKey));
  }
  db.close();
  db = createStore(dir, 'site');
  t.after(() => db.close());
  assert.equal(db.resolve('a', saved).apiKey, apiKey);
  db.publish({ ...db.globalModel(), baseUrl: 'https://example.invalid/v1' });
  assert.equal(db.view('a').ready, false);
  db.publish({ ...db.globalModel(), ...initialModel });
  assert.equal(db.view('a').ready, false);
  assert.throws(() => db.resolve('a', db.view('a')), { status: 409 });
  const cleared = db.save('a', db.view('a'), true);
  assert.equal(cleared.ready, true);
  assert.throws(() => db.save('a', { version: saved.version, apiKey }), { status: 409 });
  db.publish({ ...db.globalModel(), authMode: 'required' });
  assert.equal(db.view('a').ready, false);
  assert.throws(() => db.resolve('a', db.view('a')), { status: 409 });
  assert.throws(() => db.publish({ ...db.globalModel(), baseUrl: 'http://example.invalid' }), { status: 400 });
});

async function listen(t, server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    server.close();
    server.closeAllConnections();
    await once(server, 'close');
  });
  return 'http://127.0.0.1:' + server.address().port;
}

test('desktop session binds the browser, user and model, fails closed on a changed route or logout', { timeout: 12000 }, async t => {
  const directory = await temp(t);
  const modelRequests = [];
  const modelOrigin = await listen(t, createServer((req, res) => {
    modelRequests.push([req.method, req.url, req.headers.authorization]);
    if (req.headers.authorization === 'Bearer reject') return res.writeHead(401).end();
    if (req.url === '/models') {
      res.setHeader('content-type', 'application/json');
      return res.end(JSON.stringify({ data: [{ id: 'secondary' }, { id: initialModel.modelId }, { id: 'changed' }, { id: 'default' }] }));
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end('data: {"choices":[{"delta":{"content":"OK"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
  }));
  // Only the external identity provider is replaced in this test.
  const iam = {
    issuer: 'https://accounts.example.org', organization: 'local',
    get redirectUri() { return 'http://127.0.0.1:' + server.address().port + '/v1/auth/callback'; },
    authorizationUrl: ({ state }) => 'https://accounts.example.org/?state=' + state,
    async exchange({ code }) {
      return { subject: code, name: code, department: '', source: 'local', expiresAt: Date.now() + 60000 };
    },
  };
  // Resolve the server's ephemeral port before the HTTP handler needs it.
  const server = createServer();
  const origin = await listen(t, server);
  createCenter({ directory, iam, server });
  const admin = await readFile(join(directory, 'admin.token'), 'utf8');
  async function publish(fields) {
    const url = origin + '/v1/admin/agent-model';
    const headers = { authorization: 'Bearer ' + admin, 'content-type': 'application/json' };
    const old = await (await fetch(url, { headers })).json();
    const res = await fetch(url, { method: 'PUT', headers, body: JSON.stringify({ ...old, ...fields }) });
    assert.ok(res.ok);
  }
  await publish({ baseUrl: modelOrigin, authMode: 'required' });
  let browser;
  async function signIn(user) {
    const session = await authenticate(origin, start => {
      browser = (async () => {
        const first = await fetch(start, { redirect: 'manual' });
        const cookie = first.headers.getSetCookie()[0].split(';')[0];
        const state = new URL(first.headers.get('location')).searchParams.get('state');
        const cb = iam.redirectUri + '?code=' + user + '&state=' + state;
        assert.equal((await fetch(cb)).status, 401);
        const redirect = await fetch(cb, { headers: { cookie }, redirect: 'manual' });
        assert.equal(redirect.status, 303);
        assert.equal((await fetch(cb, { headers: { cookie } })).status, 401);
        const back = new URL(redirect.headers.get('location'));
        const wrong = new URL(back);
        wrong.searchParams.set('state', 'wrong');
        assert.equal((await fetch(wrong)).status, 404);
        assert.equal((await fetch(back)).status, 200);
      })();
      return browser;
    });
    await browser;
    return session;
  }
  const a = await signIn('a');
  const c = await connectModel(a, join(directory, 'a'));
  const view = await c.model();
  assert.equal(view.ready, false);
  const snapshots = [];
  let sent;
  const receive = c.channel.attach({ connected: true, send(msg) {
    if (msg.type === 'platform:model:catalog') snapshots.push(msg);
    else sent?.(msg.result);
  } });
  receive({ type: 'platform:model:catalog' });
  assert.deepEqual(snapshots.at(-1).models, []);
  assert.equal(modelRequests.length, 0);
  const first = randomUUID();
  const ok = await c.saveKey(first, view.version);
  assert.equal(ok.ready, true);
  assert.deepEqual(modelRequests, [['GET', '/models', 'Bearer ' + first]]);
  assert.deepEqual(snapshots.at(-1).models.map(m => m.id), ['secondary', initialModel.modelId, 'changed', 'default']);
  assert.ok(!JSON.stringify(snapshots).includes(first));
  await assert.rejects(c.saveKey('reject', ok.version));
  const b = await signIn('b');
  const other = await connectModel(b, join(directory, 'b'));
  assert.equal((await other.model()).configured, false);
  const headers = { authorization: 'Bearer ' + b.token };
  assert.equal((await fetch(origin + '/v1/admin/agent-model', { headers })).status, 403);
  const forged = await fetch(origin + '/v1/me/agent-key/resolve', {
    method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify({ userId: 'a' }),
  });
  assert.equal(forged.status, 403);
  function route(sessionId = 'history', modelId, version) {
    return new Promise(resolve => {
      sent = resolve;
      receive({ type: 'platform:model:resolve', serial: 1, sessionId, modelId, version });
    });
  }
  assert.equal((await route()).apiKey, first);
  assert.equal((await route('new', 'secondary', ok.version)).modelId, 'secondary');
  assert.equal((await route('exact', 'default', ok.version)).modelId, 'default');
  assert.equal((await route('unknown', 'unlisted', ok.version)).ok, false);
  assert.equal((await route('stale', 'secondary', 'old')).ok, false);
  await publish({ modelId: 'changed' });
  assert.equal((await route()).ok, false);
  const changed = await c.model();
  assert.ok(changed.needsConfirmation);
  await c.acceptModel(changed.version);
  assert.equal((await route()).ok, false, 'old history requires explicit consent');
  assert.equal((await route('fresh')).apiKey, first);
  await c.clearKey(changed.version);
  assert.deepEqual(snapshots.at(-1).models, []);
  assert.equal((await route()).ok, false);
  await c.close();
  await other.close();
  assert.equal((await fetch(origin + '/v1/me/agent-config', { headers })).status, 401);
});
