import { useEffect, useId, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChartColumn,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Crosshair,
  Expand,
  Filter,
  Minus,
  Plus,
  RotateCcw,
  Scan,
  X,
} from 'lucide-react';
import {
  colors,
  comparison,
  useRun,
  kinds,
  metrics,
  review,
  sampleId,
  type Defect,
  type Outcome,
} from '../data';
import type { Pane } from '../workbenchState';
import { DefectImage } from './DefectImage';
import './results.css';

type SortKey = Pane['sort']['key'];
const numeric = (num: number) => num.toFixed(2);
const polar = (a: number, r: number) => [
  Math.cos((a * Math.PI) / 180) * r,
  Math.sin((a * Math.PI) / 180) * r,
];

function Wafer({
  rows,
  selected,
  select,
}: {
  rows: Defect[];
  selected: Defect | undefined;
  select: (d: Defect) => void;
}) {
  const key = useId().replace(/:/g, '');
  const [zoom, setZoom] = useState(1);
  const [center, setCenter] = useState([0, 0]);
  const [hover, setHover] = useState<Defect>();
  const origin = useRef<number[]>();
  useLayoutEffect(() => {
    if (selected && zoom > 1) setCenter([selected.x, -selected.y]);
  }, [selected, zoom]);
  function zoomTo(value: number) {
    setZoom(value);
    setCenter(value === 1 || !selected ? [0, 0] : [selected.x, -selected.y]);
    setHover(undefined);
  }
  function move(e: PointerEvent<SVGSVGElement>) {
    if (!origin.current) return;
    const [x, y, cx, cy] = origin.current;
    const scale = 336 / Math.min(e.currentTarget.clientWidth, e.currentTarget.clientHeight) / zoom;
    const clamp = (value: number) => Math.min(150, Math.max(-150, value));
    setCenter([clamp(cx - (e.clientX - x) * scale), clamp(cy - (e.clientY - y) * scale)]);
  }
  const [cx, cy] = zoom === 1 ? [0, 0] : center;
  return (
    <div className="wafer-stage">
      <svg
        className="wafer-plot"
        role="img"
        aria-label="晶圆缺陷空间分布，单位毫米"
        viewBox="-168 -168 336 336"
        style={{ cursor: zoom === 1 ? undefined : 'grab' }}
        onPointerDown={(e) => {
          if (zoom === 1 || (e.target as Element).closest('[data-point]')) return;
          origin.current = [e.clientX, e.clientY, ...center];
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={move}
        onLostPointerCapture={() => {
          origin.current = undefined;
        }}
        onPointerLeave={() => setHover(undefined)}
      >
        <defs>
          <pattern id={key + 'dies'} width="15" height="15" patternUnits="userSpaceOnUse">
            <rect x=".6" y=".6" width="13.8" height="13.8" rx=".85" fill="#dfe8f7" />
            <path d="M1 13.8V1H14" fill="none" stroke="#cfdbed" strokeWidth=".52" />
          </pattern>
          <clipPath id={key + 'edge'}>
            <circle r="149" />
          </clipPath>
        </defs>
        <g transform={`scale(${zoom}) translate(${-cx} ${-cy})`}>
          {Array.from({ length: 72 }, (_, i) => (
            <line
              key={i}
              x1={polar(i * 5, 154)[0]}
              y1={polar(i * 5, 154)[1]}
              x2={polar(i * 5, i % 3 ? 156.7 : 160)[0]}
              y2={polar(i * 5, i % 3 ? 156.7 : 160)[1]}
              stroke={i % 3 ? '#becde1' : '#8b9eb8'}
              strokeWidth=".72"
            />
          ))}
          <circle r="151" stroke="#92aac9" strokeWidth="1" fill="white" />
          <circle r="149" fill={`url(#${key}dies)`} />
          <g clipPath={`url(#${key}edge)`}>
            <path d="M-150 0H150 M0 -150V150" stroke="#92a9c7" strokeWidth=".7" strokeDasharray="3 3" />
            <circle r="99" stroke="#acbed6" fill="none" strokeDasharray="2 4" strokeWidth=".6" />
          </g>
          <path d="M-6 151 Q0 138 6 151 L6 154H-6Z" fill="#fff" />
          <path d="M-6 151 Q0 138 6 151" fill="none" stroke="#92aac9" />
          {rows.map((d) => (
            <g
              key={d.id}
              data-point={d.id}
              cursor="pointer"
              transform={`translate(${d.x} ${-d.y})`}
              onClick={() => select(d)}
              onPointerEnter={() => setHover(d)}
              onPointerLeave={() => setHover(undefined)}
            >
              <circle r={6} fill="transparent" />
              <circle
                r={3.6 / Math.sqrt(zoom)}
                fill={colors[d.kind]}
                stroke="#fff"
                strokeWidth={0.85 / zoom}
              />
            </g>
          ))}
          {selected && (
            <g transform={`translate(${selected.x} ${-selected.y}) scale(${1 / zoom})`} pointerEvents="none">
              <circle r="8" fill="none" stroke="#fff" strokeWidth="3.7" />
              <circle r="8" fill="none" stroke="#182f58" strokeWidth="1.7" />
              <path d="M-13 0H-8M8 0H13M0 8V13M0 -13V-8" stroke="#182f58" strokeWidth="1.5" />
            </g>
          )}
        </g>
      </svg>
      <div className="wafer-tools">
        <button title="放大晶圆" disabled={zoom >= 4} onClick={() => zoomTo(zoom * 2)}>
          <Plus size={14} />
        </button>
        <button title="缩小晶圆" disabled={zoom <= 1} onClick={() => zoomTo(zoom / 2)}>
          <Minus size={14} />
        </button>
        <button title="恢复晶圆视图" onClick={() => zoomTo(1)}>
          <Scan size={14} />
        </button>
        <button title="定位选中缺陷" disabled={!selected} onClick={() => zoomTo(Math.max(zoom, 2))}>
          <Crosshair size={14} />
        </button>
      </div>
      {hover && (
        <div className="wafer-hint">
          {sampleId(hover.id)} · {hover.kind} · {numeric(hover.score)}
        </div>
      )}
    </div>
  );
}

function Sample({ row, prev, next }: { row: Defect; prev: () => void; next: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <div className="rv-panel sample-panel">
      <div className="rv-bar">
        <strong>缺陷图像</strong>
        <span className="mono">{sampleId(row.id)}</span>
        <span className="rv-space" />
        <button title="上一张" onClick={prev}>
          <ChevronLeft size={16} />
        </button>
        <button title="下一张" onClick={next}>
          <ChevronRight size={16} />
        </button>
        <button title="放大缺陷图像" onClick={() => dialog.current?.showModal()}>
          <Expand size={15} />
        </button>
      </div>
      <button className="sample-stage" aria-label="查看大图" onClick={() => dialog.current?.showModal()}>
        <DefectImage id={row.id} className="sample-img" />
        <span className="sample-label">
          <i style={{ background: colors[row.kind] }} />
          {row.kind}
        </span>
        <span className="sample-mock">模拟切片</span>
      </button>
      <div className="sample-foot">
        <div>
          <span>异常分数</span>
          <strong>{numeric(row.score)}</strong>
        </div>
        <div>
          <span>面积 · μm²</span>
          <strong>{row.area.toFixed(1)}</strong>
        </div>
        <div>
          <span>人工标注</span>
          <strong>{row.labeled ? '缺陷' : '正常'}</strong>
        </div>
      </div>
      <dialog
        ref={dialog}
        className="sample-modal"
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current.close();
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') prev();
          if (e.key === 'ArrowRight') next();
        }}
      >
        <div className="rv-bar">
          <strong>
            {sampleId(row.id)} · {row.kind}
          </strong>
          <span>模拟切片</span>
          <span className="rv-space" />
          <button title="上一张" onClick={prev}>
            <ChevronLeft size={17} />
          </button>
          <button title="下一张" onClick={next}>
            <ChevronRight size={17} />
          </button>
          <button title="关闭大图" onClick={() => dialog.current?.close()}>
            <X size={18} />
          </button>
        </div>
        <DefectImage id={row.id} className="sample-full" />
      </dialog>
    </div>
  );
}

export default function Results({
  state,
  update,
  threshold,
  openMetrics,
}: {
  state: Pane;
  update: (patch: Partial<Pane>) => void;
  threshold: number;
  openMetrics: () => void;
}) {
  const { defects, wafer, lot, version } = useRun();
  const { focus, sort } = state;
  const { id, kind, filter: outcome } = focus;
  const choose = (id: number) => update({ focus: { ...focus, id } });
  const table = useRef<HTMLDivElement>(null);
  const filtered = defects.filter((d) => !outcome || review(d, threshold) === outcome);
  const rows = filtered
    .filter((d) => !kind || d.kind === kind)
    .sort((a, b) => (a[sort.key] - b[sort.key]) * (sort.asc ? 1 : -1));
  const selected = rows.find((d) => d.id === id) ?? rows[0];
  const stats = metrics(defects, threshold);
  function pick(d: Defect) {
    choose(d.id);
  }
  function change(by: number) {
    if (rows.length) pick(rows[(rows.indexOf(selected) + by + rows.length) % rows.length]);
  }
  function clear() {
    update({ focus: { id } });
  }
  useEffect(() => {
    const list = table.current;
    const tr = list?.querySelector<HTMLTableRowElement>('tr.is-selected');
    if (!list || !tr) return;
    if (
      tr.offsetTop < list.scrollTop + 31 ||
      tr.offsetTop + tr.offsetHeight > list.scrollTop + list.clientHeight
    )
      list.scrollTop = tr.offsetTop - 31;
  }, [focus, sort, selected?.id, state.view]);
  function heading(key: SortKey, name: string) {
    const Icon = sort.key !== key ? ArrowUpDown : sort.asc ? ArrowUp : ArrowDown;
    return (
      <button onClick={() => update({ sort: { key, asc: sort.key === key ? !sort.asc : key === 'id' } })}>
        {name}
        <Icon size={12} />
      </button>
    );
  }
  return (
    <section className="results-view">
      <div className="rv-inner">
        <header className="rv-title">
          <div>
            <h2>
              晶圆 {wafer}{' '}
              <span className="done-badge">
                <CircleCheck size={12} />
                推理完成
              </span>
            </h2>
            <p>
              {lot} <b>·</b> {version && <>{version} <b>·</b></>} PatchCore v2.4.1 <b>·</b> 阈值 {numeric(threshold)}
            </p>
          </div>
          <button className="rv-action" onClick={openMetrics}>
            <ChartColumn size={15} />
            评估指标
          </button>
        </header>
        <div className="rv-visuals">
          <div className="rv-panel map-panel">
            <div className="rv-bar">
              <strong>缺陷分布</strong>
              <span>{rows.length} 个候选</span>
              <span className="rv-space" />
              <span>Ø 300 mm</span>
            </div>
            <div className="wafer-body">
              <Wafer rows={rows} selected={selected} select={pick} />
              <div className="wafer-legend">
                {kinds.map((k) => (
                  <button
                    key={k}
                    aria-pressed={kind === k}
                    onClick={() => update({ focus: { ...focus, kind: k === kind ? undefined : k } })}
                  >
                    <i style={{ background: colors[k] }} />
                    {k}
                    <b>{filtered.filter((d) => d.kind === k).length}</b>
                  </button>
                ))}
              </div>
            </div>
          </div>
          {selected ? (
            <Sample row={selected} prev={() => change(-1)} next={() => change(1)} />
          ) : (
            <div className="rv-panel rv-empty">
              当前筛选没有匹配项
              <button className="rv-action" onClick={clear}>
                清除筛选
              </button>
            </div>
          )}
        </div>
        <div className="rv-panel table-panel">
          <div className="rv-bar">
            <strong>候选明细</strong>
            <span>
              {rows.length} / {defects.length}
            </span>
            <span className="rv-space" />
            {(kind || outcome) && (
              <button title="清除筛选" onClick={clear}>
                <RotateCcw size={13} />
              </button>
            )}
            <label>
              <Filter size={13} />
              <select
                aria-label="按评估结果筛选"
                value={outcome ?? ''}
                onChange={(e) => update({ focus: { ...focus, filter: (e.target.value || undefined) as Outcome | undefined } })}
              >
                <option value="">全部判定</option>
                {(Object.keys(comparison) as Outcome[]).map((key) => (
                  <option key={key} value={key}>
                    {comparison[key]} ({stats[key]})
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div
            className="rv-table"
            tabIndex={0}
            ref={table}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                change(e.key === 'ArrowDown' ? 1 : -1);
              }
            }}
          >
            <table>
              <thead>
                <tr>
                  <th>{heading('id', '缺陷编号')}</th>
                  <th>候选类型</th>
                  <th>{heading('score', '异常分数')}</th>
                  <th>模型判定</th>
                  <th>对照结果</th>
                  <th>X (mm)</th>
                  <th>Y (mm)</th>
                  <th>{heading('area', '面积 (μm²)')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const value = review(row, threshold);
                  return (
                    <tr
                      key={row.id}
                      className={selected === row ? 'is-selected' : ''}
                      onClick={() => choose(row.id)}
                      aria-selected={selected === row}
                    >
                      <td className="mono">{sampleId(row.id)}</td>
                      <td>
                        <i style={{ background: colors[row.kind] }} />
                        {row.kind}
                      </td>
                      <td>
                        <span className="rv-score">
                          {numeric(row.score)}
                          <em>
                            <b style={{ width: row.score + '%' }} />
                          </em>
                        </span>
                      </td>
                      <td>{row.score >= threshold ? '异常' : '正常'}</td>
                      <td className={'out-' + value}>{comparison[value]}</td>
                      <td>{numeric(row.x)}</td>
                      <td>{numeric(row.y)}</td>
                      <td>{row.area.toFixed(1)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
}
