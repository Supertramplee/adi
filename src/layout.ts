import {
  Direction,
  Grid,
  Sizing,
  type IView,
  type IViewSize,
} from '../vendor/vscode/src/vs/base/browser/ui/grid/grid.js';
import { Color } from '../vendor/vscode/src/vs/base/common/color.js';
import { Emitter } from '../vendor/vscode/src/vs/base/common/event.js';

export type SplitMode = 'none' | 'right' | 'bottom';

export interface WorkbenchLayout {
  setSplit(mode: SplitMode, ratio?: number): void;
  reset(): void;
  dispose(): void;
}

const WORKSPACE_MINIMUM_WIDTH = 180;
const WORKSPACE_MINIMUM_HEIGHT = 160;

class LayoutView implements IView {
  minimumWidth = 0;
  minimumHeight = 0;
  readonly maximumWidth = Number.POSITIVE_INFINITY;
  readonly maximumHeight = Number.POSITIVE_INFINITY;
  private readonly change = new Emitter<IViewSize | undefined>();
  readonly onDidChange = this.change.event;

  constructor(readonly element: HTMLElement, private onResize?: (width: number, height: number) => void) {}

  setMinimumSize(width: number, height: number): void {
    if (width === this.minimumWidth && height === this.minimumHeight) return;
    this.minimumWidth = width;
    this.minimumHeight = height;
    this.change.fire(undefined);
  }

  layout(width: number, height: number): void {
    this.element.style.width = `${width}px`;
    this.element.style.height = `${height}px`;
    this.onResize?.(width, height);
  }

  dispose(): void {
    this.change.dispose();
  }
}

export function createWorkbenchLayout(
  host: HTMLElement,
  primary: HTMLElement,
  secondary: HTMLElement,
  onRatio?: (ratio: number) => void,
): WorkbenchLayout {
  let mode: SplitMode = 'none';
  let measuring = false;
  let ratio = 0.5;
  const primaryView = new LayoutView(primary, (width, height) => {
    if (measuring || mode === 'none' || !onRatio) return;
    const next = mode === 'right' ? width / host.clientWidth : height / host.clientHeight;
    if (next > 0 && next < 1 && next !== ratio) {
      ratio = next;
      onRatio(next);
    }
  });
  const secondaryView = new LayoutView(secondary);
  const grid = new Grid(primaryView, { styles: { separatorBorder: Color.fromHex('#dce3ef') } });
  host.appendChild(grid.element);

  let disposed = false;

  function updateMinimums(width: number, height: number): void {
    const minWidth = Math.min(WORKSPACE_MINIMUM_WIDTH, Math.floor(width / (mode === 'right' ? 2 : 1)));
    const minHeight = Math.min(WORKSPACE_MINIMUM_HEIGHT, Math.floor(height / (mode === 'bottom' ? 2 : 1)));
    primaryView.setMinimumSize(minWidth, minHeight);
    secondaryView.setMinimumSize(minWidth, minHeight);
  }

  function measure(): void {
    if (disposed) return;
    const width = host.clientWidth;
    const height = host.clientHeight;
    if (width <= 0 || height <= 0) return;
    measuring = true;
    updateMinimums(width, height);
    grid.layout(width, height);
    if (mode !== 'none' && onRatio) {
      grid.resizeView(primaryView, {
        width: mode === 'right' ? Math.round(width * ratio) : width,
        height: mode === 'bottom' ? Math.round(height * ratio) : height,
      });
    }
    measuring = false;
  }

  measure();
  const window = host.ownerDocument.defaultView;
  const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure);
  observer?.observe(host);
  if (!observer) window?.addEventListener('resize', measure);

  return {
    setSplit(nextMode, nextRatio = 0.5) {
      if (disposed || nextMode === mode) return;
      measuring = true;
      ratio = nextRatio;
      if (mode !== 'none') grid.removeView(secondaryView);
      mode = nextMode;
      updateMinimums(host.clientWidth, host.clientHeight);
      if (mode !== 'none') {
        grid.addView(
          secondaryView,
          Sizing.Distribute,
          primaryView,
          mode === 'right' ? Direction.Right : Direction.Down,
        );
      }
      measuring = false;
      if (onRatio) measure();
    },

    reset() {
      if (!disposed && mode !== 'none') grid.distributeViewSizes();
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      observer?.disconnect();
      if (!observer) window?.removeEventListener('resize', measure);
      grid.dispose();
      primaryView.dispose();
      secondaryView.dispose();
      grid.element.remove();
    },
  };
}
