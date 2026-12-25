import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, mkdtemp, open, readdir, realpath, rename, rm, unlink, writeFile } from 'node:fs/promises';
import { basename, isAbsolute, join } from 'node:path';
import { metrics, review, sampleRun } from './samples.mjs';

const catalog = [
  {
    id: '6e01240b-7969-4583-a214-d896e0736b8a', name: '晶圆表面缺陷检测',
    inputVersion: 'OM-001-v1', serviceId: 'om-001', defects: sampleRun(13579),
  },
  {
    id: 'c086e34b-15ae-4a7a-b11f-d250fe28d288', name: '晶圆边缘缺陷复核',
    inputVersion: 'EDGE-002-v1', serviceId: 'edge-002', defects: sampleRun(24680),
  },
];
const metadata = '.aip/project.json';
const limit = 64 * 1024;
const hash = (...parts) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');
const json = value => JSON.stringify(value, null, 2) + '\n';
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const validThreshold = n => Number.isFinite(n) && n >= 0 && n <= 100;

class WorkspaceError extends Error {}
function fail(code, message) {
  throw Object.assign(new WorkspaceError(message), { code });
}

function failure(error) {
  if (error instanceof WorkspaceError) return { ok: false, code: error.code, message: error.message };
  const message = {
    EACCES: '没有文件读写权限', EPERM: '没有文件操作权限', EROFS: '目录只读，无法保存',
    ENOSPC: '磁盘空间不足，无法保存', ENOENT: '本地目录或文件已不存在，请重新加载',
    ELOOP: '不能通过链接读取或写入文件',
  }[error.code] ?? '文件操作失败，请检查本地目录并重新加载';
  return { ok: false, code: error.code ?? 'IO', message };
}

function checkAccount(ctx) {
  if (!['engineer', 'guest'].includes(ctx.userId) || (ctx.isCurrent && !ctx.isCurrent()))
    fail('AUTH', '登录已失效，请重新登录');
  if (ctx.siteId !== 'demo-site') fail('SITE', '当前站点未登记，请切换到演示站点');
}

async function inspect(path, directory = false) {
  let info;
  try {
    info = await lstat(path);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
  if (info.isSymbolicLink()) fail('LINK', basename(path) + ' 是链接，请使用本地项目中的实际文件或目录');
  if (directory ? !info.isDirectory() : !info.isFile())
    fail('TYPE', basename(path) + (directory ? ' 不是目录' : ' 不是普通文件'));
  return info;
}

function writable(info) {
  if (info && !(info.mode & 0o222)) fail('EROFS', '文件或目录只读，原值已保留');
}

async function ensureDirectory(path) {
  try {
    await mkdir(path, { mode: 0o700 });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
  writable(await inspect(path, true));
  return path;
}

async function readText(path) {
  const info = await inspect(path);
  if (!info) return null;
  if (!(info.mode & 0o444)) fail('EACCES', basename(path) + ' 不可读，请检查权限');
  if (info.size > limit) fail('SIZE', basename(path) + ' 超出大小限制');
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    return { text: await file.readFile('utf8'), info };
  } finally {
    await file.close();
  }
}

function parseConfig(text) {
  let config;
  try {
    config = JSON.parse(text);
  } catch {
    fail('FORMAT', metadata + ' 不是有效的 JSON，请先手工修复');
  }
  if (!isObject(config) || Object.keys(config).sort().join(',') !== 'project_id,schema_version,site_id')
    fail('FORMAT', metadata + ' 仅允许 schema_version、site_id 和 project_id 三个字段');
  if (config.schema_version !== 1) fail('VERSION', metadata + ' 格式版本不受支持');
  if (typeof config.site_id !== 'string' || !config.site_id ||
      typeof config.project_id !== 'string' ||
      !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(config.project_id))
    fail('FORMAT', metadata + ' 中站点标识或项目 UUID 无效');
  return config;
}

// Only the native host supplies the root and identity. Neither layout nor request can override them.
async function resolveProject(ctx) {
  const { root, userId, siteId, sessionId } = ctx;
  const projects = userId === 'engineer' ? catalog : [];
  const state = { root, userId, siteId, sessionId, projects, project: null, revision: null, issue: null };
  try {
    if (!sessionId || typeof root !== 'string' || !isAbsolute(root))
      fail('ROOT', '无法确定当前聊天的本地项目目录');
    const dir = await inspect(root, true);
    if (!dir) fail('ROOT', '本地项目目录已不存在');
    if (await realpath(root) !== root) fail('ROOT', '本地项目目录已改变，请重新打开');
    const file = (await inspect(join(root, '.aip'), true)) && await readText(join(root, metadata));
    const config = file && parseConfig(file.text);
    state.revision = hash(userId, siteId, root, dir.dev, dir.ino, file?.info.ino, file?.info.ctimeMs, file?.text);
    if (!projects.length) state.issue = '当前账号没有可用的 AIP 项目';
    else if (!config) state.issue = '未指定 AIP 项目';
    else if (config.site_id !== siteId) state.issue = '默认 AIP 项目的站点不匹配，请切换站点或重新指定';
    else {
      state.project = projects.find(p => p.id === config.project_id.toLowerCase()) ?? null;
      if (!state.project) state.issue = '默认 AIP 项目已失效或无访问权限，请重新指定';
    }
    return { ...state, configured: !!config, dir, file: file?.info };
  } catch (error) {
    return { ...state, issue: failure(error).message };
  }
}

function checkRevision(state, revision) {
  if (!state.revision) fail('CONFIG', state.issue);
  if (revision !== state.revision) fail('STALE', '目录配置已改变，请重新加载后再操作');
}

async function beforeCommit(ctx, revision) {
  checkRevision(await resolveProject(ctx), revision);
  checkAccount(ctx);
}

async function atomicFile(path, text, verify) {
  const temp = path + '.' + randomUUID() + '.tmp';
  try {
    await writeFile(temp, text, { flag: 'wx', mode: 0o600 });
    await verify();
    await rename(temp, path);
  } finally {
    await rm(temp, { force: true });
  }
}

async function updateConfig(ctx, state, request) {
  if (!state.projects.length) fail('DENIED', '当前账号无权更改目录默认项目');
  checkRevision(state, request.revision);
  const path = join(ctx.root, metadata);
  if (request.action === 'clear' && !state.configured) return;
  writable(state.dir);
  writable(state.file);
  if (request.action === 'clear') {
    writable(await inspect(join(ctx.root, '.aip'), true));
    await beforeCommit(ctx, state.revision);
    await unlink(path);
    return;
  }
  const project = state.projects.find(p => p.id === request.projectId);
  if (!project) fail('DENIED', '请选择当前站点和账号可用的 AIP 项目');
  await ensureDirectory(join(ctx.root, '.aip'));
  const config = { schema_version: 1, site_id: ctx.siteId, project_id: project.id };
  await atomicFile(path, json(config), () => beforeCommit(ctx, state.revision));
}

function preview(state, { args, once, revision }) {
  if (revision !== undefined) checkRevision(state, revision);
  if (!state.revision || (state.configured && !state.project) || !state.projects.length)
    fail('CONFIG', state.issue);
  const detail = args?.view === 'service';
  const fields = detail ? ['view', 'service_id'] : ['view', 'project_id'];
  if ((!detail && args?.view !== 'services') || Object.keys(args).some(key => !fields.includes(key)))
    fail('ARGUMENT', '不支持该工具或参数');
  const explicit = detail || Object.hasOwn(args, 'project_id');
  const target = explicit
    ? state.projects.find(p => detail ? p.serviceId === args.service_id : p.id === args.project_id)
    : state.project;
  if (!target) {
    if (explicit) fail('DENIED', '项目或服务不存在，或当前账号没有访问权限');
    fail('UNBOUND', '请选择 AIP 项目');
  }
  const conflict = state.project && target.id !== state.project.id;
  if (conflict && once !== true)
    fail('CONFLICT', '目录默认项目为「' + state.project.name + '」，本次目标为「' + target.name + '」，请选择仅本次使用或更改默认项目');
  return {
    siteId: state.siteId, projectId: target.id,
    operation: detail ? '查询服务详情' : '查询服务列表',
    source: conflict ? '仅本次' : detail ? '对象归属' : explicit ? '显式指定' : metadata,
    args: detail ? args : { ...args, project_id: target.id },
  };
}

function layoutFile(ctx, project) {
  const { home, userId, siteId, root, sessionId } = ctx;
  if (typeof home !== 'string' || !isAbsolute(home)) fail('HOME', '本机布局存储目录不可用');
  const key = hash(userId, siteId, root, sessionId, project.id, project.inputVersion);
  return join(home, 'aip-layouts', key + '.json');
}

async function readLayout(ctx, project) {
  if (!await inspect(join(ctx.home, 'aip-layouts'), true)) return null;
  const file = await readText(layoutFile(ctx, project));
  if (!file) return null;
  const layout = JSON.parse(file.text);
  return isObject(layout) ? layout : null;
}

async function writeLayout(ctx, state, layout) {
  const path = layoutFile(ctx, state.project);
  if (!isObject(layout)) fail('ARGUMENT', '布局数据无效');
  const text = JSON.stringify(layout);
  if (Buffer.byteLength(text) > limit) fail('SIZE', '布局内容过大');
  await mkdir(ctx.home, { recursive: true, mode: 0o700 });
  await ensureDirectory(join(ctx.home, 'aip-layouts'));
  await inspect(path);
  await atomicFile(path, text, () => beforeCommit(ctx, state.revision));
}

async function readReceipt(dir, runId) {
  if (!await inspect(dir, true)) return null;
  const file = await readText(join(dir, 'receipt.json'));
  if (!file) return null;
  const receipt = JSON.parse(file.text);
  if (!isObject(receipt) || receipt.simulated !== true || receipt.runId !== runId ||
      !validThreshold(receipt.threshold) || typeof receipt.inputVersion !== 'string' ||
      typeof receipt.savedAt !== 'string' || !Number.isFinite(Date.parse(receipt.savedAt))) return null;
  const { siteId, projectId, inputVersion, threshold, savedAt } = receipt;
  return { siteId, projectId, inputVersion, runId, threshold, savedAt, simulated: true };
}

async function history(state) {
  const dir = join(state.root, 'aip-results');
  if (!await inspect(dir, true)) return [];
  const list = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (!entry.isDirectory() || !/^run-[0-9a-f]{32}$/.test(entry.name)) continue;
    // A manually damaged receipt must not hide the other completed reviews.
    const item = await readReceipt(join(dir, entry.name), entry.name).catch(() => null);
    if (item?.siteId === state.siteId && item.projectId === state.project.id) list.push(item);
  }
  return list.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}

async function snapshot(ctx, state) {
  const { root, userId, siteId, sessionId, projects, project, revision, issue } = state;
  const result = {
    root, userId, siteId, sessionId, projects, project, revision, issue,
    configured: !!state.configured, history: [], layout: null,
  };
  if (project) {
    try {
      result.layout = await readLayout(ctx, project);
    } catch {
      result.issue = '无法读取已保存的布局，已使用默认布局';
    }
    try {
      result.history = await history(state);
    } catch (error) {
      result.issue = '复核历史不可用，' + failure(error).message;
    }
  }
  return result;
}

function reviewFiles(project, receipt) {
  const { threshold, siteId, runId, inputVersion } = receipt;
  const { defects, serviceId, id: projectId } = project;
  const details = defects.map(item => ({ ...item, outcome: review(item, threshold) }));
  const scores = metrics(defects, threshold);
  return {
    'input.json': json({ siteId, projectId, serviceId, inputVersion, threshold, sampleCount: defects.length }),
    'details.json': json(details),
    'metrics.json': json(scores),
    'report.md': [
      '# ' + project.name + ' · 模拟复核', '',
      '- 站点 ' + siteId + '，项目 ' + projectId,
      '- 运行 ' + runId + '，输入 ' + inputVersion,
      '- 样本数 ' + details.length + '，分数 ≥ ' + threshold + ' 判为异常',
      '- 准确率 ' + scores.accuracy + '，精确率 ' + scores.precision + '，召回率 ' + scores.recall + '，F1 ' + scores.f1,
      '- TP ' + scores.TP + '，FP ' + scores.FP + '，FN ' + scores.FN + '，TN ' + scores.TN, '',
    ].join('\n'),
    'receipt.json': json(receipt),
  };
}

async function saveReview(ctx, state, { requestId, threshold }) {
  if (typeof requestId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(requestId) || !validThreshold(threshold))
    fail('ARGUMENT', '复核请求标识或阈值无效');
  const { project, siteId, userId, root, revision } = state;
  const runId = 'run-' + hash(siteId, userId, requestId).slice(0, 32);
  const base = join(root, 'aip-results');
  const target = join(base, runId);
  if (await inspect(base, true) && await inspect(target, true)) {
    const saved = await readReceipt(target, runId).catch(() => null);
    if (saved?.siteId === siteId && saved.projectId === project.id &&
        saved.inputVersion === project.inputVersion && saved.threshold === threshold) return saved;
    fail('DUPLICATE', '该请求已有不同或不完整的复核记录，已保留原目录');
  }
  const receipt = {
    siteId, projectId: project.id, inputVersion: project.inputVersion, runId,
    threshold, savedAt: new Date().toISOString(), simulated: true,
  };
  writable(state.dir);
  await ensureDirectory(base);
  const staging = await mkdtemp(join(base, '.pending-'));
  try {
    for (const [name, contents] of Object.entries(reviewFiles(project, receipt)))
      await writeFile(join(staging, name), contents, { flag: 'wx', mode: 0o600 });
    // Only publish a complete directory after checking that the same target is still authorized.
    await inspect(base, true);
    await beforeCommit(ctx, revision);
    await rename(staging, target);
  } catch (error) {
    await rm(staging, { recursive: true, force: true });
    throw error;
  }
  return receipt;
}

async function dispatch(ctx, request) {
  checkAccount(ctx);
  if (!isObject(request)) fail('ARGUMENT', '请求格式无效');
  const { action, tool, args } = request;
  if (action === 'preview' && tool === 'dsh')
    return { preview: { operation: 'DSH', args } };
  if (action === 'preview' && tool !== undefined && tool !== 'aip')
    fail('ARGUMENT', '该工具未登记');
  const state = await resolveProject(ctx);
  switch (action) {
    case 'read':
      return snapshot(ctx, state);
    case 'set':
    case 'clear':
      await updateConfig(ctx, state, request);
      return snapshot(ctx, await resolveProject(ctx));
    case 'preview':
      return { preview: preview(state, request) };
    case 'save':
    case 'layout': {
      checkRevision(state, request.revision);
      if (!state.project || state.project.id !== request.projectId)
        fail('STALE', state.issue ?? '当前 AIP 项目已改变，请重新加载');
      if (action === 'layout') {
        await writeLayout(ctx, state, request.layout);
        return {};
      }
      const receipt = await saveReview(ctx, state, request);
      return { receipt, history: await history(state) };
    }
    default:
      fail('ARGUMENT', '未知的工作台操作');
  }
}

// Serialize changes from different chats of one native workspace, without blocking other roots.
const pending = new Map();
export async function handleWorkspace(context, request) {
  const key = context?.root;
  const previous = pending.get(key) ?? Promise.resolve();
  const task = previous.then(async () => {
    try {
      const result = await dispatch(context, request);
      checkAccount(context);
      return { ok: true, ...result };
    } catch (error) {
      return failure(error);
    }
  });
  pending.set(key, task);
  try {
    return await task;
  } finally {
    if (pending.get(key) === task) pending.delete(key);
  }
}
