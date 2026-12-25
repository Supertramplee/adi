import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ArrowDown, ArrowUp, Check, ChevronDown, ChevronRight, Copy, FileCode2,
  FileJson, FileText, Folder, FolderOpen, GitCompare, GitCommitHorizontal,
  LockKeyhole, PanelLeftClose, PanelLeftOpen, Search, X,
} from 'lucide-react';
import { useRun } from '../data';
import type { Pane } from '../workbenchState';
import './code.css';

const release = 'v2.4.1';
const baselineRelease = 'v2.4.0';

type SourceFile = { path: string; content: string; language: 'Python' | 'JSON' | 'Markdown'; previous?: string };

/* Synthetic, read-only archive for the desktop demonstration. */
function archive({ recipe, method, project }: ReturnType<typeof useRun>) {
  const edge = method === 'EDGE';
  const stage = method.toLowerCase();
  const service = edge ? 'EDGE 边缘检测' : 'OM 外观检测';
  const name = `${recipe.toLowerCase()}_${stage}`;
  const folder = 'recipes/' + name;
  const entry = folder + '/recipe.py';
  const recipeSource = `"""${recipe} · ${method} ${edge ? "边缘" : "全片外观"}缺陷检测。"""

from .postprocess import enrich_candidates

FOUNDATION_ASSETS = {"backbone": "backbone/resnet18"}
EVALUATION_ROLES = ["wafer"]
EVALUATION_SAMPLE_TYPES = ["raw"]

THRESHOLD = 80.00
MEMORY_SIZE = 768


def select_${stage}(wafer):
    """每组选择一张 Inspection 来源图像。"""
    selected = []
    for defect in wafer.defects:
        images = [
            image for image in defect.images
            if image.image_source == "inspection"
        ]
        selected.append(defect.with_images(images[:1]))
    return selected


def build(r):
    with r.unit(
        "detect",
        label="${service}",
        assets=["backbone"],
        models={"patchcore.bank": "patchcore_model"},
    ) as detect:
        groups = r.select_images(
            select_${stage}, id="${stage}_frame", frames=1,
        )
        wafer = r.plugin(
            "pre/wafer_mask/2",
            label="晶圆区域识别",
            samples=groups,
        )
        tile = r.plugin(
            "pre/tile/2", label="原分辨率切片",
            samples=wafer.regions,
            values={"rows": 2, "cols": 2, "max_side": None},
        )
        patchcore = r.plugin(
            "algo/patchcore/3", id="patchcore",
            label="PatchCore 异常检测",
            samples=tile.tiles,
            fit_samples=tile.tiles,
            sample_types=["raw"],
            defaults={"memory_size": MEMORY_SIZE},
        )
        threshold = r.plugin(
            "post/threshold/1",
            samples=patchcore.scores,
            defaults={"value": THRESHOLD},
        )
        candidates = r.plugin(
            "post/candidates/2",
            samples=threshold.masks,
        )
        result = r.step(
            enrich_candidates,
            samples=candidates.detections,
            output_type="detections",
        )
        detect.publish(result)
`;

  const postprocessSource = `"""检测候选的面积筛选与业务字段。"""

MIN_AREA_PX = 8


def enrich_candidates(samples):
    detections = []
    for detection in samples:
        candidates = [
            item for item in detection.get("candidates", [])
            if item["area"] >= MIN_AREA_PX
        ]
        detections.append({
            **detection,
            "candidates": candidates,
        })
    return detections
`;

  const modelSource = `"""PatchCore tile-level anomaly scoring (demonstration)."""

from .detector import load_bank, score_tiles


def fit(ctx, samples, params):
    capacity = params["memory_size"]
    features = ctx.extract_features(samples)
    bank = ctx.select_reference(features, capacity=capacity)
    return {"bank": bank}


def infer(ctx, samples, model, params):
    bank = load_bank(model["bank"])
    results = []
    for tile in samples:
        scores = score_tiles(ctx, tile, bank)
        results.append({
            "image_id": tile["image_id"],
            "score_map": scores,
            "region": tile["region"],
        })
    return {"scores": results}
`;

  const detectorSource = `"""Fixed-range anomaly score transform."""

import numpy as np


def load_bank(artifact):
    return np.load(artifact)


def score_tiles(ctx, tile, bank):
    features = ctx.extract_features([tile])
    distances = ctx.knn_distance(features, bank)
    # 由模型标定表将距离转换为平台 0–100 分数
    scores = ctx.calibrate(distances)
    scores = np.clip(scores, 0.0, 100.0)
    return ctx.restore_tile_shape(scores, tile)
`;

  const requestSource = `{
  "${project ? 'recipe' : 'project'}": "${recipe}",${project ? `
  "project_id": "${project.id}",
  "input_version": "${project.inputVersion}",` : ""}
  "service": "${service}",
  "entry_path": "${entry}",
  "weight_version": "2.4.1",
  "model_role": "patchcore_model",
  "parameters": {
    "patchcore.memory_size": 768,
    "threshold.value": 80.00
  },
  "published_units": ["detect"]
}`;

  const pluginSource = `{
  "id": "patchcore",
  "category": "algo",
  "version": 3,
  "sdk": 1,
  "entries": {
    "fit": "algorithm:fit",
    "infer": "algorithm:infer"
  },
  "models": {
    "bank": {"format": "patchcore-tile-bank", "version": 1}
  },
  "inputs": {"samples": {"types": ["tiles"]}},
  "outputs": {
    "scores": {
      "types": ["score_map"],
      "per": "image",
      "score_map": {"dtype": "float32", "range": [0, 100]}
    }
  }
}`;

  const dependenciesSource = `{
  "entry_path": "${entry}",
  "recipe_version": "2.4.1",
  "plugins": [
    {"name": "pre/wafer_mask", "version": 2},
    {"name": "pre/tile", "version": 2},
    {"name": "algo/patchcore", "version": 3},
    {"name": "post/threshold", "version": 1},
    {"name": "post/candidates", "version": 2}
  ],
  "models": [
    {"role": "patchcore_model", "version": "2.4.1"}
  ],
  "assets": ["backbone/resnet18"]
}`;

  const files: SourceFile[] = [
    { path: entry, language: 'Python', content: recipeSource, previous: recipeSource.replace('80.00', '82.00').replace('768', '512') },
    { path: `${folder}/postprocess.py`, language: 'Python', content: postprocessSource, previous: postprocessSource.replace('MIN_AREA_PX = 8', 'MIN_AREA_PX = 12') },
    { path: `${folder}/README.md`, language: 'Markdown', content: `# ${recipe} · ${service}

从 Inspection 原图提取异常候选。

## Recipe
- 原图切片：pre/tile/2
- 特征参考库：PatchCore
- 分数场量程：0–100
- 发布单元：detect

入口文件：recipe.py

本工作台使用示例冻结源码，仅供预览。
` },
    { path: 'buildin/plugins/algo/patchcore/3/algorithm.py', language: 'Python', content: modelSource },
    { path: 'buildin/plugins/algo/patchcore/3/detector.py', language: 'Python', content: detectorSource },
    { path: 'buildin/plugins/algo/patchcore/3/plugin.json', language: 'JSON', content: pluginSource },
    { path: 'request.json', language: 'JSON', content: requestSource, previous: requestSource.replace('2.4.1', '2.4.0').replace('768', '512').replace('80.00', '82.00') },
    { path: 'dependencies.json', language: 'JSON', content: dependenciesSource, previous: dependenciesSource.replaceAll('2.4.1', '2.4.0') },
  ];

  const fileMap = new Map(files.map(file => [file.path, file]));
  const rootNodes = [
    {
      label: 'recipes', id: 'recipes', children: [
        {
          label: name, id: folder, children: files.filter(file => file.path.startsWith('recipes/')).map(fileNode),
        },
      ],
    },
    {
      label: 'buildin', id: 'buildin', children: [
        {
          label: 'plugins', id: 'buildin/plugins', children: [
            {
              label: 'algo/patchcore/3', id: 'buildin/plugins/algo/patchcore/3',
              children: files.filter(file => file.path.startsWith('buildin/')).map(fileNode),
            },
          ],
        },
      ],
    },
    ...files.filter(file => !file.path.includes('/')).map(fileNode),
  ];

  return { entry, fileMap, files, rootNodes, folder, service };
}

type TreeNode = { label: string; id: string; children?: TreeNode[] };
function fileNode(file: SourceFile): TreeNode {
  return { label: file.path.split('/').at(-1) ?? file.path, id: file.path };
}

function SourceIcon({ path, size = 15 }: { path: string; size?: number }) {
  if (path.endsWith('.py')) return <FileCode2 size={size} className="cp-python-icon" />;
  if (path.endsWith('.json')) return <FileJson size={size} className="cp-json-icon" />;
  return <FileText size={size} className="cp-text-icon" />;
}

type CodeRow = { key: string; text: string; newNumber?: number; oldNumber?: number; change: 'same' | 'add' | 'remove' };

function sourceRows(content: string): CodeRow[] {
  return content.split('\n').map((text, index) => ({
    key: String(index), text, newNumber: index + 1, change: 'same',
  }));
}

/* Line-level LCS produces a unified view even when lines have moved. */
function compareRows(previous: string, current: string): CodeRow[] {
  const oldLines = previous.split('\n');
  const newLines = current.split('\n');
  const lengths = Array.from({ length: oldLines.length + 1 }, () => new Array<number>(newLines.length + 1).fill(0));
  for (let i = oldLines.length - 1; i >= 0; i--) {
    for (let j = newLines.length - 1; j >= 0; j--) {
      lengths[i][j] = oldLines[i] === newLines[j]
        ? 1 + lengths[i + 1][j + 1]
        : Math.max(lengths[i + 1][j], lengths[i][j + 1]);
    }
  }
  const rows: CodeRow[] = [];
  let i = 0;
  let j = 0;
  while (i < oldLines.length || j < newLines.length) {
    const key = String(rows.length);
    if (i < oldLines.length && j < newLines.length && oldLines[i] === newLines[j]) {
      rows.push({ key, text: oldLines[i], oldNumber: i + 1, newNumber: j + 1, change: 'same' });
      i++;
      j++;
    } else if (i < oldLines.length && (j === newLines.length || lengths[i + 1][j] >= lengths[i][j + 1])) {
      rows.push({ key, text: oldLines[i], oldNumber: i + 1, change: 'remove' });
      i++;
    } else {
      rows.push({ key, text: newLines[j], newNumber: j + 1, change: 'add' });
      j++;
    }
  }
  return rows;
}

const pythonKeywords = /\b(?:from|import|def|return|for|in|if|else|elif|with|as|class|and|or|not|pass|raise|assert|try|except|yield|continue|break)\b/;
const literal = /^(?:True|False|None|true|false|null)$/;
const tokensPattern = /("""[^"]*"""|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|#.*$|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z_0-9]*\b)/g;

type Token = { start: number; end: number; kind: string };
function tokenize(line: string, language: SourceFile['language']): Token[] {
  if (language === 'Markdown') return [{ start: 0, end: line.length, kind: line.startsWith('#') ? 'heading' : '' }];
  const tokens: Token[] = [];
  let end = 0;
  for (const match of line.matchAll(tokensPattern)) {
    const start = match.index ?? 0;
    const value = match[0];
    if (start > end) tokens.push({ start: end, end: start, kind: '' });
    end = start + value.length;
    let kind = '';
    if (value.startsWith('#')) kind = 'comment';
    else if (value.startsWith('"""')) kind = 'docstring';
    else if (value.startsWith('"') || value.startsWith("'")) kind = language === 'JSON' && /^\s*:/.test(line.slice(end)) ? 'property' : 'string';
    else if (/^\d/.test(value)) kind = 'number';
    else if (literal.test(value)) kind = 'literal';
    else if (language === 'Python' && pythonKeywords.test(value)) kind = 'keyword';
    else if (/^[A-Z][A-Z_0-9]+$/.test(value)) kind = 'constant';
    else if (language === 'Python' && /^\(/.test(line.slice(end))) kind = 'function';
    tokens.push({ start, end, kind });
  }
  if (end < line.length) tokens.push({ start: end, end: line.length, kind: '' });
  return tokens;
}

type SearchMatch = { rowKey: string; start: number; end: number; index: number };

function collectMatches(rows: CodeRow[], query: string): SearchMatch[] {
  if (!query) return [];
  const matches: SearchMatch[] = [];
  const needle = query.toLowerCase();
  for (const row of rows) {
    const haystack = row.text.toLowerCase();
    let start = haystack.indexOf(needle);
    while (start !== -1) {
      matches.push({ rowKey: row.key, start, end: start + needle.length, index: matches.length });
      start = haystack.indexOf(needle, start + needle.length);
    }
  }
  return matches;
}

function renderLine(text: string, language: SourceFile['language'], matches: SearchMatch[], activeMatch: number): ReactNode {
  if (!text.length) return '\u00a0';
  return tokenize(text, language).map(token => {
    let cursor = token.start;
    const parts: ReactNode[] = [];
    for (const match of matches) {
      if (match.end <= token.start || match.start >= token.end) continue;
      const start = Math.max(token.start, match.start);
      const end = Math.min(token.end, match.end);
      if (start > cursor) parts.push(text.slice(cursor, start));
      parts.push(
        <mark key={start} data-cp-match={match.index} className={match.index === activeMatch ? 'cp-active-match' : ''}>
          {text.slice(start, end)}
        </mark>,
      );
      cursor = end;
    }
    if (cursor < token.end) parts.push(text.slice(cursor, token.end));
    return <span key={token.start} className={token.kind ? `cp-token-${token.kind}` : undefined}>{parts}</span>;
  });
}

async function copyText(content: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(content);
      return true;
    } catch {
      // Try the browser's legacy copy operation below.
    }
  }
  const field = document.createElement('textarea');
  field.value = content;
  field.style.position = 'fixed';
  field.style.top = '0';
  field.style.left = '-9999px';
  document.body.appendChild(field);
  field.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    field.remove();
  }
}

export default function CodePreview({ state, update }: {
  state: Pane['code'];
  update: (code: Pane['code']) => void;
}) {
  const run = useRun();
  const { entry, fileMap, files, rootNodes, folder, service } = useMemo(() => archive(run), [run]);
  const { compare, searchOpen, query } = state;
  const selected = fileMap.has(state.selected) ? state.selected : entry;
  const [openFiles, setOpenFiles] = useState([selected]);
  const [expanded, setExpanded] = useState(new Set(['recipes', folder, 'buildin', 'buildin/plugins', 'buildin/plugins/algo/patchcore/3']));
  const [explorerVisible, setExplorerVisible] = useState(true);
  const [rootOpen, setRootOpen] = useState(true);
  const [activeMatch, setActiveMatch] = useState(0);
  const [copied, setCopied] = useState(false);
  const [manualCopy, setManualCopy] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const timer = useRef<number>();
  const file = fileMap.get(selected)!;
  const content = file.content;
  const rows = useMemo(() => compare ? compareRows(file.previous ?? content, content) : sourceRows(content), [file, content, compare]);
  const matches = useMemo(() => collectMatches(rows, searchOpen ? query : ''), [rows, query, searchOpen]);
  const added = rows.filter(row => row.change === 'add').length;
  const removed = rows.filter(row => row.change === 'remove').length;
  const changes = files.filter(source => source.previous !== undefined).length;
  const visibleMatch = Math.min(activeMatch, Math.max(0, matches.length - 1));

  useEffect(() => {
    if (!matches.length) return;
    const mark = editorRef.current?.querySelector<HTMLElement>(`[data-cp-match="${visibleMatch}"]`);
    mark?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [matches, visibleMatch]);

  useEffect(() => {
    if (searchOpen) searchRef.current?.focus();
  }, [searchOpen]);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  function toggleFolder(id: string) {
    setExpanded(current => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectFile(path: string) {
    update({ ...state, selected: path });
    setRootOpen(true);
    setOpenFiles(current => current.includes(path) ? current : [...current, path]);
    setExpanded(current => {
      const next = new Set(current);
      const parents = path.split('/');
      for (let i = 1; i < parents.length; i++) next.add(parents.slice(0, i).join('/'));
      return next;
    });
    editorRef.current?.scrollTo({ top: 0, left: 0 });
    setManualCopy(false);
    setCopied(false);
    setActiveMatch(0);
  }

  function closeFile(path: string) {
    const remaining = openFiles.filter(open => open !== path);
    if (!remaining.length) return;
    setOpenFiles(remaining);
    if (path === selected) selectFile(remaining[Math.max(0, openFiles.indexOf(path) - 1)]);
  }

  function stepMatch(direction: number) {
    if (matches.length) setActiveMatch((visibleMatch + direction + matches.length) % matches.length);
  }

  function closeSearch() {
    update({ ...state, searchOpen: false, query: '' });
    setActiveMatch(0);
  }

  async function copySource() {
    const pathAtCopy = selected;
    const succeeded = await copyText(content);
    // A file switch may take place while the clipboard dialog is pending.
    if (editorRef.current?.dataset.sourcePath !== pathAtCopy) return;
    setCopied(succeeded);
    setManualCopy(!succeeded);
    window.clearTimeout(timer.current);
    if (succeeded) timer.current = window.setTimeout(() => setCopied(false), 1800);
  }

  function renderTree(nodes: TreeNode[], depth = 0): ReactNode {
    return nodes.map(node => {
      const isDirectory = Boolean(node.children);
      const isOpen = expanded.has(node.id);
      const isSelected = !isDirectory && selected === node.id;
      const source = fileMap.get(node.id);
      return <div key={node.id}>
        <button type="button" className={`cp-tree-row ${isSelected ? 'cp-selected' : ''}`}
          style={{ paddingLeft: 10 + depth * 14 }}
          title={node.id}
          aria-expanded={isDirectory ? isOpen : undefined}
          aria-current={isSelected ? 'page' : undefined}
          onClick={() => isDirectory ? toggleFolder(node.id) : selectFile(node.id)}>
          {isDirectory ? (
            <>
              {isOpen ? <ChevronDown className="cp-tree-chevron" size={13} /> : <ChevronRight className="cp-tree-chevron" size={13} />}
              {isOpen ? <FolderOpen size={16} className="cp-tree-folder" /> : <Folder size={16} className="cp-tree-folder" />}
            </>
          ) : <><span className="cp-tree-spacer" /><SourceIcon path={node.id} /></>}
          <span className="cp-tree-label">{node.label}</span>
          {node.id === entry && <span className="cp-entry-label">入口</span>}
          {compare && source?.previous !== undefined && <span title="本版本有改动" className="cp-modified">M</span>}
        </button>
        {node.children && isOpen && renderTree(node.children, depth + 1)}
      </div>;
    });
  }

  return (
    <section className="aip-code-preview" aria-label="Recipe 代码预览"
      tabIndex={0}
      onKeyDown={event => {
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'f') {
          event.preventDefault();
          update({ ...state, searchOpen: true });
          searchRef.current?.focus();
        } else if (event.key === 'Escape' && searchOpen) {
          closeSearch();
        }
      }}>
      <header className="cp-header">
        <div className="cp-title">
          <div className="cp-title-icon"><FileCode2 size={19} strokeWidth={1.8} /></div>
          <div className="cp-title-text">
            <h2>Recipe 源码</h2>
            <p>{run.recipe} · {service}</p>
          </div>
        </div>
        <div className="cp-release-info">
          <span className="cp-version"><GitCommitHorizontal size={14} /> PatchCore {release}</span>
          <span className="cp-lock"><LockKeyhole size={13} /> 只读</span>
        </div>
      </header>
      <div className="cp-toolbar">
        <div className="cp-toolbar-left">
          <button type="button" className="cp-icon-button" title={explorerVisible ? '隐藏文件树' : '显示文件树'}
            aria-label={explorerVisible ? '隐藏文件树' : '显示文件树'} onClick={() => setExplorerVisible(visible => !visible)}>
            {explorerVisible ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}
          </button>
          <span className="cp-toolbar-divider" />
          <span className="cp-toolbar-version"><span className="cp-release-dot" /> 冻结版本 {release}</span>
        </div>
        <div className="cp-toolbar-actions">
          <button type="button" className={`cp-toolbar-button ${compare ? 'cp-active-button' : ''}`}
            aria-pressed={compare} aria-label="版本对比" title="比较 v2.4.0 与 v2.4.1" onClick={() => {
              update({ ...state, compare: !compare });
              setActiveMatch(0);
              editorRef.current?.scrollTo({ top: 0, left: 0 });
            }}>
            <GitCompare size={15} /><span>版本对比</span>
          </button>
          <button type="button" className={`cp-toolbar-button ${searchOpen ? 'cp-active-button' : ''}`}
            aria-label="在当前文件中查找" aria-pressed={searchOpen} title="查找 (Ctrl/⌘+F)"
            onClick={() => searchOpen ? closeSearch() : update({ ...state, searchOpen: true })}>
            <Search size={15} /><span>查找</span>
          </button>
          <button type="button" className="cp-toolbar-button" aria-label={copied ? "已复制" : "复制当前版本的源码"} title="复制当前版本的源码" onClick={copySource}>
            {copied ? <Check size={15} className="cp-copy-success" /> : <Copy size={15} />}
            <span aria-live="polite">{copied ? '已复制' : '复制'}</span>
          </button>
        </div>
      </div>
      <div className="cp-main">
        {explorerVisible && <aside className="cp-explorer" aria-label="冻结源码文件">
          <div className="cp-explorer-heading">
            <span>文件资源管理器</span>
            <button type="button" title="折叠所有文件夹" aria-label="折叠所有文件夹" className="cp-icon-button"
              onClick={() => setExpanded(new Set())}>
              <Folder size={14} />
            </button>
          </div>
          <button type="button" className="cp-tree-root" aria-expanded={rootOpen} onClick={() => setRootOpen(value => !value)}>
            {rootOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            {rootOpen ? <FolderOpen size={16} /> : <Folder size={16} />}
            <strong>{run.recipe} / source</strong>
          </button>
          <nav className="cp-tree" aria-label="源码目录">{rootOpen && renderTree(rootNodes)}</nav>
          <div className="cp-explorer-footer">
            <span>{files.length} 个文件</span>
            <span>{compare ? `${changes} 项修改` : '源码归档'}</span>
          </div>
        </aside>}
        <div className="cp-editor">
          <div className="cp-tabs" role="tablist" aria-label="已打开的文件">
            {openFiles.map(path => (
              <div key={path} className={`cp-tab ${path === selected ? 'cp-tab-active' : ''}`}>
                <button type="button" role="tab" aria-selected={path === selected} title={path}
                  className="cp-tab-select" onClick={() => selectFile(path)}>
                  <SourceIcon path={path} size={15} />
                  <span>{path.split('/').at(-1)}</span>
                </button>
                {openFiles.length > 1 && <button type="button" className="cp-tab-close" aria-label={`关闭 ${path.split('/').at(-1)}`}
                  onClick={() => closeFile(path)} title="关闭文件"><X size={13} /></button>}
              </div>
            ))}
          </div>
          <div className="cp-breadcrumb" title={selected}>
            {selected.split('/').map((part, index, parts) => <span key={index} className={index === parts.length - 1 ? 'cp-current-crumb' : ''}>
              {index > 0 && <ChevronRight size={12} />}
              {index === parts.length - 1 && <SourceIcon path={selected} size={13} />}{part}
            </span>)}
            <span className="cp-breadcrumb-entry">{selected === entry ? '入口文件' : ''}</span>
          </div>
          {compare && <div className="cp-compare-banner">
            <span className="cp-compare-versions"><GitCompare size={14} /> {baselineRelease} <ChevronRight size={13} /> <strong>{release}</strong></span>
            <span className="cp-change-count">{file.previous === undefined ? '此文件无改动' : <><b>+{added}</b><b>−{removed}</b></>}</span>
          </div>}
          {searchOpen && <div className="cp-searchbar">
            <Search size={14} className="cp-search-icon" />
            <input ref={searchRef} aria-label="查找当前文件" placeholder="在当前文件中查找…" value={query}
              onChange={event => {
                update({ ...state, query: event.target.value });
                setActiveMatch(0);
              }}
              onKeyDown={event => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  stepMatch(event.shiftKey ? -1 : 1);
                }
              }} />
            <span className="cp-match-count" aria-live="polite">{query ? matches.length ? `${visibleMatch + 1} / ${matches.length}` : '无匹配' : '0 / 0'}</span>
            <button type="button" className="cp-icon-button" disabled={!matches.length} title="上一个匹配" aria-label="上一个匹配"
              onClick={() => stepMatch(-1)}><ArrowUp size={15} /></button>
            <button type="button" className="cp-icon-button" disabled={!matches.length} title="下一个匹配" aria-label="下一个匹配"
              onClick={() => stepMatch(1)}><ArrowDown size={15} /></button>
            <button type="button" className="cp-icon-button" aria-label="关闭查找" title="关闭查找" onClick={closeSearch}><X size={15} /></button>
          </div>}
          {manualCopy && <div className="cp-manual-copy">
            <span>请选择下方源码并手动复制。</span>
            <button type="button" className="cp-icon-button" aria-label="关闭手动复制" onClick={() => setManualCopy(false)}><X size={15} /></button>
            <textarea autoFocus onFocus={event => event.target.select()} value={content} readOnly aria-label="手动复制源码" />
          </div>}
          <div ref={editorRef} data-source-path={selected} className={`cp-code-scroll ${compare ? 'cp-diff' : ''}`} role="tabpanel" aria-label={`源码 ${selected}`} tabIndex={0}>
            <div className="cp-code-table">
              {rows.map(row => (
                <div className={`cp-code-row cp-line-${row.change}`} key={row.key}>
                  {compare && <span className="cp-line-number cp-old-number">{row.oldNumber}</span>}
                  <span className="cp-line-number">{row.newNumber}</span>
                  <span aria-hidden="true" className="cp-change-marker">{row.change === 'add' ? '+' : row.change === 'remove' ? '−' : ''}</span>
                  <code>{renderLine(row.text, file.language, matches.filter(match => match.rowKey === row.key), visibleMatch)}</code>
                </div>
              ))}
            </div>
          </div>
          <footer className="cp-statusbar">
            <div className="cp-status-left"><LockKeyhole size={12} /><span>只读源码</span><span className="cp-status-separator" /><span>示例</span></div>
            <div className="cp-status-right"><span>{content.split('\n').length} 行</span><span>UTF-8</span><span>{file.language}</span></div>
          </footer>
        </div>
      </div>
    </section>
  );
}
