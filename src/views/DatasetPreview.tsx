import { useEffect, useMemo, useState } from 'react'
import {
  ArrowRight, ChevronDown, ChevronLeft, ChevronRight, ImageOff, LayoutGrid,
  Maximize2, Minus, Plus, Search, Table2, X,
} from 'lucide-react'
import { colors, kinds, sampleId, useRun, type Defect, type Kind } from '../data'
import type { Pane } from '../workbenchState'
import { DefectImage } from './DefectImage'
import './dataset.css'

function KindLabel({ kind }: { kind: Kind }) {
  return (
    <span className="dataset-kind">
      <span className="dataset-kind-dot" style={{ backgroundColor: colors[kind] }} />
      {kind}
    </span>
  )
}

function Label({ item }: { item: Defect }) {
  return (
    <span className={`dataset-labeled ${item.labeled ? 'is-defect' : ''}`}>
      {item.labeled ? '缺陷' : '正常'}
    </span>
  )
}

export default function DatasetPreview({ onResult, state, update }: {
  onResult: (defectId: number) => void
  state: Pane['dataset']
  update: (state: Pane['dataset']) => void
}) {
  const { defects, wafer, lot, dataset, recipe, method } = useRun()
  const { query, kind, layout, selectedId } = state
  const setSelectedId = (selectedId: number) => update({ ...state, selectedId })
  const [expanded, setExpanded] = useState(false)
  const [zoom, setZoom] = useState(1)

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase()
    return defects.filter(item =>
      (kind === 'all' || item.kind === kind)
      && (!term || sampleId(item.id).toLowerCase().includes(term)
        || item.kind.includes(term) || String(item.id) === term),
    )
  }, [query, kind, defects])
  const selected = filtered.find(item => item.id === selectedId) ?? filtered[0]
  const selectedIndex = selected ? filtered.indexOf(selected) : -1
  const next = (direction: -1 | 1) => {
    const item = filtered[selectedIndex + direction]
    if (item) setSelectedId(item.id)
  }

  useEffect(() => {
    if (selected && selected.id !== selectedId) setSelectedId(selected.id)
  }, [selected, selectedId])

  useEffect(() => {
    if (!expanded) return
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setExpanded(false)
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [expanded])

  const openImage = () => {
    setZoom(1)
    setExpanded(true)
  }

  return (
    <div className="dataset-preview">
      <header className="dataset-view-header">
        <div className="dataset-title-line">
          <h2>{dataset}</h2>
          <span className="dataset-project-tag">{recipe} · {method}</span>
        </div>
        <div className="dataset-metadata">
          <span>批次 <b>{lot}</b></span>
          <span>晶圆 <b>{wafer}</b></span>
          <span>候选 <b>{defects.length}</b></span>
          <span>缺陷标注 <b>{defects.filter(item => item.labeled).length}</b></span>
        </div>
      </header>

      <div className="dataset-toolbar">
        <label className="dataset-search">
          <Search size={15} />
          <input
            aria-label="搜索缺陷编号或类型"
            placeholder="搜索缺陷编号或类型"
            value={query}
            onChange={event => update({ ...state, query: event.target.value })}
          />
          {query && (
            <button type="button" title="清除搜索" aria-label="清除搜索" onClick={() => update({ ...state, query: '' })}>
              <X size={13} />
            </button>
          )}
        </label>
        <div className="dataset-select">
          <select aria-label="筛选候选类型" value={kind} onChange={event => update({ ...state, kind: event.target.value as Kind | 'all' })}>
            <option value="all">全部类型</option>
            {kinds.map(value => <option key={value} value={value}>{value}</option>)}
          </select>
          <ChevronDown size={14} aria-hidden="true" />
        </div>
        <span className="dataset-count"><b>{filtered.length}</b> / {defects.length} 条</span>
        <div className="dataset-layout-toggle" role="group" aria-label="显示方式">
          <button
            type="button"
            className={layout === 'grid' ? 'is-active' : ''}
            aria-pressed={layout === 'grid'}
            onClick={() => update({ ...state, layout: 'grid' })}
            title="图像网格"
          >
            <LayoutGrid size={15} /><span>图像</span>
          </button>
          <button
            type="button"
            className={layout === 'table' ? 'is-active' : ''}
            aria-pressed={layout === 'table'}
            onClick={() => update({ ...state, layout: 'table' })}
            title="数据表格"
          >
            <Table2 size={15} /><span>表格</span>
          </button>
        </div>
      </div>

      <div className="dataset-body">
        <section className="dataset-collection" aria-label="候选样本">
          {!filtered.length ? (
            <div className="dataset-empty">
              <ImageOff size={27} strokeWidth={1.4} />
              <strong>没有匹配的候选样本</strong>
              <button type="button" onClick={() => update({ ...state, query: '', kind: 'all' })}>清除筛选</button>
            </div>
          ) : layout === 'grid' ? (
            <div className="dataset-gallery">
              {filtered.map(item => (
                <button
                  key={item.id}
                  type="button"
                  className={`dataset-card ${selected.id === item.id ? 'is-selected' : ''}`}
                  aria-pressed={selected.id === item.id}
                  onClick={() => setSelectedId(item.id)}
                  onDoubleClick={() => { setSelectedId(item.id); openImage() }}
                >
                  <div className="dataset-thumb"><DefectImage id={item.id} /></div>
                  <div className="dataset-card-title">
                    <span>{sampleId(item.id)}</span><KindLabel kind={item.kind} />
                  </div>
                  <div className="dataset-card-caption">
                    <Label item={item} /><span className="dataset-number">{item.score.toFixed(2)}</span>
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <div className="dataset-table-scroll">
              <table className="dataset-table">
                <thead>
                  <tr>
                    <th>图像</th>
                    <th>编号</th>
                    <th>候选类型</th>
                    <th>人工标注</th>
                    <th className="numeric">分数</th>
                    <th className="numeric">面积 (μm²)</th>
                    <th className="numeric">X (mm)</th>
                    <th className="numeric">Y (mm)</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map(item => (
                    <tr
                      key={item.id}
                      className={selected.id === item.id ? 'is-selected' : ''}
                      onClick={() => setSelectedId(item.id)}
                      onDoubleClick={() => { setSelectedId(item.id); openImage() }}
                    >
                      <td><div className="dataset-table-thumb"><DefectImage id={item.id} /></div></td>
                      <td><button type="button" className="dataset-row-select" onClick={() => setSelectedId(item.id)} aria-pressed={selected.id === item.id}>{sampleId(item.id)}</button></td>
                      <td><KindLabel kind={item.kind} /></td>
                      <td><Label item={item} /></td>
                      <td className="numeric">{item.score.toFixed(2)}</td>
                      <td className="numeric">{item.area.toFixed(1)}</td>
                      <td className="numeric">{item.x.toFixed(2)}</td>
                      <td className="numeric">{item.y.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <aside className="dataset-inspector" aria-label="样本详情">
          <div className="dataset-inspector-header">
            <h3>样本详情</h3>
            {selected && (
              <div className="dataset-navigation">
                <button type="button" disabled={selectedIndex <= 0} onClick={() => next(-1)} title="上一条" aria-label="上一条"><ChevronLeft size={15} /></button>
                <span>{selectedIndex + 1} / {filtered.length}</span>
                <button type="button" disabled={selectedIndex >= filtered.length - 1} onClick={() => next(1)} title="下一条" aria-label="下一条"><ChevronRight size={15} /></button>
              </div>
            )}
          </div>

          {selected ? (
            <>
            <div className="dataset-inspector-scroll">
              <div className="dataset-image-section">
                <button type="button" className="dataset-image-focus" onClick={openImage} title="放大图像">
                  <DefectImage id={selected.id} />
                  <span className="dataset-zoom-icon"><Maximize2 size={16} /></span>
                </button>
                <div className="dataset-image-caption"><span>原始图像</span><span>{sampleId(selected.id)}</span></div>
              </div>

              <div className="dataset-values">
                <div className="dataset-identity">
                  <strong>{sampleId(selected.id)}</strong>
                  <KindLabel kind={selected.kind} />
                </div>
                <dl className="dataset-detail-grid">
                  <div><dt>人工标注</dt><dd><Label item={selected} /></dd></div>
                  <div><dt>异常分数</dt><dd className="dataset-score">{selected.score.toFixed(2)}</dd></div>
                  <div><dt>X 坐标 (mm)</dt><dd>{selected.x.toFixed(2)}</dd></div>
                  <div><dt>Y 坐标 (mm)</dt><dd>{selected.y.toFixed(2)}</dd></div>
                  <div><dt>面积 (μm²)</dt><dd>{selected.area.toFixed(1)}</dd></div>
                  <div><dt>晶圆</dt><dd>{wafer}</dd></div>
                </dl>
              </div>
            </div>
            <div className="dataset-inspector-footer">
              <button className="dataset-result-button" type="button" onClick={() => onResult(selected.id)}>
                查看推理结果 <ArrowRight size={15} />
              </button>
            </div>
            </>
          ) : (
            <p className="dataset-unselected">选择样本后显示图像与详情</p>
          )}
        </aside>
      </div>

      {expanded && selected && (
        <div className="dataset-lightbox" onClick={() => setExpanded(false)}>
          <div className="dataset-lightbox-panel" role="dialog" aria-modal="true" aria-label="放大图像" onClick={event => event.stopPropagation()}>
            <div className="dataset-lightbox-toolbar">
              <div>
                <strong>{sampleId(selected.id)}</strong>
                <KindLabel kind={selected.kind} />
              </div>
              <div className="dataset-lightbox-actions">
                <button type="button" aria-label="缩小" title="缩小" disabled={zoom <= 1} onClick={() => setZoom(value => Math.max(1, value - 0.5))}><Minus size={16} /></button>
                <button type="button" title="恢复原始大小" aria-label="恢复原始大小" onClick={() => setZoom(1)}>{zoom * 100}%</button>
                <button type="button" aria-label="放大" title="放大" disabled={zoom >= 3} onClick={() => setZoom(value => Math.min(3, value + 0.5))}><Plus size={16} /></button>
                <button type="button" className="dataset-lightbox-close" title="关闭" aria-label="关闭" onClick={() => setExpanded(false)}><X size={19} /></button>
              </div>
            </div>
            <div className="dataset-lightbox-image">
              <div style={{ width: `${zoom * 100}%`, height: `${zoom * 100}%` }}>
                <DefectImage id={selected.id} />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
