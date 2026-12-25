import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { handleWorkspace } from '../plugins/aip-workbench/workspace.mjs';

const services = { action: 'preview', args: { view: 'services' } };
const read = { action: 'read' };
const parse = async path => JSON.parse(await readFile(path, 'utf8'));
const config = id => ({ schema_version: 1, site_id: 'demo-site', project_id: id });

async function workspace(t) {
  const temp = await realpath(await mkdtemp(join(tmpdir(), 'aip-workspace-')));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const root = join(temp, 'project');
  await mkdir(root);
  const ctx = { root, home: join(temp, 'home'), sessionId: 'a', siteId: 'demo-site', userId: 'engineer' };
  const call = (request, override) => handleWorkspace({ ...ctx, ...override }, request);
  const { projects: [a, b], revision } = await call(read);
  const set = (project = a, version = revision) => ({ action: 'set', projectId: project.id, revision: version });
  return { ctx, root, home: ctx.home, file: join(root, '.aip/project.json'), call, a, b, set, revision };
}

test('native roots only, shared across chats, no implicit files or inherited parent config', async t => {
  const { root, home, file, call, a, b, set, revision } = await workspace(t);
  assert.equal((await call(services)).code, 'UNBOUND');
  assert.equal((await call({ action: 'clear', revision })).configured, false);
  assert.deepEqual(await readdir(root), []);
  await assert.rejects(readdir(home), { code: 'ENOENT' });
  const nested = join(root, 'nested');
  await mkdir(nested);
  const status = await call({ ...set(), root: nested, userId: 'guest' });
  assert.equal(status.project.id, a.id);
  assert.deepEqual(await parse(file), config(a.id));
  assert.equal((await call(read, { root: nested })).project, null);
  assert.equal((await call(read, { root: nested })).issue, '未指定 AIP 项目');
  assert.equal((await call(read, { root: null })).revision, null);
  assert.equal((await call(read, { root: join(nested, 'deleted') })).revision, null);
  assert.deepEqual(await readdir(nested), []);
  assert.deepEqual((await call(services, { sessionId: 'b' })).preview, {
    operation: '查询服务列表', source: '.aip/project.json', siteId: 'demo-site', projectId: a.id,
    args: { view: 'services', project_id: a.id },
  });
  await writeFile(file, JSON.stringify(config(b.id)));
  assert.equal((await call(services)).preview.projectId, b.id);
  assert.equal((await call({ ...services, revision: status.revision })).code, 'STALE');
  assert.equal((await call(set(a, status.revision))).code, 'STALE');
  assert.deepEqual(await parse(file), config(b.id));
});

test('one-time project and service overrides are checked without changing the default or other tools', async t => {
  const { file, call, a, b, set } = await workspace(t);
  await call(set());
  for (const args of [{ view: 'services', project_id: b.id }, { view: 'service', service_id: b.serviceId }]) {
    const conflict = await call({ action: 'preview', args });
    assert.equal(conflict.code, 'CONFLICT');
    assert.ok(conflict.message.includes(a.name) && conflict.message.includes(b.name));
    const { preview } = await call({ action: 'preview', args, once: true });
    assert.equal(preview.projectId, b.id);
    assert.equal(preview.source, '仅本次');
    assert.deepEqual(preview.args, args);
  }
  assert.deepEqual(await parse(file), config(a.id));
  const args = { view: 'service', service_id: a.serviceId };
  assert.deepEqual((await call({ action: 'preview', args })).preview.args, args);
  assert.equal((await call({ action: 'preview', args: { ...args, project_id: b.id } })).ok, false);
  assert.equal((await call({ action: 'preview', args: { ...args, service_id: 'unknown' }, once: true })).ok, false);
  await writeFile(file, '{');
  assert.deepEqual((await call({ action: 'preview', tool: 'dsh', args })).preview, { operation: 'DSH', args });
});

test('invalid metadata is never overwritten, mismatched site and inaccessible project are recoverable', async t => {
  const { file, call, a, b, set } = await workspace(t);
  const { revision } = await call(set());
  for (const value of ['{', '[]', JSON.stringify({ ...config(a.id), token: 'x' }),
    JSON.stringify({ ...config(a.id), schema_version: 2 }), JSON.stringify(config('wrong'))]) {
    await writeFile(file, value);
    const state = await call(read);
    assert.ok(state.issue);
    assert.equal(state.revision, null);
    assert.equal((await call(set(b, revision))).ok, false);
    assert.equal((await call({ action: 'clear', revision: null })).ok, false);
    assert.equal((await call(services)).ok, false);
    assert.equal(await readFile(file, 'utf8'), value);
  }
  for (const value of [{ ...config(a.id), site_id: 'another' }, config('00000000-0000-4000-a000-000000000000')]) {
    await writeFile(file, JSON.stringify(value));
    const state = await call(read);
    assert.equal(state.configured, true);
    assert.equal(state.project, null);
    assert.equal((await call(services)).ok, false);
    assert.equal((await call(set(b, state.revision))).project.id, b.id);
  }
  const guest = { userId: 'guest' };
  const state = await call(read, guest);
  assert.deepEqual(state.projects, []);
  assert.equal(state.project, null);
  assert.equal((await call(services, guest)).ok, false);
  assert.equal((await call({ action: 'clear', revision: state.revision }, guest)).ok, false);
  assert.equal((await call(set(a, state.revision), guest)).ok, false);
  assert.equal((await call(read, { userId: undefined })).code, 'AUTH');
  assert.equal((await call(read, { siteId: 'other' })).code, 'SITE');
  assert.deepEqual(await parse(file), config(b.id));
});

test('read-only files remain usable and links never redirect project reads or writes', async t => {
  const { root, file, call, a, b, set } = await workspace(t);
  const dir = join(root, '.aip');
  await call(set());
  await chmod(dir, 0o555);
  const current = await call(read);
  assert.equal((await call(services)).preview.projectId, a.id);
  assert.equal((await call(set(b, current.revision))).code, 'EROFS');
  assert.equal((await call({ action: 'clear', revision: current.revision })).code, 'EROFS');
  assert.deepEqual(await parse(file), config(a.id));
  await chmod(dir, 0o755);
  await chmod(file, 0);
  assert.equal((await call(read)).revision, null);
  await chmod(file, 0o600);
  const outside = join(root, '..', 'outside');
  await mkdir(outside);
  const external = join(outside, 'project.json');
  await writeFile(external, JSON.stringify(config(b.id)));
  await rm(file);
  await symlink(external, file);
  assert.equal((await call(services)).ok, false);
  assert.equal((await call(set())).ok, false);
  await rm(dir, { recursive: true });
  await symlink(outside, dir);
  assert.equal((await call(services)).ok, false);
  assert.equal((await call(set())).ok, false);
  assert.deepEqual(await parse(external), config(b.id));
});

test('concurrent chats cannot overwrite the winner, layouts are isolated by chat, directory and project', async t => {
  const { ctx, root, call, a, b, set } = await workspace(t);
  const [first, second] = await Promise.all([call(set()), call(set(b), { sessionId: 'b' })]);
  assert.equal(first.project.id, a.id);
  assert.equal(second.code, 'STALE');
  const layout = { mode: 'bottom', threshold: 61, focus: { id: 33 }, projectId: b.id };
  const update = { action: 'layout', revision: first.revision, projectId: a.id };
  await Promise.all([call({ ...update, layout: {} }), call({ ...update, layout })]);
  const reloaded = await import('../plugins/aip-workbench/workspace.mjs?restart');
  assert.deepEqual((await reloaded.handleWorkspace(ctx, read)).layout, layout);
  assert.equal((await call(services)).preview.projectId, a.id);
  assert.equal((await call(read, { sessionId: 'other' })).layout, null);
  const nested = join(root, 'nested');
  await mkdir(nested);
  assert.equal((await call(set(a, (await call(read, { root: nested })).revision), { root: nested })).layout, null);
  const next = await call(set(b, first.revision));
  assert.equal(next.layout, null);
  assert.equal((await call({ ...update, layout })).code, 'STALE');
  assert.deepEqual((await call(set(a, next.revision))).layout, layout);
});

test('completed reviews match the visible sample, retry once, and remain tied to their source after rebind and clear', async t => {
  const { root, file, call, a, b, set } = await workspace(t);
  const { revision } = await call(set());
  const request = { action: 'save', revision, projectId: a.id, requestId: 'test-1', threshold: 80 };
  const base = join(root, 'aip-results');
  const { receipt } = await call(request);
  const run = join(base, receipt.runId);
  assert.deepEqual((await call(request)).receipt, receipt);
  assert.equal((await call({ ...request, threshold: 99 })).code, 'DUPLICATE');
  assert.deepEqual(await readdir(base), [receipt.runId]);
  assert.deepEqual(await parse(join(run, 'receipt.json')), receipt);
  assert.equal(receipt.siteId, 'demo-site');
  assert.equal(receipt.projectId, a.id);
  assert.equal(receipt.simulated, true);
  assert.equal((await parse(join(run, 'input.json'))).inputVersion, a.inputVersion);
  const details = await parse(join(run, 'details.json'));
  assert.deepEqual(details.map(({ outcome, ...item }) => item), a.defects);
  assert.ok(details.every(item => ['TP', 'FP'].includes(item.outcome) === (item.score >= 80)));
  const scores = await parse(join(run, 'metrics.json'));
  assert.deepEqual([scores.TP, scores.FP, scores.FN, scores.TN], [87, 5, 3, 33]);
  assert.ok((await readFile(join(run, 'report.md'), 'utf8')).includes(scores.recall));
  const another = await call({ ...request, requestId: 'test-2', threshold: 95 });
  assert.equal(another.history.length, 2);
  assert.notDeepEqual(await parse(join(base, another.receipt.runId, 'metrics.json')), scores);
  const changed = await call(set(b, revision));
  assert.notDeepEqual(changed.project.defects, a.defects);
  assert.deepEqual(changed.history, []);
  assert.equal((await call(request)).code, 'STALE');
  await writeFile(join(root, '.aip', 'keep'), 'x');
  const cleared = await call({ action: 'clear', revision: changed.revision });
  assert.equal(cleared.configured, false);
  await assert.rejects(readFile(file), { code: 'ENOENT' });
  assert.deepEqual(await readdir(join(root, '.aip')), ['keep']);
  assert.equal((await call(set(a, cleared.revision))).history.length, 2);
  assert.deepEqual(await parse(join(run, 'receipt.json')), receipt);
});

test('logout before publishing discards pending files, saved reviews survive and links cannot redirect results', async t => {
  const { root, file, call, a, b, set } = await workspace(t);
  const { revision } = await call(set());
  const request = { action: 'save', revision, projectId: a.id, requestId: 'existing', threshold: 80 };
  const base = join(root, 'aip-results');
  const outside = join(root, '..', 'outside');
  await mkdir(outside);
  await symlink(outside, base);
  assert.equal((await call(request)).code, 'LINK');
  assert.deepEqual(await readdir(outside), []);
  await rm(base);
  const { receipt } = await call(request);
  // Revoke only after the files have actually been staged on disk.
  const duringSave = { isCurrent: () => !readdirSync(base).some(name => name.startsWith('.pending-')) };
  const duringSet = { isCurrent: () => !readdirSync(join(root, '.aip')).some(name => name.endsWith('.tmp')) };
  assert.equal((await call({ ...request, requestId: 'interrupted' }, duringSave)).code, 'AUTH');
  assert.equal((await call(set(b, revision), duringSet)).code, 'AUTH');
  assert.deepEqual(await parse(file), config(a.id));
  assert.deepEqual(await readdir(base), [receipt.runId]);
  assert.deepEqual(await readdir(join(root, '.aip')), ['project.json']);
  assert.deepEqual((await call(read)).history, [receipt]);
});
