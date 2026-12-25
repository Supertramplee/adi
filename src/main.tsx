import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createPortal } from 'react-dom';
import { ChartColumn, Columns2, Database, FileCode2, RotateCcw, Rows2, ScanSearch, Square, X } from 'lucide-react';
import { createWorkbenchLayout, type SplitMode, type WorkbenchLayout } from './layout';
import { Desktop, ProjectBar, useLayoutSave, type DesktopClient } from './Desktop';
import { restoreLayout, type Focus, type Pane, type View, type Which } from './workbenchState';
import Results from './views/Results';
import Metrics from './views/Metrics';
import DatasetPreview from './views/DatasetPreview';
import CodePreview from './views/CodePreview';
import './style.css';

const tabs = [
  { key: 'result', name: '推理结果', icon: ScanSearch },
  { key: 'metric', name: '评估指标', icon: ChartColumn },
  { key: 'dataset', name: '数据集预览', icon: Database },
  { key: 'code', name: '代码预览', icon: FileCode2 },
] as const;
type Go = (view: View, focus?: Focus) => void;
const layouts = [
  { mode: 'none', title: '单窗口', icon: Square },
  { mode: 'right', title: '左右分屏', icon: Columns2 },
  { mode: 'bottom', title: '上下分屏', icon: Rows2 },
] as const;

function WorkPane({
  state,
  update,
  go,
  switchTab,
  mode,
  setMode,
  reset,
  close,
  threshold,
  change,
  isActive,
  isPrimary,
}: {
  state: Pane;
  update: (patch: Partial<Pane>) => void;
  go: Go;
  switchTab: Go;
  mode: SplitMode;
  setMode: (mode: SplitMode) => void;
  reset: () => void;
  close: () => void;
  threshold: number;
  change: (n: number) => void;
  isActive: boolean;
  isPrimary: boolean;
}) {
  const [dropping, setDropping] = useState(false);
  const split = mode !== 'none';
  return (
    <div
      className={'editor-pane' + (isActive ? ' active-pane' : '') + (dropping ? ' dropping' : '')}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('application/x-workbench-tab')) {
          e.preventDefault();
          setDropping(true);
        }
      }}
      onDragLeave={(e) => {
        if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget))
          setDropping(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDropping(false);
        const tab = tabs.find((t) => t.key === e.dataTransfer.getData('application/x-workbench-tab'));
        if (tab) switchTab(tab.key);
      }}
    >
      <div className="editor-tabs">
        <div className="wb-tab-list" role="tablist" aria-label="工作台页面">
          {tabs.map(({ icon: Icon, key, name }) => (
            <button
              key={key}
              role="tab"
              title={name}
              aria-label={name}
              aria-selected={state.view === key}
              onClick={() => switchTab(key)}
              draggable={true}
              onDragStart={(e) => e.dataTransfer.setData('application/x-workbench-tab', key)}
            >
              <Icon size={15} />
              <span>{name}</span>
            </button>
          ))}
        </div>
        <div className="pane-tools">
          {isPrimary && (
            <div className="layout-buttons" role="group" aria-label="窗口布局">
              {layouts.map(({ mode: m, title, icon: Icon }) => (
                <button
                  className="tool"
                  key={m}
                  aria-label={title}
                  title={title}
                  aria-pressed={m === mode}
                  onClick={() => setMode(m)}
                >
                  <Icon size={15} />
                </button>
              ))}
              {split && (
                <button className="tool" title="均分窗口" aria-label="均分窗口" onClick={reset}>
                  <RotateCcw size={14} />
                </button>
              )}
            </div>
          )}
          {split && (
            <button className="tool close-pane" title="关闭当前分屏" aria-label="关闭当前分屏" onClick={close}>
              <X size={15} />
            </button>
          )}
        </div>
      </div>
      {state.seen.map((view) => (
        <div role="tabpanel" key={view} className="editor-body" hidden={state.view !== view} data-view={view}>
          {view === 'result' ? (
            <Results state={state} update={update} threshold={threshold} openMetrics={() => go('metric')} />
          ) : view === 'metric' ? (
            <Metrics threshold={threshold} change={change} locate={(focus) => go('result', focus)} />
          ) : view === 'dataset' ? (
            <DatasetPreview state={state.dataset} update={(dataset) => update({ dataset })} onResult={(id) => go('result', { id })} />
          ) : (
            <CodePreview state={state.code} update={(code) => update({ code })} />
          )}
        </div>
      ))}
    </div>
  );
}

function createPanel() {
  const node = document.createElement('div');
  node.className = 'wb-node';
  return node;
}

function App({ desktop }: { desktop?: DesktopClient }) {
  const host = useRef<HTMLDivElement>(null);
  const layout = useRef<WorkbenchLayout>();
  const nodes = useMemo(() => [createPanel(), createPanel()], []);
  const [initial] = useState(() => restoreLayout(desktop?.snapshot.layout));
  const [mode, changeMode] = useState(initial.mode);
  const [ratio, setRatio] = useState(initial.ratio);
  const [active, activate] = useState(initial.active);
  const [views, setViews] = useState(initial.views);
  const [threshold, setThreshold] = useState(initial.threshold);
  const [order, setOrder] = useState(initial.order);
  const state = useMemo(() => ({ mode, ratio, active, views, threshold, order }), [mode, ratio, active, views, threshold, order]);
  const layoutError = useLayoutSave(desktop, state);
  const ready = !desktop || !!desktop.snapshot.project;
  const split = mode !== 'none';
  useLayoutEffect(() => {
    if (!host.current) return;
    const grid = createWorkbenchLayout(host.current, nodes[order[0]], nodes[order[1]], desktop ? setRatio : undefined);
    layout.current = grid;
    return () => grid.dispose();
  }, [nodes, order]);
  useLayoutEffect(() => {
    layout.current?.setSplit(mode, ratio);
  }, [mode, order]);

  function update(which: Which, patch: Partial<Pane>) {
    setViews((current) => {
      const next: [Pane, Pane] = [...current];
      next[which] = { ...current[which], ...patch };
      return next;
    });
  }
  function show(which: Which, view: View, focus?: Focus) {
    activate(which);
    const previous = views[which];
    update(which, {
      view,
      focus: focus ?? previous.focus,
      seen: previous.seen.includes(view) ? previous.seen : [...previous.seen, view],
    });
  }
  function setMode(next: SplitMode) {
    if (mode === next) return;
    setRatio(0.5);
    if (next === 'none') activate(order[0]);
    if (!split && next !== 'none' && views[order[0]].view === views[order[1]].view)
      show(order[1], views[order[0]].view === 'result' ? 'metric' : 'result');
    changeMode(next);
  }
  function close(which: Which) {
    if (which === order[0]) setOrder([order[1], order[0]]);
    activate(which === 0 ? 1 : 0);
    changeMode('none');
  }
  function navigate(which: Which, view: View, focus?: Focus) {
    const other = which === 0 ? 1 : 0;
    const target = split && views[other].view === view && views[which].view !== view ? other : which;
    show(target, view, focus);
  }
  useEffect(() => {
    if (!ready) return;
    const key = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || document.querySelector('dialog[open]')) return;
      if (e.code === 'Backslash') {
        e.preventDefault();
        setMode(split ? 'none' : 'right');
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  const bar = desktop && <ProjectBar client={desktop} threshold={threshold} layoutError={layoutError} />;
  if (!ready) return bar;
  return (
    <>
      {bar}
      <div className="layout-host" ref={host} />
      {([0, 1] as const).map((i) =>
        createPortal(
          <div
            className="editor-content"
            onPointerDownCapture={() => activate(i)}
            onFocusCapture={() => activate(i)}
          >
            <WorkPane
              state={views[i]}
              update={(patch) => update(i, patch)}
              isActive={active === i}
              go={(view, focus) => navigate(i, view, focus)}
              switchTab={(view) => show(i, view)}
              mode={mode}
              setMode={setMode}
              reset={() => layout.current?.reset()}
              close={() => close(i)}
              threshold={threshold}
              change={setThreshold}
              isPrimary={i === order[0]}
            />
          </div>,
          nodes[i],
          String(i),
        ),
      )}
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  window.__AIP_DESKTOP__ === true ? <Desktop>{(client) => <App desktop={client} />}</Desktop> : <App />,
);
