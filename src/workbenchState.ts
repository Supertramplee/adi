import { comparison, defaultThreshold, kinds, type Kind, type Outcome } from './data';
import type { SplitMode } from './layout';

export type View = 'result' | 'metric' | 'dataset' | 'code';
export type Which = 0 | 1;
export interface Focus {
  id: number;
  filter?: Outcome;
  kind?: Kind;
}
export interface Pane {
  view: View;
  seen: View[];
  focus: Focus;
  sort: { key: 'id' | 'score' | 'area'; asc: boolean };
  dataset: { query: string; kind: Kind | 'all'; layout: 'grid' | 'table'; selectedId: number };
  code: { selected: string; compare: boolean; query: string; searchOpen: boolean };
}
export interface WorkbenchState {
  mode: SplitMode;
  ratio: number;
  active: Which;
  order: [Which, Which];
  views: [Pane, Pane];
  threshold: number;
}

// Layout may come from an older client. Only restore presentation fields.
function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? value as Record<string, unknown> : {};
}
function sample(value: unknown) {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 128 ? value : 1;
}
function isKind(value: unknown): value is Kind {
  return kinds.some(k => k === value);
}
const text = (v: unknown) => typeof v === 'string' ? v : '';

function pane(value: unknown, fallback: View): Pane {
  const { view: key, focus, sort, dataset, code } = record(value);
  const view = key === 'metric' || key === 'dataset' || key === 'code' || key === 'result' ? key : fallback;
  const { id, filter, kind } = record(focus);
  const order = record(sort);
  const data = record(dataset);
  const file = record(code);
  return {
    view, seen: [view],
    focus: {
      id: sample(id),
      filter: typeof filter === 'string' && Object.hasOwn(comparison, filter) ? filter as Outcome : undefined,
      kind: isKind(kind) ? kind : undefined,
    },
    sort: { key: order.key === 'score' || order.key === 'area' ? order.key : 'id', asc: order.asc !== false },
    dataset: {
      query: text(data.query),
      kind: isKind(data.kind) ? data.kind : 'all',
      layout: data.layout === 'table' ? 'table' : 'grid',
      selectedId: sample(data.selectedId),
    },
    code: {
      selected: text(file.selected), compare: file.compare === true,
      query: text(file.query), searchOpen: file.searchOpen === true,
    },
  };
}

export function restoreLayout(value: unknown): WorkbenchState {
  const { mode, ratio, active, order, views, threshold } = record(value);
  const split = mode === 'right' || mode === 'bottom' ? mode : 'none';
  const primary = Array.isArray(order) && order[0] === 1 ? 1 : 0;
  const panes = Array.isArray(views) ? views : [];
  return {
    mode: split,
    ratio: typeof ratio === 'number' && ratio > 0 && ratio < 1 ? ratio : 0.5,
    active: split === 'none' ? primary : active === 1 ? 1 : 0,
    order: primary === 0 ? [0, 1] : [1, 0],
    views: [pane(panes[0], 'result'), pane(panes[1], 'metric')],
    threshold: typeof threshold === 'number' && Number.isInteger(threshold) && threshold >= 0 && threshold <= 100
      ? threshold : defaultThreshold,
  };
}
