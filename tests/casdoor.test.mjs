import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { generateKeyPair, exportJWK, SignJWT } from 'jose';
import { createCasdoor } from '../config-center/casdoor.mjs';
import { authenticate } from '../desktop/center-client.mjs';

const issuer = 'https://iam.example.org';
const redirectUri = 'http://127.0.0.1:18280/v1/auth/callback';
const clientId = 'test-desktop';

test('desktop callback closes only a successful login page after five seconds', async t => {
  const requestCallback = globalThis.fetch;
  const account = { name: 'Engineer', userId: 'engineer', siteId: 'local' };
  t.mock.method(globalThis, 'fetch', async url => {
    if (url === issuer + '/v1/site') return Response.json({ protocol: 1, issuer, siteId: 'local', name: 'Local' });
    assert.equal(url, issuer + '/v1/auth/exchange');
    return Response.json({ account, token: 'a'.repeat(43), expiresAt: Date.now() + 60000 });
  });
  async function page(result) {
    let response;
    const login = authenticate(issuer, start => {
      const params = new URL(start).searchParams;
      const back = new URL('http://127.0.0.1:' + params.get('port') + '/auth/desktop');
      back.searchParams.set('state', params.get('state'));
      back.searchParams.set(result, 'once');
      response = requestCallback(back);
      return response;
    });
    if (result === 'code') await login;
    else await assert.rejects(login, /登录未完成/);
    return response;
  }
  const success = await page('code');
  const html = await success.text();
  assert.match(html, /手动关闭/);
  const [, nonce, script] = html.match(/<script nonce="([^"]+)">([^<]+)<\/script>/);
  assert.ok(success.headers.get('content-security-policy').includes(`script-src 'nonce-${nonce}'`));
  const close = t.mock.fn();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  runInNewContext(script, { window: { close }, setTimeout });
  t.mock.timers.tick(4999);
  assert.equal(close.mock.callCount(), 0);
  t.mock.timers.tick(1);
  assert.equal(close.mock.callCount(), 1);
  t.mock.timers.reset();
  const failure = await page('error');
  assert.equal(failure.status, 401);
  assert.doesNotMatch(await failure.text(), /<script|自动关闭/);
});

async function provider(t, config = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'desktop-oidc-'));
  const file = join(dir, 'site.json');
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(file, JSON.stringify({ issuer, clientId, redirectUri, organization: 'iam', source: 'local', ...config }));
  const pair = await generateKeyPair('RS256');
  const now = Math.floor(Date.now() / 1000);
  const site = {
    metadata: {
      issuer, code_challenge_methods_supported: ['S256'], authorization_endpoint: issuer + '/login/oauth/authorize',
      token_endpoint: issuer + '/api/login/oauth/access_token', jwks_uri: issuer + '/.well-known/jwks',
      revocation_endpoint: issuer + '/api/login/oauth/revoke',
    },
    async sign(props = {}, key = pair.privateKey) {
      site.idToken = await new SignJWT({
        sub: 'actor-id', aud: [clientId], iss: issuer, nonce: 'original', iat: now, exp: now + 300,
        tokenType: 'id-token', ...props,
      }).setProtectedHeader({ alg: 'RS256' }).sign(key);
    },
    account: {
      id: 'actor-id', name: 'engineer', displayName: '研发工程师', owner: 'iam',
      passwordType: 'bcrypt', groups: ['iam/视觉研发'], permissions: [{ name: 'unrelated' }],
    },
    calls: 0,
    file,
  };
  await site.sign();
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.redirect, 'error');
    switch (String(url)) {
      case issuer + '/.well-known/openid-configuration':
        return Response.json(site.metadata);
      case site.metadata.jwks_uri:
        return Response.json({ keys: [await exportJWK(pair.publicKey)] });
      case site.metadata.token_endpoint:
        assert.equal(options.method, 'POST');
        site.grant = Object.fromEntries(options.body);
        if (site.tokenFailure) return site.tokenFailure();
        return Response.json({ id_token: site.idToken, access_token: 'fixture', refresh_token: site.refreshToken });
      case site.metadata.revocation_endpoint:
        site.revoke = { method: options.method, params: Object.fromEntries(options.body) };
        if (site.revokeFailure) throw new Error('offline');
        return new Response(null, { status: 200 });
      case issuer + '/api/get-account':
        site.calls++;
        assert.equal(options.headers.Authorization, 'Bearer fixture');
        return Response.json({ data: site.account });
      default:
        assert.fail('unexpected provider endpoint');
    }
  });
  return site;
}

const exchange = { code: 'once', verifier: 'verifier', nonce: 'original' };

test('Casdoor uses the configured browser login, S256, single-use callback inputs and only the current identity', async t => {
  const site = await provider(t);
  const client = await createCasdoor(site.file);
  assert.equal(client.organization, 'iam');
  assert.equal(client.clientId, clientId);
  assert.equal(client.refreshDays, 365);
  assert.equal(client.browserDays, 30);
  const auth = { state: 'state', nonce: 'original', challenge: 'digest' };
  const login = new URL(client.authorizationUrl(auth));
  assert.equal(login.origin + login.pathname, site.metadata.authorization_endpoint);
  assert.deepEqual(Object.fromEntries(login.searchParams), {
    response_type: 'code', scope: 'openid profile', client_id: clientId, redirect_uri: redirectUri,
    code_challenge_method: 'S256', code_challenge: 'digest', state: 'state', nonce: 'original',
  });
  for (const switchAccount of [true, false, 'true']) {
    const prompt = new URL(client.authorizationUrl({ ...auth, switchAccount })).searchParams.get('prompt');
    assert.equal(prompt, switchAccount === true ? 'login' : null);
  }
  const { expiresAt, ...profile } = await client.exchange(exchange);
  assert.deepEqual(site.grant, {
    client_id: clientId, code: 'once', code_verifier: 'verifier',
    redirect_uri: redirectUri, grant_type: 'authorization_code',
  });
  assert.ok(expiresAt > Date.now());
  assert.deepEqual(profile, { subject: 'actor-id', name: '研发工程师', department: '视觉研发', source: 'local' });
  for (const changed of [{ id: 'other' }, { owner: 'built-in' }, { isForbidden: true }, { oidc: 'foreign' }]) {
    const original = site.account;
    site.account = { ...original, ...changed };
    await assert.rejects(client.exchange(exchange), /当前账号/);
    site.account = original;
  }
});

test('Casdoor rejects untrusted endpoints and invalid ID tokens before calling get-account', async t => {
  const site = await provider(t);
  const client = await createCasdoor(site.file);
  for (const claims of [
    { nonce: 'wrong' }, { iss: 'https://other.example.org' }, { exp: 1 },
    { aud: ['someone-else', clientId] }, { azp: 'other' }, { tokenType: 'access-token' },
  ]) {
    await site.sign(claims);
    await assert.rejects(client.exchange(exchange), /校验失败/);
  }
  await site.sign({}, (await generateKeyPair('RS256')).privateKey);
  await assert.rejects(client.exchange(exchange), /校验失败/);
  assert.equal(site.calls, 0);
  site.metadata.revocation_endpoint = 'https://foreign.example.org/revoke';
  await assert.rejects(createCasdoor(site.file), /连接地址/);
  delete site.metadata.revocation_endpoint;
  site.metadata.token_endpoint = 'https://foreign.example.org/token';
  await assert.rejects(createCasdoor(site.file), /连接地址/);
});

test('Casdoor refresh rotates a public client grant, reloads the account and supports best-effort logout', async t => {
  const site = await provider(t, { refreshDays: 180, browserDays: 7 });
  const client = await createCasdoor(site.file);
  assert.equal(client.refreshDays, 180);
  assert.equal(client.browserDays, 7);
  site.refreshToken = 'first';
  const { refreshToken, subject } = await client.exchange(exchange);
  assert.equal(refreshToken, 'first');
  site.refreshToken = 'rotated';
  site.account.groups = ['iam/数据分析'];
  await site.sign({ nonce: undefined });
  const { expiresAt, ...profile } = await client.refresh({ refreshToken, subject });
  assert.deepEqual(site.grant, { client_id: clientId, grant_type: 'refresh_token', refresh_token: 'first' });
  assert.ok(expiresAt > Date.now());
  assert.deepEqual(profile, {
    subject, name: '研发工程师', department: '数据分析', source: 'local', refreshToken: 'rotated',
  });
  await client.revoke(profile.refreshToken);
  assert.deepEqual(site.revoke, {
    method: 'POST', params: { client_id: clientId, token: 'rotated', token_type_hint: 'refresh_token' },
  });
  site.revokeFailure = true;
  await client.revoke(profile.refreshToken);
});

test('Casdoor refresh rejects substituted identities, invalid signatures and disabled accounts', async t => {
  const site = await provider(t);
  const client = await createCasdoor(site.file);
  const refresh = () => client.refresh({ subject: 'actor-id', refreshToken: 'first' });
  for (const claims of [{ sub: 'other' }, { exp: 1 }, { aud: ['other'] }, { tokenType: 'access-token' }]) {
    await site.sign({ nonce: '', ...claims });
    await assert.rejects(refresh(), { status: 401 });
  }
  await site.sign({}, (await generateKeyPair('RS256')).privateKey);
  await assert.rejects(refresh(), { status: 401 });
  assert.equal(site.calls, 0);
  await site.sign({ nonce: '' });
  const original = site.account;
  for (const change of [{ id: 'other' }, { owner: 'other' }, { isForbidden: true }, { isDeleted: true }]) {
    site.account = { ...original, ...change };
    await assert.rejects(refresh(), { status: 401 });
  }
});

test('Casdoor refresh distinguishes rejected grants from outages without exposing credentials', async t => {
  const site = await provider(t);
  const client = await createCasdoor(site.file);
  const refreshToken = 'private-fixture';
  for (const [httpStatus, error, expected] of [
    [400, 'invalid_grant', 401], [401, 'invalid_token', 401], [400, 'temporarily_unavailable', 503],
    [429, 'access_denied', 503], [500, 'invalid_grant', 503], [null, 'timeout', 503],
  ]) {
    site.tokenFailure = () => {
      if (!httpStatus) throw new Error(refreshToken);
      return Response.json({ error, error_description: refreshToken }, { status: httpStatus });
    };
    await assert.rejects(client.refresh({ subject: 'actor-id', refreshToken }), err => {
      assert.equal(err.status, expected);
      assert.ok(!err.message.includes(refreshToken));
      return true;
    });
  }
  assert.equal(site.calls, 0);
});
