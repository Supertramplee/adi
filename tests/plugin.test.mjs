import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import React from 'react';

test('DSH adds one right tab and respects manual dismissal across session changes', async () => {
  const root = new URL('../plugins/aip-workbench/', import.meta.url);
  const manifest = JSON.parse(await readFile(new URL('package.json', root), 'utf8'));
  const source = await readFile(new URL(manifest.exports['./client'], root), 'utf8');
  let module;
  const html = '<main>Preview</main>';
  runInNewContext(source, {
    window: { __ModuleLoader__: { load(value) { module = value; } } },
    __AIP_PREVIEW_HTML__: html,
  });
  assert.equal(module.id, manifest.name);
  const plugin = module.factory(name => {
    assert.equal(name, 'react');
    return { ...React, useEffect: run => run() };
  });

  const slots = new Map();
  const opened = [];
  let current;
  let tab;
  plugin.apply({
    effect: run => run(),
    slots: {
      inject: (_, run) => run(),
      register: (options, render) => slots.set(options.name, { options, render }),
    },
    sidebarRightTabs: { register: definition => { tab = definition; } },
    sidebarRight: {
      mounted: { getSnapshot: () => current },
      openTab: kind => opened.push([current, kind]),
    },
  });

  assert.deepEqual([...slots.keys()].sort(), ['shell.overlay', 'sidebar.right.pane.tab']);
  const body = slots.get('sidebar.right.pane.tab');
  assert.equal(body.options.key, manifest.name);
  assert.equal(tab.id, manifest.name);
  assert.equal(tab.guide[0].title(), 'AIP 工作台');
  const frame = body.render();
  assert.equal(frame.type, 'iframe');
  assert.equal(frame.props.srcDoc, html);
  assert.equal(frame.props.sandbox, 'allow-scripts');

  const observer = slots.get('shell.overlay');
  const { sidebarMounted } = observer.options.inject().hooks;
  for (current of [undefined, 'a', 'a', undefined, 'a', 'b', 'a']) {
    assert.equal(observer.render({ useSidebarMounted: select => select(sidebarMounted.getSnapshot()) }), null);
  }
  assert.deepEqual(opened, [['a', 'aip-workbench'], ['b', 'aip-workbench']]);
});

test('private frame channel stays with its originating DSH session and rejects a closed tab', { timeout: 3000 }, async t => {
  const root = new URL('../plugins/aip-workbench/', import.meta.url);
  const source = await readFile(new URL('client.js', root), 'utf8');
  const bridge = await readFile(new URL('frame.js', root), 'utf8');
  const calls = [];
  const main = new EventTarget();
  let definition, body, dispose;
  main.__ModuleLoader__ = { load(value) { definition = value; } };
  main.platformDesktop = {
    async workspace(sessionId, request) {
      calls.push([sessionId, request.action]);
      return { ok: true, sessionId };
    },
  };
  runInNewContext(source, {
    window: main, MessageChannel, CustomEvent, __AIP_FRAME_JS__: bridge,
    __AIP_PREVIEW_HTML__: '<head></head>',
  });
  definition.factory(() => ({
    ...React, useEffect(run) { dispose = run(); }, useRef: () => ({ current: null }),
    useCallback: fn => fn, useMemo: fn => fn(),
  })).apply({
    effect: run => run(), sidebarRightTabs: { register() {} },
    slots: {
      inject: (_, run) => run(),
      register({ name }, render) { if (name === 'sidebar.right.pane.tab') body = render; },
    },
  });
  const controller = new AbortController();
  const tab = body({ sessionId: 'original', useTabInfo: () => ({ tab: { visible: true, signal: controller.signal } }) });
  const frame = tab.type(tab.props);
  assert.ok(frame.props.srcDoc.includes('<head><script>' + bridge));
  const child = new EventTarget();
  const refresh = t.mock.fn();
  child.addEventListener('aip-refresh', refresh);
  runInNewContext(bridge, { window: child, parent: main, setTimeout, clearTimeout, Event });
  let port;
  t.after(() => { port?.close(); dispose(); });
  const first = child.aipRequest({ action: 'set', sessionId: 'forged' });
  frame.props.onLoad({ currentTarget: { contentWindow: {
    postMessage(data, _, ports) {
      [port] = ports;
      child.dispatchEvent(Object.assign(new Event('message'), { source: main, data, ports }));
    },
  } } });
  assert.equal((await first).sessionId, 'original');
  assert.equal(refresh.mock.callCount(), 0);
  const refreshed = new Promise(resolve => child.addEventListener('aip-refresh', resolve, { once: true }));
  main.dispatchEvent(new Event('focus'));
  await refreshed;
  controller.abort();
  port.postMessage({ id: 2, request: { action: 'clear' } });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, [['original', 'set']]);
});
