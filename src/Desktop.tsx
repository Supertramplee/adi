import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Check, ChevronDown, FolderOpen, History, RefreshCw, Save, ScanSearch, X } from 'lucide-react';
import { RunContext, runFor, type Project } from './data';
import type { WorkbenchState } from './workbenchState';
import './desktop.css';

interface Receipt {
  runId: string;
  projectId: string;
  siteId: string;
  inputVersion: string;
  threshold: number;
  savedAt: string;
  simulated: true;
}
interface Snapshot {
  root: string;
  sessionId: string;
  userId: string;
  siteId: string;
  revision: string | null;
  configured: boolean;
  projects: Project[];
  project: Project | null;
  issue: string | null;
  layout: unknown;
  history: Receipt[];
}
type Args = { view: 'services'; project_id?: string } | { view: 'service'; service_id: string };
interface Preview {
  siteId: string;
  projectId: string;
  operation: string;
  source: string;
  args: Args;
}
type Action =
  | { action: 'read' | 'clear' }
  | { action: 'set'; projectId: string }
  | { action: 'preview'; args: Args; once?: boolean }
  | { action: 'save'; projectId: string; requestId: string; threshold: number };
type Request = (Action | { action: 'layout'; projectId: string; layout: WorkbenchState }) & { revision?: string | null };
type Failure = { ok: false; code: string; message: string };
type Response = Failure | { ok: true } | ({ ok: true } & Snapshot)
  | { ok: true; preview: Preview } | { ok: true; receipt: Receipt; history: Receipt[] };

declare global {
  interface Window {
    __AIP_DESKTOP__?: boolean;
    aipRequest: (request: Request) => Promise<Response>;
  }
  interface WindowEventMap {
    'aip-refresh': Event;
  }
}

async function request(payload: Request): Promise<Response> {
  try {
    return await window.aipRequest(payload);
  } catch (error) {
    return { ok: false, code: 'CHANNEL', message: error instanceof Error ? error.message : '工作台连接失败，请重新加载' };
  }
}
const needsRefresh = (error: Failure) => ['STALE', 'AUTH', 'DENIED', 'CONFIG', 'SITE', 'MISSING'].includes(error.code);

export interface DesktopClient {
  snapshot: Snapshot;
  busy: boolean;
  notice: string;
  refresh: () => void;
  perform: (action: Action) => Promise<Response | undefined>;
}

export function Desktop({ children }: { children: (client: DesktopClient) => ReactNode }) {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [busy, setBusy] = useState(true);
  const [notice, setNotice] = useState('');
  const sequence = useRef(0);

  // A refresh invalidates any earlier requests, including an in-flight save from another tab.
  const perform = useCallback(async (action: Request, notice = ''): Promise<Response | undefined> => {
    const token = ++sequence.current;
    setBusy(true);
    setNotice(notice);
    const result = await request(action);
    if (token !== sequence.current) return;
    if (!result.ok && action.action !== 'read' && needsRefresh(result)) {
      await perform({ action: 'read' }, result.message);
      return;
    }
    setBusy(false);
    if (result.ok) {
      if ('projects' in result) setSnapshot(result);
      else if ('receipt' in result) setSnapshot(prev => prev && { ...prev, history: result.history });
    } else if (action.action === 'read') {
      setSnapshot(undefined);
      setNotice(result.message);
    }
    return result;
  }, []);
  const refresh = useCallback(() => { void perform({ action: 'read' }); }, [perform]);
  useEffect(() => {
    window.addEventListener('aip-refresh', refresh);
    refresh();
    return () => {
      sequence.current++;
      window.removeEventListener('aip-refresh', refresh);
    };
  }, [refresh]);

  const run = useMemo(() => runFor(snapshot?.project ?? undefined), [snapshot?.project]);
  if (!snapshot) {
    return <div className="aip-loading" role="status">
      {busy ? '正在读取本地项目…' : notice}
      {!busy && <button className="rv-action" onClick={refresh}>重新加载</button>}
    </div>;
  }
  const { userId, root, sessionId, siteId, revision, project } = snapshot;
  const identity = JSON.stringify([userId, root, sessionId, siteId, revision, project?.id, project?.inputVersion]);
  return <main className="aip-desktop">
    <RunContext.Provider key={identity} value={run}>
      {children({ snapshot, busy, notice, refresh, perform: action => perform({ ...action, revision }) })}
    </RunContext.Provider>
  </main>;
}

export function useLayoutSave(client: DesktopClient | undefined, state: WorkbenchState) {
  const [error, setError] = useState('');
  const initial = useRef(state);
  const sending = useRef(false);
  const pending = useRef<WorkbenchState>();
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      pending.current = undefined;
    };
  }, []);
  useEffect(() => {
    const projectId = client?.snapshot.project?.id;
    if (!client || !projectId || initial.current === state) return;
    // Only retain the latest drag/slider position while a layout is being written.
    pending.current = state;
    if (sending.current) return;
    const { refresh, snapshot: { revision } } = client;
    async function drain(projectId: string) {
      sending.current = true;
      while (pending.current) {
        const layout = pending.current;
        pending.current = undefined;
        const result = await request({ action: 'layout', revision, projectId, layout });
        if (!mounted.current) return;
        if (!result.ok && needsRefresh(result)) {
          refresh();
          break;
        }
        setError(result.ok ? '' : '布局未保存，' + result.message);
      }
      sending.current = false;
    }
    void drain(projectId);
  }, [state]);
  return error;
}

type Panel = 'project' | 'preview' | 'history' | 'clear' | null;

export function ProjectBar({ client, threshold, layoutError }: {
  client: DesktopClient;
  threshold: number;
  layoutError: string;
}) {
  const { snapshot, perform, busy, refresh, notice } = client;
  const { root, siteId, projects, project, revision, configured, issue, history } = snapshot;
  const canEdit = !!revision && !!projects.length;
  const [panel, open] = useState<Panel>(!project && canEdit ? 'project' : null);
  const [target, setTarget] = useState(project?.id ?? '');
  const [error, setError] = useState<Failure>();
  const [saved, setSaved] = useState<Receipt>();
  const retry = useRef<{ threshold: number; requestId: string }>();
  const [detail, setDetail] = useState(false);
  const [explicit, setExplicit] = useState('');
  const [preview, setPreview] = useState<Preview>();
  const service = projects.find(p => p.id === explicit)?.serviceId;
  const args: Args = detail
    ? { view: 'service', service_id: service ?? '' }
    : explicit ? { view: 'services', project_id: explicit } : { view: 'services' };

  function show(value: Panel) {
    open(value);
    setPreview(undefined);
    setError(undefined);
    setSaved(undefined);
  }
  async function act(action: Action) {
    setError(undefined);
    setPreview(undefined);
    setSaved(undefined);
    const result = await perform(action);
    if (!result) return;
    if (!result.ok) return setError(result);
    if ('preview' in result) setPreview(result.preview);
    else if ('receipt' in result) {
      retry.current = undefined;
      open(null);
      setSaved(result.receipt);
    }
  }
  function save() {
    if (!project) return;
    if (retry.current?.threshold !== threshold) {
      const requestId = window.crypto?.randomUUID?.() ?? Date.now() + '-' + Math.random().toString(36).slice(2);
      retry.current = { threshold, requestId };
    }
    void act({ action: 'save', projectId: project.id, ...retry.current });
  }
  const previewName = projects.find(p => p.id === preview?.projectId)?.name;
  const empty = !project && !configured && canEdit;
  const showTool = canEdit && (!!project || !configured);
  const warning = [notice, !empty && issue, layoutError].filter(Boolean).join(' · ');
  return <section className={'aip-bar' + (!project ? ' aip-unbound' : '')} aria-label="本地项目与默认 AIP 项目">
    <div className="aip-summary">
      <div className="aip-label">本地项目</div>
      <div className="aip-root" title={root}>
        <FolderOpen size={14} /><bdi>{root?.split('/').pop() || root || '目录不可用'}</bdi>
      </div>
      <button aria-label="重新加载目录配置" title="重新加载目录配置" disabled={busy} onClick={refresh}><RefreshCw size={14} /></button>
      <div className="aip-label">默认 AIP 项目</div>
      <button className="aip-current" disabled={busy || !canEdit} aria-expanded={panel === 'project'}
        onClick={() => show(panel === 'project' ? null : 'project')}>
        <span>{project?.name ?? (empty ? '未指定 AIP 项目' : '项目不可用')}</span>
        {canEdit && <ChevronDown size={14} />}
      </button>
      <span className="aip-demo" title={siteId}>演示</span>
    </div>
    {warning && <div className="aip-warning" role="status">{warning}</div>}
    <div className="aip-actions">
      {canEdit && <button disabled={busy} aria-pressed={panel === 'project'} onClick={() => show(panel === 'project' ? null : 'project')}>
        {project || configured ? '更改' : '指定项目'}
      </button>}
      {showTool && <button disabled={busy} aria-pressed={panel === 'preview'} onClick={() => show(panel === 'preview' ? null : 'preview')}>
        <ScanSearch size={14} />工具预览
      </button>}
      {project && <>
        <button disabled={busy} aria-pressed={panel === 'history'} onClick={() => show(panel === 'history' ? null : 'history')}>
          <History size={14} />复核记录 ({history.length})
        </button>
        <button className="aip-primary" disabled={busy} onClick={save} title={`保存全部 ${project.defects.length} 个样本，阈值 ${threshold}`}>
          <Save size={14} />保存本次复核 · {threshold}
        </button>
      </>}
    </div>
    {panel && <div className="aip-detail">
      <div className="aip-detail-head">
        <strong>{panel === 'preview' ? '工具请求预览' : panel === 'history' ? '本项目的复核记录' : panel === 'clear' ? '清除默认 AIP 项目' : '选择默认 AIP 项目'}</strong>
        <button aria-label="关闭" disabled={busy} onClick={() => show(null)}><X size={15} /></button>
      </div>
      {(panel === 'project' || panel === 'clear') && <>
        <div className="aip-location">{siteId} · {root}</div>
        {panel === 'project' && <select aria-label="选择默认 AIP 项目" disabled={busy} value={target} onChange={e => setTarget(e.target.value)}>
          <option value="">请选择 AIP 项目</option>
          {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>}
        <p>{panel === 'clear'
          ? '仅移除 .aip/project.json，同目录下所有聊天将不再自动带入项目。聊天和复核文件会保留。'
          : '保存后，该目录下所有聊天的后续 AIP 操作将默认使用所选项目。'}</p>
        <div className="aip-buttons">
          {panel === 'project' ? <>
            <button className="aip-primary" disabled={busy || !target || target === project?.id}
              onClick={() => act({ action: 'set', projectId: target })}>保存默认项目</button>
            {configured && <button className="aip-remove" disabled={busy} onClick={() => show('clear')}>清除关联</button>}
          </> : <>
            <button className="aip-remove" disabled={busy} onClick={() => act({ action: 'clear' })}>确认清除</button>
            <button disabled={busy} onClick={() => show('project')}>取消</button>
          </>}
        </div>
      </>}
      {panel === 'preview' && <>
        <p>仅模拟参数解析，不发送业务请求。</p>
        <div className="aip-buttons">
          <select aria-label="工具操作" disabled={busy} value={detail ? 'service' : 'services'} onChange={e => {
            show('preview');
            setDetail(e.target.value === 'service');
            setExplicit(e.target.value === 'service' ? project?.id ?? '' : '');
          }}>
            <option value="services">查询服务列表</option>
            <option value="service">查询服务详情</option>
          </select>
          <select aria-label={detail ? '选择服务' : '本次目标项目'} disabled={busy} value={explicit}
            onChange={e => { show('preview'); setExplicit(e.target.value); }}>
            <option value="">{detail ? '请选择服务' : '使用目录默认项目'}</option>
            {projects.map(p => <option key={p.id} value={p.id}>{detail ? p.serviceId + ' · ' : ''}{p.name}</option>)}
          </select>
          <button className="aip-primary" disabled={busy || (detail && !service)}
            onClick={() => act({ action: 'preview', args })}>预览参数</button>
        </div>
        <div className="aip-request">调用参数 <code>{JSON.stringify(args)}</code></div>
        {preview && <div className="aip-response" role="status">
          <strong>{preview.operation} · {previewName}</strong>
          <span>连接 {preview.siteId} · 来源 {preview.source}</span>
          <span>项目 {preview.projectId}</span>
          <code>{JSON.stringify(preview.args, null, 2)}</code>
        </div>}
      </>}
      {panel === 'history' && <>
        <p>{history.length ? '模拟复核保存在当前目录的 aip-results 下。' : '还没有保存过复核。'}</p>
        {history.map(row => <div className="aip-history" key={row.runId}>
          <strong>{row.inputVersion} · 阈值 {row.threshold}</strong>
          <span>{new Date(row.savedAt).toLocaleString()} · {row.siteId}</span>
          <code>{row.runId}</code>
        </div>)}
      </>}
    </div>}
    {error && <div className="aip-warning" role="alert">
      {error.message}
      {error.code === 'CONFLICT' && <div className="aip-buttons">
        <button disabled={busy} onClick={() => act({ action: 'preview', args, once: true })}>仅本次使用</button>
        <button disabled={busy} onClick={() => { setTarget(explicit); show('project'); }}>更改默认项目</button>
      </div>}
    </div>}
    {saved && <div className="aip-saved" role="status">
      <Check size={15} />
      <span>已保存模拟复核 · 阈值 {saved.threshold}<br /><code>aip-results/{saved.runId}/</code></span>
      <button aria-label="关闭保存提示" onClick={() => setSaved(undefined)}><X size={14} /></button>
    </div>}
    {!project && <p className="aip-help">普通聊天可继续使用。{empty && '需要查看业务数据时，请先为当前目录指定 AIP 项目。'}</p>}
  </section>;
}
