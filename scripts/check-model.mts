// Run on the source build with .platform/dsh/node_modules/.bin/tsx scripts/check-model.mts.
// The desktop's own Node-mode child, auth and IPC transport, with disposable profiles only.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readdir, realpath, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { listModels } from '../plugins/platform-model/wire.mjs';
import { prepareProfile } from './platform-profile.mjs';
import { prepareDevelopmentProject } from '../.platform/dsh/apps/desktop/scripts/development-project.ts';
import { resolveDesktopBuildTarget } from '../.platform/dsh/apps/desktop/scripts/desktop-build-paths.mjs';
import { DESKTOP_HOST_PROTOCOL_VERSION } from '../.platform/dsh/apps/desktop/src/host-protocol.ts';
import { DesktopHostProcess, type DesktopHostReady, type DesktopHostChild } from '../.platform/dsh/apps/desktop/src/host-process.ts';
import { DesktopProjectManager } from '../.platform/dsh/apps/desktop/src/project-manager.ts';
import { resolveDesktopPaths } from '../.platform/dsh/apps/desktop/src/paths.ts';

const root = resolve(import.meta.dirname, '..');
const dsh = join(root, '.platform/dsh');
const require = createRequire(join(dsh, 'apps/desktop/package.json'));
const scratch = await realpath(await mkdtemp(join(root, '.platform/check-')));
const home = join(scratch, 'home');
const folder = join(scratch, 'workspace');
const runtime = join(scratch, 'runtime');
const prompt = '请用阿拉伯数字回答 37 + 86 的计算结果，不需要解释。';
const route = { ok: true, version: 'smoke', baseUrl: process.argv[2] || 'http://127.0.0.1:28000/v1', modelId: process.argv[3] || 'Qwen3.8-27B', apiKey: '' };
const models = await listModels(route);
let rejected = false;
let calls = 0;
let sessionId: string;

interface RecordEntry {
  event: { type: string; data: { message?: { content: { type: string; text: string }[] } } };
}

function answer(records: RecordEntry[]) {
  const result = records.find(r => r.event.type === 'assistant/message')?.event.data.message;
  return result?.content.filter(block => block.type === 'text').map(block => block.text).join('') ?? '';
}

const channel = {
  attach(child: DesktopHostChild) {
    return (data: unknown) => {
      const msg = data as { type: string, serial: number, sessionId: string, modelId: string, version: string };
      if (msg?.type === 'platform:model:catalog') {
        child.send({ type: msg.type, models, defaultModel: route.modelId, version: route.version });
        return true;
      }
      if (msg?.type === 'platform:model:invalid') {
        rejected = true;
        return true;
      }
      if (msg?.type !== 'platform:model:resolve') return false;
      assert.equal(msg.sessionId, sessionId);
      assert.equal(msg.modelId, route.modelId);
      assert.equal(msg.version, route.version);
      child.send({ type: 'platform:model:result', serial: msg.serial, result: route });
      calls++;
      return true;
    };
  },
};

function caller({ url, authenticationCookie }: DesktopHostReady) {
  return async (method: string, request?: object) => {
    const rpcId = randomUUID();
    const res = await fetch(new URL('/api/' + method, url), {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(65000),
      headers: { 'content-type': 'application/json', cookie: authenticationCookie },
      body: JSON.stringify({ type: 'client-request', rpcId, method, payload: { args: { request } } }),
    });
    assert.equal(res.status, 200, method);
    const envelope = await res.json() as { rpcId: string; result: { ok: boolean; value: any; error?: unknown } };
    assert.equal(envelope.rpcId, rpcId);
    assert.equal(envelope.result.ok, true, method + ' ' + JSON.stringify(envelope.result.error));
    return envelope.result.value;
  };
}

async function withHost(check: (rpc: ReturnType<typeof caller>) => Promise<void>) {
  const profile = await prepareProfile(home, { real: true, defaultModel: route.modelId });
  await new DesktopProjectManager(resolveDesktopPaths(home), { dsh: runtime }).applyRelease();
  const host = new DesktopHostProcess(require('electron'), runtime, profile, {
    channels: [channel],
    primaryRuntime: process.env.DSH_DESKTOP_PRIMARY_RUNTIME_DIR || join(root, '.demo/DeepSeek Harness.app/Contents/Resources/runtime/primary-runtime'),
    environment: { HOME: home, PATH: process.env.PATH, DSH_HOME: home, DSH_PLATFORM_USER: 'model-check', DSH_TELEMETRY_DISABLED: '1' },
  });
  try {
    const ready = await host.start();
    const boot = ready.injections?.find((row: any) => row.name === '__DSH_BOOT__') as { value: { entries: { id: string }[] } };
    const modules = boot.value.entries.map(row => row.id);
    for (const id of ['ui-model-selection', 'ui-settings', 'ui-settings-general', 'ui-settings-models',
      'ui-settings-account', 'ui-agent-preset', 'ui-sidebar-terminal', 'ui-settings-agent-loop']) {
      assert.ok(modules.includes('@deepseek-ai/dsh-client-' + id), id);
    }
    assert.ok(modules.includes('@platform/desktop-settings'));
    const rpc = caller(ready);
    const catalog = await rpc('models/catalog');
    const group = catalog.groups.find(({ id }: { id: string }) => id === 'platform');
    assert.ok(group?.models.some(({ id }: { id: string }) => id === route.modelId));
    const settings = await rpc('settings/describe');
    assert.equal(settings.hasDocument, true);
    assert.ok(settings.namespaces.some(({ ns }: { ns: string }) => ns === 'llm-pi-ai'));
    assert.equal(catalog.default.provider, 'platform');
    assert.equal(catalog.default.model, route.modelId);
    assert.deepEqual(catalog.failures, []);
    await check(rpc);
  } finally {
    await host.stop();
  }
}

try {
  prepareDevelopmentProject({
    projectDir: runtime, cliDir: join(dsh, 'apps/cli'), hostDir: join(dsh, 'apps/desktop-host'),
    dependencyDir: join(dsh, 'node_modules/.pnpm/node_modules'),
    release: { schemaVersion: 1, version: require('./package.json').version, hostProtocolVersion: DESKTOP_HOST_PROTOCOL_VERSION,
      nodeVersion: process.versions.node, pnpmVersion: require('./node_modules/pnpm/package.json').version },
    target: resolveDesktopBuildTarget(),
  });
  await mkdir(folder);
  await withHost(async rpc => {
    const { workspace: { workspaceId } } = await rpc('workspace/create', { path: folder });
    ({ sessionId } = await rpc('session/create', { workspaceId }));
    const { selected } = await rpc('session/selectModel', { sessionId, provider: 'platform', model: route.modelId });
    assert.equal(selected.model, route.modelId);
    assert.equal(calls, 0, '模型目录和新建会话不能发起推理');
    await rpc('session/prompt', { requestId: randomUUID(), sessionId, mode: 'queue', content: [{ type: 'text', text: prompt }] });
    const turn = await rpc('session/wait', { sessionId, timeoutMs: 60000 });
    assert.equal(turn.reason, 'idle');
    assert.equal(rejected, false, '空 Key 被拒绝');
    assert.ok(answer(turn.output.records).includes('123'), '未收到实际模型回复');
    assert.ok(calls >= 1);
    assert.deepEqual(await readdir(folder), []);
  });
  const completed = calls;
  await withHost(async rpc => {
    const page = await rpc('session/events', { address: { kind: 'session', sessionId } });
    const history = JSON.stringify(page.records);
    assert.ok(history.includes(prompt) && answer(page.records).includes('123'));
    assert.ok(!history.includes(route.baseUrl));
    assert.equal(calls, completed, '重启不得重放推理');
  });
  console.log('DSH 原生模块、设置接口和模型选择正常。空 Key 问答与重启历史通过。');
} finally {
  await rm(scratch, { recursive: true, force: true });
}
