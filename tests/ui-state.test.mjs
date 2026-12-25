import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { build } from 'vite';
import { sampleRun } from '../plugins/aip-workbench/samples.mjs';

// Exercise only state and bridge messages. DOM dimensions are fixed, no visual assertions.
test('a later workspace read wins, the host selects the project and the layout only restores view state', async t => {
  const output = await build({
    configFile: false, logLevel: 'silent',
    define: { 'process.env.NODE_ENV': '"production"' },
    build: {
      write: false,
      lib: { entry: fileURLToPath(new URL('../src/main.tsx', import.meta.url)), name: 'App', formats: ['iife'] },
    },
  });
  const dom = new JSDOM('<div id="root"></div>', { runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom;
  t.after(() => window.close());
  const { document } = window;
  const requests = [];
  Object.defineProperties(window.HTMLElement.prototype, {
    clientWidth: { get: () => 800 },
    clientHeight: { get: () => 600 },
  });
  window.HTMLCanvasElement.prototype.getContext = () => null;
  window.__AIP_DESKTOP__ = true;
  window.aipRequest = payload => new Promise(resolve => requests.push({ payload, resolve }));
  const waitFor = async predicate => {
    for (let i = 0; i < 100 && !predicate(); i++) await delay(5);
    assert.ok(predicate());
  };
  const first = { id: 'a', name: '表面检测', inputVersion: 'OM', serviceId: 'om-001', defects: sampleRun() };
  const second = { id: 'b', name: '边缘复核', inputVersion: 'EDGE', serviceId: 'edge-002', defects: sampleRun(24680) };
  const snapshot = {
    ok: true, root: '/review', userId: 'engineer', sessionId: 'chat', siteId: 'demo-site',
    configured: true, revision: 'r2', projects: [first, second], project: second, history: [],
    layout: {
      projectId: 'a', mode: 'right', ratio: 0.625, threshold: 93,
      views: [{ view: 'result', focus: { id: 12 } }, { view: 'dataset', dataset: { query: '023', selectedId: 23 } }],
    },
  };
  window.eval(output[0].output.find(item => item.type === 'chunk').code);
  await waitFor(() => requests.length === 1);
  window.dispatchEvent(new window.Event('aip-refresh'));
  await waitFor(() => requests.length === 2);
  requests[1].resolve(snapshot);
  const query = css => document.querySelector(css);
  await waitFor(() => query('.dataset-preview'));
  requests[0].resolve({ ...snapshot, revision: 'r1', project: first, layout: null });
  await delay(10);
  assert.equal(query('.aip-current').textContent, second.name);
  assert.equal(query('.wb-node').style.width, '500px');
  assert.match(query('.rv-title').textContent, /W-12.*93\.00/);
  assert.equal(query('.sample-panel .mono').textContent, 'D-012');
  assert.equal(query('.sample-foot strong').textContent, second.defects[11].score.toFixed(2));
  assert.equal(query('.dataset-search input').value, '023');
  assert.equal(query('.dataset-identity strong').textContent, 'D-023');

  window.dispatchEvent(new window.Event('aip-refresh'));
  await waitFor(() => requests.length === 3);
  requests[2].resolve({ ...snapshot, configured: false, revision: 'r3', project: null, issue: '未指定 AIP 项目' });
  await waitFor(() => !query('.layout-host'));
  assert.equal(query('.aip-current').textContent, '未指定 AIP 项目');
  assert.deepEqual(requests.map(({ payload }) => payload.action), ['read', 'read', 'read']);
});
