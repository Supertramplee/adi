import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { JSDOM } from 'jsdom';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { profilePatch } from '../scripts/profile.mjs';

function snapshot(initial) {
  let value = initial;
  const listeners = new Set();
  return {
    getSnapshot: () => value,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    set(next) { value = next; for (const listener of listeners) listener(); },
  };
}

async function mount(t, extra = {}) {
  const root = new URL('../plugins/platform-settings/', import.meta.url);
  const manifest = JSON.parse(await readFile(new URL('package.json', root), 'utf8'));
  const patch = profilePatch({ real: extra.real });
  assert.ok(patch.includes(JSON.stringify(fileURLToPath(new URL(manifest.main, root)))));
  const account = { userId: 'guest', name: '访客', source: 'federated', siteId: 'demo-site' };
  let entry;
  const platformDesktop = { account: async () => account, logout: t.mock.fn(async () => {}), ...extra };
  runInNewContext(await readFile(new URL(manifest.exports['./client'], root), 'utf8'), {
    window: { __ModuleLoader__: { load(module) { entry = module; } }, platformDesktop },
  });
  assert.equal(entry.id, manifest.name);
  const modules = {
    react: React, '@deepseek-ai/dsh-client-store': { createSnapshotStore: snapshot },
    '@deepseek-ai/dsh-client-ui-primitives': { Button: 'button', IconShieldOutlineMedium: 'svg' },
  };
  const plugin = entry.factory(name => modules[name]);
  assert.deepEqual([...plugin.inject].sort(), ['locale', 'slots']);
  const registrations = [];
  const disposers = [];
  let messages;
  const translate = key => messages.zh[key];
  plugin.apply({
    effect(fn) { disposers.push(fn()); },
    locale: {
      register(_ns, dictionaries) { messages = dictionaries; return () => {}; },
      bind: () => translate,
    },
    slots: {
      inject(_slot, register) { register(); },
      register(options, render) { registrations.push({ ...options, render }); },
    },
  });
  t.after(() => { for (const dispose of disposers.reverse()) dispose(); });
  // Extra pages must not replace any native section, launcher, notice or composer slot.
  assert.deepEqual(registrations.map(({ name, id }) => [name, id]).sort(), [
    ['settings.section', 'platform-center'], ['settings.section.icon', 'platform-center'],
    ['sidebar.brand.name', undefined],
  ]);
  const section = registrations.find(x => x.name === 'settings.section');
  const controls = section.inject();
  const render = () => renderToStaticMarkup(React.createElement(section.render, {
    ...controls, t: translate, useModel: selector => selector(controls.hooks.model.getSnapshot()),
  }));
  return { section, controls, render, platformDesktop, account };
}

test('one extra native settings page retains account and sign-out without taking over the composer', async t => {
  const { section, controls, account, platformDesktop, render } = await mount(t);
  assert.equal(section.label(), '配置中心');
  assert.match(render(), /演示账号/);
  assert.doesNotMatch(render(), /个人 API Key/);
  assert.equal(await controls.read(), account);
  await controls.logout();
  assert.equal(platformDesktop.logout.mock.callCount(), 1);
});

test('configuration center handles anonymous H800, Key updates and newer site changes without owning model selection', async t => {
  const view = {
    baseUrl: 'https://model.example.com/v1', modelId: 'qwen', version: 'v1',
    configured: false, authMode: 'optional', ready: true,
  };
  let active = view;
  let changed;
  const model = t.mock.fn(async () => active);
  const { controls, render } = await mount(t, {
    real: true, model,
    onModelChange(cb) { changed = cb; return () => { changed = undefined; }; },
    saveKey: async (key, version) => {
      assert.equal(version, active.version);
      assert.equal(key, 'example-only');
      return active = { ...active, configured: true, ready: true, version: 'v3' };
    },
    clearKey: async version => {
      assert.equal(version, 'v3');
      return active = { ...active, configured: false, ready: false, version: 'v4' };
    },
    acceptModel: async version => {
      assert.equal(version, 'v5');
      return active = { ...active, needsConfirmation: false };
    },
  });
  assert.equal(model.mock.callCount(), 0);
  await controls.refresh();
  assert.match(render(), /IAM 账号/);
  assert.match(render(), /未配置，可直接调用/);
  assert.match(render(), /type="password"/);
  const old = Promise.withResolvers();
  active = old.promise;
  const stale = controls.refresh();
  changed(active = { ...view, version: 'v2', authMode: 'required', ready: false });
  old.resolve(view);
  await stale;
  assert.match(render(), /请配置个人 API Key/);
  await controls.saveKey('example-only', 'v2');
  assert.equal(JSON.stringify(controls.hooks.model.getSnapshot()).includes('example-only'), false);
  assert.doesNotMatch(render(), /example-only/);
  assert.match(render(), /删除个人 API Key/);
  await controls.clearKey('v3');
  assert.match(render(), /请配置个人 API Key/);
  active = { ...view, authMode: 'none', needsConfirmation: true, version: 'v5' };
  await controls.refresh();
  assert.match(render(), /确认使用此服务/);
  await controls.acceptModel('v5');
  assert.doesNotMatch(render(), /type="password"/);
  assert.match(render(), /无需 API Key/);
  active = { ...view, configured: true, ready: false };
  await controls.refresh();
  assert.match(render(), /检查或更新个人 API Key/);
});

test('failed settings reads hide obsolete controls and raw errors', async t => {
  const { controls, render } = await mount(t, {
    real: true, onModelChange: () => () => {},
    model: async () => { throw new Error('sensitive response'); },
  });
  await controls.refresh();
  assert.match(render(), /暂时无法读取/);
  assert.doesNotMatch(render(), /sensitive response|type="password"/);
});

test('IAM sign-in distinguishes browser SSO from account switching and handles cancellation and stale probes', async t => {
  const path = new URL('../desktop/', import.meta.url);
  const { window } = new JSDOM(await readFile(new URL('login.html', path), 'utf8'));
  t.after(() => window.close());
  const first = Promise.withResolvers();
  const signIn = Promise.withResolvers();
  const login = {
    info: async () => ({ demo: false, url: 'http://127.0.0.1:18280', notice: '请重新登录 <IAM>' }),
    site: url => url === 'https://new.example.com' ? { name: '新站点', issuer: 'https://iam.example.com' } : first.promise,
    enter: t.mock.fn(() => signIn.promise),
    cancel: t.mock.fn(async () => {}),
  };
  const { document, FormData } = window;
  const actions = { 'platform:login-info': login.info, 'platform:site': login.site,
    'platform:login': login.enter, 'platform:cancel-login': login.cancel };
  runInNewContext(await readFile(new URL('login.cjs', path), 'utf8'), {
    require: () => ({
      contextBridge: { exposeInMainWorld(name, api) { window[name] = api; } },
      ipcRenderer: { invoke: (name, ...args) => actions[name](...args) },
    }),
  });
  runInNewContext(await readFile(new URL('login.js', path), 'utf8'), { window, document, FormData });
  await new Promise(resolve => setImmediate(resolve));
  const keep = document.querySelector('#remember');
  const switchAccount = document.querySelector('#switch-account');
  assert.equal(keep.checked, true);
  assert.equal(document.querySelector('output').textContent, '请重新登录 <IAM>');
  const field = document.querySelector('#url');
  assert.equal(field.value, 'http://127.0.0.1:18280');
  field.value = 'https://new.example.com';
  field.oninput();
  await document.querySelector('#test').onclick();
  first.resolve({ name: '旧站点' });
  await first.promise;
  assert.equal(document.querySelector('#site-name').textContent, '新站点');
  const label = document.querySelector('#center button[type=submit] span');
  assert.equal(label.textContent, '使用IAM登陆');
  const attempt = document.querySelector('#center').onsubmit({ preventDefault() {} });
  const [url, options] = login.enter.mock.calls[0].arguments;
  assert.equal(url, 'https://new.example.com');
  assert.deepEqual({ ...options }, { remember: true, switchAccount: false });
  assert.equal(field.disabled, true);
  assert.equal(keep.disabled, true);
  assert.equal(switchAccount.disabled, true);
  await document.querySelector('#cancel').onclick();
  assert.equal(login.cancel.mock.callCount(), 1);
  signIn.reject(new Error('cancelled'));
  await attempt;
  assert.equal(label.textContent, '使用IAM登陆');
  assert.equal(field.disabled, false);
  assert.equal(document.querySelector('output').value, '');
  assert.equal(keep.disabled, false);
  assert.equal(switchAccount.disabled, false);
  keep.checked = false;
  await switchAccount.onclick();
  assert.deepEqual({ ...login.enter.mock.calls[1].arguments[1] }, { remember: false, switchAccount: true });
});
