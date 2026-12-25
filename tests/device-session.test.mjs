import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createCenter } from '../config-center/server.mjs';
import { connectModel, resumeSession } from '../desktop/center-client.mjs';
import { createDeviceLogin } from '../desktop/device-session.mjs';

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'desktop-login-'));
  // Do not reuse an idle HTTP socket across the deliberate server restart.
  let server = createServer((_req, res) => res.setHeader('Connection', 'close'));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  async function stop() {
    server.close();
    server.closeAllConnections();
    await once(server, 'close');
  }
  t.after(async () => {
    await stop();
    await rm(directory, { recursive: true, force: true });
  });
  const origin = 'http://127.0.0.1:' + server.address().port;
  const identity = () => ({ subject: 'person', name: 'Person', source: 'local',
    refreshToken: randomUUID(), expiresAt: Date.now() + 3600000 });
  const iam = {
    issuer: 'https://iam.example.org', clientId: 'desktop', organization: 'local',
    redirectUri: origin + '/v1/auth/callback',
    authorizationUrl: ({ state }) => 'https://iam.example.org/?state=' + state,
    exchange: t.mock.fn(identity), refresh: t.mock.fn(identity), revoke: t.mock.fn(async () => {}),
  };
  createCenter({ directory, server, iam });
  // Keep all traffic on the ephemeral test server, including on a regression.
  const admin = await readFile(join(directory, 'admin.token'), 'utf8');
  const headers = { authorization: 'Bearer ' + admin, 'content-type': 'application/json' };
  const url = origin + '/v1/admin/agent-model';
  const model = await (await fetch(url, { headers })).json();
  assert.ok((await fetch(url, { method: 'PUT', headers,
    body: JSON.stringify({ ...model, baseUrl: origin, authMode: 'required' }) })).ok);
  const vault = new Map();
  const storage = {
    isAsyncEncryptionAvailable: async () => true,
    async encryptStringAsync(text) {
      const id = randomUUID();
      vault.set(id, text);
      return Buffer.from(id);
    },
    decryptStringAsync: async bytes => ({ result: vault.get(bytes.toString()) }),
  };
  const desktop = () => createDeviceLogin(directory, storage);
  async function open(start) {
    const login = await fetch(start, { redirect: 'manual' });
    const cookie = login.headers.getSetCookie()[0].split(';')[0];
    const state = new URL(login.headers.get('location')).searchParams.get('state');
    const back = await fetch(iam.redirectUri + '?code=once&state=' + state, { headers: { cookie }, redirect: 'manual' });
    await fetch(back.headers.get('location'));
  }
  return {
    iam, desktop, directory, storage,
    async restart() {
      const { port } = server.address();
      await stop();
      server = createCenter({ directory, iam });
      server.listen(port, '127.0.0.1');
      await once(server, 'listening');
    },
    saved: () => readFile(join(directory, 'iam-device.enc')),
    signIn: (remember = true) => desktop().signIn(origin, open, new AbortController().signal, { remember }),
    close: async (grant, logout) => (await connectModel(grant, directory)).close(logout),
    status: async grant => (await fetch(origin + '/v1/me/agent-config', { headers: { authorization: 'Bearer ' + grant.token } })).status,
  };
}

test('quit releases access, restore rotates the saved device, and logout revokes it', async t => {
  const { iam, desktop, saved, signIn, close, status } = await fixture(t);
  const first = await signIn();
  await close(first, false);
  assert.equal(await status(first), 401);
  const handle = await saved();
  assert.ok(!handle.includes(first.deviceToken));
  iam.refresh.mock.mockImplementationOnce(() => { throw new Error('IAM unavailable'); });
  assert.equal(await desktop().restore(), undefined);
  assert.deepEqual(await saved(), handle);
  const next = await desktop().restore();
  assert.equal(next.key, first.key);
  assert.equal(iam.exchange.mock.callCount(), 1);
  assert.equal(await status(next), 200);
  assert.notEqual(first.deviceToken, next.deviceToken);
  assert.notDeepEqual(await saved(), handle);
  await assert.rejects(resumeSession(first.site, first.deviceToken, first.key), { status: 401 });
  await close(next, true);
  assert.equal(await status(next), 401);
  assert.equal(iam.revoke.mock.callCount(), 1);
  await assert.rejects(saved(), { code: 'ENOENT' });
  await assert.rejects(resumeSession(next.site, next.deviceToken, next.key), { status: 401 });
});

test('invalid IAM credentials are forgotten and session-only sign-in leaves no device', async t => {
  const { iam, desktop, saved, signIn, close, status } = await fixture(t);
  await close(await signIn(), false);
  iam.refresh.mock.mockImplementationOnce(() => { throw Object.assign(new Error(), { status: 401 }); });
  assert.equal(await desktop().restore(), undefined);
  await assert.rejects(saved(), { code: 'ENOENT' });
  const once = await signIn(false);
  assert.equal(once.deviceToken, undefined);
  await close(once, false);
  assert.equal(await status(once), 401);
  assert.equal((await desktop().info()).remember, false);
  assert.equal(await desktop().restore(), undefined);
  await assert.rejects(saved(), { code: 'ENOENT' });
});

test('center restart and wake renew an open workspace without a second browser exchange', async t => {
  const { iam, directory, restart, signIn, status } = await fixture(t);
  const grant = await signIn();
  const client = await connectModel(grant, directory);
  const expired = t.mock.fn();
  client.watch(() => {}, expired);
  try {
    await restart();
    assert.equal(await status(grant), 401);
    await client.model();
    assert.equal(await status(grant), 200);
    assert.equal(iam.refresh.mock.callCount(), 1);
    grant.expiresAt = Date.now() - 1;
    client.wake();
    await client.model();
    assert.equal(iam.refresh.mock.callCount(), 2);
    assert.equal(iam.exchange.mock.callCount(), 1);
    assert.equal(expired.mock.callCount(), 0);
  } finally { await client.close(true); }
});

test('plaintext device survives quit, clears on logout and migrates when encryption returns', async t => {
  const { directory, desktop, storage, signIn, saved, close } = await fixture(t);
  const plain = () => readFile(join(directory, 'iam-device.json'), 'utf8');
  storage.isAsyncEncryptionAvailable = async () => false;
  const grant = await signIn();
  await close(grant, false);
  const { deviceToken, key, site: { url, issuer, siteId } } = grant;
  assert.deepEqual(JSON.parse(await plain()), { deviceToken, key, url, issuer, siteId });
  await assert.rejects(saved(), { code: 'ENOENT' });
  const restored = await desktop().restore();
  assert.equal(restored.key, key);
  assert.equal(JSON.parse(await plain()).deviceToken, restored.deviceToken);
  await close(restored, true);
  await assert.rejects(plain(), { code: 'ENOENT' });

  await close(await signIn(false), false);
  await assert.rejects(plain(), { code: 'ENOENT' });

  await close(await signIn(), false);
  storage.isAsyncEncryptionAvailable = async () => true;
  const migrated = await desktop().restore();
  await assert.rejects(plain(), { code: 'ENOENT' });
  assert.ok(!(await saved()).includes(migrated.deviceToken));
  await close(migrated, false);
  const encrypted = await desktop().restore();
  assert.equal(encrypted.key, migrated.key);
  await close(encrypted, true);
});
