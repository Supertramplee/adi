// Run on the source build with .platform/dsh/node_modules/.bin/tsx scripts/check-platform.mts.
// The desktop's own Node-mode child, auth and IPC transport, with disposable profiles only.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readdir, realpath, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { prepareProfile } from './platform-profile.mjs';
import { prepareDevelopmentProject } from '../.platform/dsh/apps/desktop/scripts/development-project.ts';
import { resolveDesktopBuildTarget } from '../.platform/dsh/apps/desktop/scripts/desktop-build-paths.mjs';
import { DESKTOP_HOST_PROTOCOL_VERSION } from '../.platform/dsh/apps/desktop/src/host-protocol.ts';
import { DesktopHostProcess, type DesktopHostReady } from '../.platform/dsh/apps/desktop/src/host-process.ts';
import { DesktopProjectManager } from '../.platform/dsh/apps/desktop/src/project-manager.ts';
import { resolveDesktopPaths } from '../.platform/dsh/apps/desktop/src/paths.ts';
import { WorkspaceChannel } from '../.platform/dsh/apps/desktop/src/platform-workspace.ts';
import type { DesktopClient } from '../src/Desktop.tsx';

const root = resolve(import.meta.dirname, '..');
const dsh = join(root, '.platform/dsh');
const require = createRequire(join(dsh, 'apps/desktop/package.json'));
const scratch = await realpath(await mkdtemp(join(root, '.platform/check-')));
const home = join(scratch, 'home');
const folder = join(scratch, 'workspace');
const runtime = join(scratch, 'runtime');
const prompt = '测试演示对话';
const response = '【演示回复】';

function caller({ url, authenticationCookie }: DesktopHostReady) {
  return async (method: string, request?: object) => {
    const rpcId = randomUUID();
    const res = await fetch(new URL('/api/' + method, url), {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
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

async function withHost(check: (rpc: ReturnType<typeof caller>, channel: WorkspaceChannel) => Promise<void>) {
  const profile = await prepareProfile(home);
  await new DesktopProjectManager(resolveDesktopPaths(home), { dsh: runtime }).applyRelease();
  const channel = new WorkspaceChannel();
  const host = new DesktopHostProcess(require('electron'), runtime, profile, {
    channels: [channel],
    primaryRuntime: process.env.DSH_DESKTOP_PRIMARY_RUNTIME_DIR || join(root, '.demo/DeepSeek Harness.app/Contents/Resources/runtime/primary-runtime'),
    environment: { HOME: home, PATH: process.env.PATH, DSH_HOME: home, DSH_PLATFORM_USER: 'engineer', DSH_TELEMETRY_DISABLED: '1' },
  });
  try {
    const ready = await host.start();
    const rpc = caller(ready);
    const catalog = await rpc('models/catalog');
    assert.deepEqual(catalog.groups.map(({ id }: { id: string }) => id), ['mock']);
    assert.equal(catalog.default.provider, 'mock');
    assert.equal(catalog.default.model, 'mock');
    assert.deepEqual(catalog.failures, []);
    await check(rpc, channel);
  } finally {
    channel.close();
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
  let sessionId: string;
  let projectId: string;
  await withHost(async (rpc, channel) => {
    const { workspace: { workspaceId } } = await rpc('workspace/create', { path: folder });
    ({ sessionId } = await rpc('session/create', { workspaceId }));
    assert.equal((await rpc('session/create', { workspaceId, sessionId })).sessionId, sessionId);
    const state = await channel.request(sessionId, { action: 'read' }) as DesktopClient['snapshot'];
    assert.equal(state.root, folder);
    assert.equal(state.project, null);
    await rpc('session/prompt', { requestId: randomUUID(), sessionId, mode: 'queue', content: [{ type: 'text', text: prompt }] });
    const turn = await rpc('session/wait', { sessionId, timeoutMs: 8000 });
    assert.equal(turn.reason, 'idle');
    assert.ok(JSON.stringify(turn.output.records).includes(response), '未收到本地演示回复');
    assert.deepEqual(await readdir(folder), []);
    projectId = state.projects[0].id;
    const saved = await channel.request(sessionId, { action: 'set', projectId, revision: state.revision }) as DesktopClient['snapshot'];
    assert.equal(saved.project?.id, projectId);
    const other = await rpc('session/create', { workspaceId });
    assert.notEqual(other.sessionId, sessionId);
    const result = await channel.request(other.sessionId, { action: 'preview', args: { view: 'services' } });
    assert.ok(result && typeof result === 'object' && 'preview' in result);
    assert.deepEqual((result.preview as { args: object }).args, { view: 'services', project_id: projectId });
  });
  await withHost(async (rpc, channel) => {
    const page = await rpc('session/events', { address: { kind: 'session', sessionId } });
    const text = JSON.stringify(page.records);
    assert.ok(text.includes(prompt) && text.includes(response));
    const restored = await channel.request(sessionId, { action: 'read' }) as DesktopClient['snapshot'];
    assert.equal(restored.project?.id, projectId);
  });
  console.log('Desktop Host 通过，空白复用、模拟对话、跨聊天默认项目和重启后的历史读取正常。');
} finally {
  await rm(scratch, { recursive: true, force: true });
}
