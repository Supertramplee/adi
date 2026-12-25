// Electron Main only. Persist a site-bound device handle, never IAM or API keys.
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { authenticate, defaultCenter, endSession, readSite, resumeSession } from './center-client.mjs';

export function createDeviceLogin(directory, storage) {
  const location = join(directory, 'config-center.url');
  const encryptedFile = join(directory, 'iam-device.enc');
  const plainFile = join(directory, 'iam-device.json');
  const optOut = join(directory, 'iam-session-only');
  const clear = () => Promise.all([encryptedFile, plainFile].map(file => rm(file, { force: true })));
  const canEncrypt = async () => typeof storage?.encryptStringAsync === 'function' &&
    typeof storage.decryptStringAsync === 'function' && await storage.isAsyncEncryptionAvailable?.() === true;
  const address = () => readFile(location, 'utf8').catch(() => defaultCenter);
  const remember = () => readFile(optOut, 'utf8').then(() => false, () => true);
  let notice = '';

  async function persist({ deviceToken, key, site: { url, issuer, siteId } }) {
    if (!deviceToken) throw new Error('缺少设备登录凭据');
    const encrypted = await canEncrypt();
    const credential = encrypted ? encryptedFile : plainFile;
    const record = JSON.stringify({ deviceToken, key, url, issuer, siteId });
    const bytes = encrypted ? await storage.encryptStringAsync(record) : record;
    const temp = credential + '.' + process.pid;
    try {
      await writeFile(temp, bytes, { mode: 0o600, flag: 'wx' });
      await rename(temp, credential);
      await rm(encrypted ? plainFile : encryptedFile, { force: true });
    } finally { await rm(temp, { force: true }); }
  }

  async function saveOrUseOnce(grant) {
    try { await persist(grant); }
    catch {
      await clear();
      grant.persistenceUnavailable = true;
    }
  }

  // Share one renewal between wake, the expiry timer and in-flight configuration reads.
  function manage(grant) {
    let active, closing;
    grant.renew = grant.deviceToken ? async () => {
      if (closing) throw new Error('会话已关闭');
      if (active) return active;
      active = (async () => {
        const next = await resumeSession(grant.site, grant.deviceToken, grant.key);
        Object.assign(grant, next);
        if (!grant.persistenceUnavailable) await saveOrUseOnce(grant);
      })();
      try { await active; } finally { active = undefined; }
    } : undefined;
    grant.end = logout => {
      closing ??= (async () => {
        await active?.catch(() => {});
        try {
          if (logout) await clear();
        } finally { await endSession(grant, logout || grant.persistenceUnavailable); }
      })();
      return closing;
    };
    return grant;
  }

  async function restore() {
    if (!await remember()) return;
    let encrypted, record;
    try {
      // A locked or damaged encrypted file must never be interpreted as plaintext.
      encrypted = await readFile(encryptedFile).catch(error => {
        if (error.code !== 'ENOENT') throw error;
      });
      if (!encrypted) record = await readFile(plainFile, 'utf8');
    } catch (error) {
      if (error.code !== 'ENOENT') notice = '无法读取设备登录信息，请重新登录。';
      return;
    }
    try {
      if (encrypted) {
        if (!await canEncrypt()) throw new Error();
        record = (await storage.decryptStringAsync(encrypted)).result;
      }
      const saved = JSON.parse(record);
      if (!saved || typeof saved.deviceToken !== 'string' || !/^[\w-]{43}$/.test(saved.deviceToken) ||
          saved.url !== await address()) throw new Error();
      const site = await readSite(saved.url);
      if (site.siteId !== saved.siteId || site.issuer !== saved.issuer) throw new Error();
      const next = await resumeSession(site, saved.deviceToken, saved.key);
      await saveOrUseOnce(next);
      return manage(next);
    } catch (error) {
      if (error.status === 401) {
        await clear();
        notice = '设备登录已失效，请重新登录。';
      } else notice = '未能恢复登录，请检查站点连接或重新登录。';
    }
  }
  async function signIn(input, open, signal, options = {}) {
    const keep = options.remember !== false;
    const grant = await authenticate(input, open, signal, {
      remember: keep, switchAccount: options.switchAccount === true,
    });
    try {
      signal.throwIfAborted();
      await clear();
      if (keep) {
        await rm(optOut, { force: true });
        await saveOrUseOnce(grant);
      } else await writeFile(optOut, '1', { mode: 0o600 });
      await writeFile(location, grant.site.url, { mode: 0o600 });
      return manage(grant);
    } catch (error) {
      await Promise.all([clear(), endSession(grant, true)]);
      throw error;
    }
  }
  return { restore, signIn, info: async () => ({ url: await address(), remember: await remember(), notice }) };
}
