// This module runs in Electron Main. No browser-facing method returns the session or a model credential.
import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { listModels } from '../plugins/platform-model/wire.mjs';

const random = () => randomBytes(32).toString('base64url');
const hash = value => createHash('sha256').update(value).digest('base64url');
const failure = () => new Error('配置中心不可用，请检查连接并重试');
export const defaultCenter = 'http://127.0.0.1:18280';

function endpoint(raw, allowPath = false) {
  const url = new URL(raw);
  if (!(url.protocol === 'https:' || (url.protocol === 'http:' && ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname)))
    || url.username || url.password || url.search || url.hash || (!allowPath && url.pathname !== '/')) {
    throw new Error('请使用受信站点的 HTTPS 或本机回环地址');
  }
  return allowPath ? url.href.replace(/\/+$/, '') : url.origin;
}

async function request(origin, path, { method = 'GET', token, data, signal } = {}) {
  const timeout = AbortSignal.timeout(path === '/v1/auth/resume' ? 28000 : 6000);
  const res = await fetch(origin + path, {
    method, redirect: 'error', signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    headers: {
      ...(token && { authorization: 'Bearer ' + token }),
      ...(data && { 'content-type': 'application/json' }),
    },
    body: data ? JSON.stringify(data) : undefined,
  }).catch(() => { throw failure(); });
  if (!res.ok) {
    await res.body?.cancel();
    const message = res.status === 401 ? '登录已过期' : res.status === 409 ? '配置已变更，请刷新后再操作' : '配置请求未完成';
    throw Object.assign(new Error(message), { status: res.status });
  }
  return res.json().catch(() => { throw failure(); });
}

export async function readSite(input, signal) {
  const url = endpoint(input);
  const site = await request(url, '/v1/site', { signal });
  if (site.protocol !== 1 || typeof site.siteId !== 'string' || !site.siteId || typeof site.name !== 'string' || !site.name) throw failure();
  return { url, issuer: endpoint(site.issuer), siteId: site.siteId, name: site.name };
}

function respond(res, success) {
  const nonce = success ? random() : null;
  res.writeHead(success ? 200 : 401, {
    'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer',
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'" +
      (success ? `; script-src 'nonce-${nonce}'` : ''),
  });
  res.end(`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>Platform Desktop</title>
  <style>body{font:16px -apple-system,"PingFang SC",sans-serif;margin:16vh auto;width:min(85%,520px);color:#182439}
  b{color:#275bcd}h1{font-size:26px;margin:32px 0 12px}p{color:#5e6e86}</style>
  <b>Platform Desktop</b><h1>${success ? '登录成功' : '登录未完成'}</h1>
  <p>${success ? '请返回桌面应用。此页面将在 5 秒后自动关闭，如未关闭，请手动关闭此页。' : '请返回桌面应用重新登录。'}</p>
  ${success ? `<script nonce="${nonce}">setTimeout(() => window.close(), 5000)</script>` : ''}</html>`);
}

// The browser carries a short-lived single-use code. Only the initiating app knows its verifier.
export async function authenticate(input, openBrowser, cancel, options = {}) {
  const timeout = AbortSignal.timeout(300000);
  const signal = cancel ? AbortSignal.any([cancel, timeout]) : timeout;
  const site = await readSite(input, signal);
  const state = random(), verifier = random();
  const server = createServer();
  const completion = Promise.withResolvers();
  const abort = () => completion.reject(new Error('已取消登录或登录超时'));
  let handled = false;
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening', { signal });
    const port = String(server.address().port);
    server.on('request', async (req, res) => {
      const origin = 'http://127.0.0.1:' + port;
      const url = URL.parse(req.url, origin);
      if (!url || url.origin !== origin || handled || req.headers.host !== '127.0.0.1:' + port || req.method !== 'GET'
        || url.pathname !== '/auth/desktop' || url.searchParams.get('state') !== state) {
        res.writeHead(404).end();
        return;
      }
      handled = true;
      try {
        const code = url.searchParams.get('code');
        if (!code || url.searchParams.has('error')) throw new Error('Casdoor 登录未完成');
        const session = await request(site.url, '/v1/auth/exchange', {
          method: 'POST', data: { code, verifier, remember: options.remember === true }, signal,
        });
        const grant = readGrant(session, site);
        respond(res, true);
        completion.resolve(grant);
      } catch (error) {
        respond(res, false);
        completion.reject(error);
      }
    });
    signal.throwIfAborted();
    signal.addEventListener('abort', abort, { once: true });
    const params = new URLSearchParams({ port, state, challenge: hash(verifier) });
    if (options.switchAccount === true) params.set('switch', '1');
    Promise.resolve(openBrowser(site.url + '/v1/auth/start?' + params)).catch(completion.reject);
    return await completion.promise;
  } finally {
    signal.removeEventListener('abort', abort);
    server.close();
  }
}

function readGrant({ token, account, expiresAt, deviceToken }, site) {
  const valid = value => typeof value === 'string' && /^[\w-]{43}$/.test(value);
  if (!valid(token) || (deviceToken !== undefined && !valid(deviceToken)) || account?.siteId !== site.siteId ||
      ![account.userId, account.name].every(v => typeof v === 'string' && v.trim()) ||
      !Number.isFinite(expiresAt) || expiresAt <= Date.now()) throw failure();
  const { userId, name, department, source, siteId } = account;
  const key = hash(JSON.stringify([site.url, siteId, site.issuer, userId]));
  return {
    site, key, token, deviceToken, expiresAt: Math.min(expiresAt, Date.now() + 3600000),
    account: { userId, name, siteId, department: typeof department === 'string' ? department : '',
      source: ['local', 'federated'].includes(source) ? source : 'unknown' },
  };
}

export async function resumeSession(site, token, key) {
  const result = await request(site.url, '/v1/auth/resume', { method: 'POST', token });
  const next = readGrant(result, site);
  if (!next.deviceToken || next.key !== key) throw Object.assign(failure(), { status: 401 });
  return next;
}

export async function endSession(session, logout) {
  const revoke = logout || !session.deviceToken;
  const token = revoke ? session.deviceToken ?? session.token : session.token;
  await request(session.site.url, revoke ? '/v1/auth/logout' : '/v1/auth/release', {
    method: 'POST', token, signal: AbortSignal.timeout(2000),
  }).catch(() => {});
}

function publicConfig(data) {
  const { baseUrl, modelId, api, authMode, configured, updatedAt, ready, version } = data;
  if (api !== 'openai-completions' || !['none', 'optional', 'required'].includes(authMode) ||
      typeof modelId !== 'string' || !modelId || typeof version !== 'string' || !version ||
      endpoint(baseUrl, true) !== baseUrl || typeof configured !== 'boolean') throw failure();
  const usable = ready === true && (configured || authMode !== 'required');
  return {
    baseUrl, modelId, api, authMode, configured, updatedAt, version, ready: usable,
    message: usable ? '' : configured ? '个人 Key 与当前目标不匹配' : '请配置个人 API Key',
  };
}

export async function connectModel(session, home, confirmHistory = async () => false) {
  const marker = join(home, 'platform-model-target');
  await mkdir(home, { recursive: true, mode: 0o700 });
  let accepted = await readFile(marker, 'utf8').catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return '';
  });
  const lifetime = new AbortController();
  const { signal } = lifetime;
  let current, child, onChange, onExpired, invalid, closing, timer;
  let pending = Promise.resolve();
  const serial = fn => {
    const result = pending.then(() => { signal.throwIfAborted(); return fn(); });
    pending = result.catch(() => {});
    return result;
  };
  const targetOf = value => hash(JSON.stringify([value.api, value.baseUrl, value.modelId]));
  async function remember(target) {
    await writeFile(marker + '.tmp', target, { mode: 0o600 });
    await rename(marker + '.tmp', marker);
    accepted = target;
  }
  // A short access session never becomes a permanent bearer. Renew while
  // running, after sleep, or on the first 401 after the center restarted.
  function schedule(retry = false) {
    clearTimeout(timer);
    if (!onExpired || signal.aborted) return;
    const remaining = session.expiresAt - Date.now();
    const advance = session.renew ? Math.min(120000, Math.floor(remaining / 5)) : 0;
    const delay = retry ? Math.min(30000, remaining) : remaining - advance;
    timer = setTimeout(wake, Math.max(0, delay));
    timer.unref();
  }
  async function renew() {
    if (!session.renew) {
      onExpired?.(true);
      throw new Error('请重新登录');
    }
    try {
      await session.renew();
      signal.throwIfAborted();
      schedule();
    } catch (error) {
      signal.throwIfAborted();
      if (error.status === 401) onExpired?.(true);
      else if (session.expiresAt <= Date.now()) onExpired?.(false);
      else schedule(true);
      throw error;
    }
  }
  function wake() {
    void serial(async () => {
      const remaining = session.expiresAt - Date.now();
      if (remaining <= 0 || (session.renew && remaining <= 120000)) await renew();
      else schedule();
    }).catch(() => {});
  }
  async function api(path, method = 'GET', data) {
    const call = () => request(session.site.url, '/v1/me/' + path, { method, token: session.token, data, signal });
    if (Date.now() >= session.expiresAt) await renew();
    try {
      const result = await call();
      signal.throwIfAborted();
      return result;
    } catch (error) {
      if (error.status !== 401) throw error;
      // The center validates the session before applying any mutation.
      await renew();
      const result = await call();
      signal.throwIfAborted();
      return result;
    }
  }
  function catalog() {
    return { type: 'platform:model:catalog', models: current?.ready ? current.models : [],
      defaultModel: current?.modelId, version: current?.version, message: current?.message };
  }
  function show(next) {
    if (signal.aborted) return;
    if (!next.ready) next = { ...next, models: [] };
    const changed = JSON.stringify(next) !== JSON.stringify(current);
    current = next;
    if (changed) {
      if (child?.connected) child.send(catalog(), () => {});
      onChange?.(next);
    }
    return next;
  }
  async function credential(info) {
    const { baseUrl, modelId, version } = info;
    const { apiKey } = await api('agent-key/resolve', 'POST', { baseUrl, modelId, version });
    const expected = info.configured && info.authMode !== 'none';
    if (typeof apiKey !== 'string' || (expected ? !/^[!-~]{1,4096}$/.test(apiKey) : apiKey !== '')) throw failure();
    return apiKey;
  }
  async function refresh(acceptVersion, reload = false) {
    let value;
    try {
      value = publicConfig(await api('agent-config'));
    } catch (error) {
      if (current) show({ ...current, ready: false, message: '请重新连接配置中心' });
      throw error;
    }
    const target = targetOf(value);
    if (!accepted || acceptVersion === value.version) await remember(target);
    if (accepted !== target) return show({ ...value, needsConfirmation: true, ready: false, message: '模型目标已更新，请在设置中确认' });
    if (!value.ready) return show(value);
    if (invalid === value.version && !reload) return show({ ...value, ready: false, message: '模型拒绝了当前凭据，请检查权限或更新个人 Key' });
    if (!reload && current?.ready && current.version === value.version) return current;
    try {
      const apiKey = await credential(value);
      const models = await listModels({ ...value, apiKey }, signal);
      invalid = undefined;
      return show({ ...value, models });
    } catch (error) {
      signal.throwIfAborted();
      const message = error.code === 'AUTH' ? '模型认证失败，请检查个人 API Key' : '无法获取模型列表，请检查设置后重新加载';
      return show({ ...value, ready: false, message });
    }
  }
  async function change(version, apiKey, remove) {
    const info = await refresh();
    if (info.version !== version) throw new Error('配置已变更，请重新确认');
    if (!remove) {
      if (info.needsConfirmation || info.authMode === 'none') throw new Error('请先检查模型目标');
      if (typeof apiKey !== 'string' || !/^[!-~]{1,4096}$/.test(apiKey)) throw new Error('请输入有效的个人 Key');
      const models = await listModels({ ...info, apiKey }, signal, true).catch(() => {
        throw new Error('无法验证个人 API Key 或获取模型列表');
      });
      const saved = publicConfig(await api('agent-key', 'PUT', { version, apiKey }));
      if (targetOf(saved) !== accepted || !saved.configured || !saved.ready) return refresh();
      return show({ ...saved, models });
    }
    await api('agent-key', 'DELETE', { version });
    return refresh();
  }
  async function resolveModel(sessionId, selected, requestedVersion) {
    const info = await refresh();
    if (!info?.ready) throw new Error(info?.message || '请检查模型配置');
    const { baseUrl, version, models } = info;
    if (requestedVersion && requestedVersion !== version) throw new Error('模型配置已变更');
    // Earlier sessions used "default". Never silently remap a named selection.
    const modelId = selected === 'default' && !models.some(m => m.id === selected) ? info.modelId : selected ?? info.modelId;
    if (!models.some(m => m.id === modelId)) throw new Error('请重新选择可用模型');
    const historyDir = join(home, 'model-targets');
    const binding = join(historyDir, hash(sessionId));
    const previous = await readFile(binding, 'utf8').catch(error => {
      if (error.code !== 'ENOENT') throw error;
      return undefined;
    });
    const target = targetOf({ ...info, modelId });
    if (previous !== undefined && previous !== target && !await confirmHistory({ baseUrl, modelId })) {
      throw new Error('已取消向新模型发送历史');
    }
    const apiKey = await credential(info);
    if (previous !== target) {
      await mkdir(historyDir, { recursive: true, mode: 0o700 });
      await writeFile(binding + '.tmp', target, { mode: 0o600 });
      await rename(binding + '.tmp', binding);
    }
    return { ok: true, baseUrl, modelId, apiKey, version };
  }
  const channel = {
    attach(next) {
      child = next;
      return msg => {
        if (msg?.type === 'platform:model:catalog') {
          if (child === next && !signal.aborted && next.connected) next.send(catalog(), () => {});
          return true;
        }
        if (msg?.type === 'platform:model:invalid') {
          if (next === child && !signal.aborted && current?.version === msg.version) {
            invalid = msg.version;
            show({ ...current, ready: false, message: '模型认证失败，请检查个人 API Key' });
          }
          return true;
        }
        if (msg?.type !== 'platform:model:resolve') return false;
        if (next !== child || signal.aborted || !Number.isSafeInteger(msg.serial) || typeof msg.sessionId !== 'string' || !msg.sessionId) return true;
        serial(() => resolveModel(msg.sessionId, msg.modelId, msg.version)).catch(() => ({ ok: false, message: current?.message || '无法获取模型授权，请检查设置' }))
          .then(result => {
            if (!signal.aborted && child === next && next.connected) {
              next.send({ type: 'platform:model:result', serial: msg.serial, result }, () => {});
            }
          });
        return true;
      };
    },
  };
  const client = {
    channel,
    wake,
    watch(change, expired) { onChange = change; onExpired = expired; schedule(); },
    get defaultModel() {
      return current?.models?.find(m => m.id === current.modelId)?.id ?? current?.models?.[0]?.id ?? current?.modelId;
    },
    model: () => serial(() => refresh(undefined, true)),
    acceptModel: version => serial(() => refresh(version)),
    saveKey: (key, version) => serial(() => change(version, key, false)),
    clearKey: version => serial(() => change(version, undefined, true)),
    close(logout = true) {
      if (!closing) {
        clearTimeout(timer);
        lifetime.abort();
        if (child?.connected) child.send({ type: 'platform:logout' }, () => {});
        closing = session.end ? session.end(logout) : endSession(session, logout);
      }
      return closing;
    },
  };
  await client.model().catch(() => {}); // Unavailable models must not block access to local history.
  return client;
}
