import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { build } from 'vite';

const result = await build({
  configFile: false,
  logLevel: 'silent',
  build: {
    write: false,
    minify: false,
    lib: {
      entry: fileURLToPath(new URL('../src/layout.ts', import.meta.url)),
      name: 'WorkbenchNativeLayout',
      formats: ['iife'],
    },
  },
});
const script = result[0].output.find(output => output.type === 'chunk').code;

test('native VS Code grid retains panes and resizes at the embedded workbench widths', () => {
  const dom = new JSDOM('<body><div id="host"></div></body>', {
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  });
  const { window } = dom;
  const { document } = window;
  const host = document.getElementById('host');
  const primary = document.createElement('main');
  const secondary = document.createElement('section');
  secondary.append(document.createElement('textarea'));

  let width = 690;
  let height = 820;
  let resizeObserver;
  Object.defineProperties(host, {
    clientWidth: { get: () => width },
    clientHeight: { get: () => height },
  });
  window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      resizeObserver = this;
    }

    observe(target) {
      this.target = target;
    }

    disconnect() {
      this.target = undefined;
    }
  };

  const resize = (nextWidth, nextHeight) => {
    width = nextWidth;
    height = nextHeight;
    assert.equal(resizeObserver.target, host);
    resizeObserver.callback();
  };
  const size = element => [parseInt(element.style.width, 10), parseInt(element.style.height, 10)];
  const sash = orientation => host.querySelectorAll(`.monaco-sash.${orientation}`);
  const mouse = (target, type, x = 0, y = 0) => {
    target.dispatchEvent(new window.MouseEvent(type, { clientX: x, clientY: y, bubbles: true, view: window }));
  };
  const drag = (element, startX, startY, endX, endY) => {
    mouse(element, 'mousedown', startX, startY);
    mouse(window, 'mousemove', endX, endY);
    mouse(window, 'mouseup', endX, endY);
  };

  let layout;
  try {
    // srcdoc in a sandbox without allow-same-origin has an opaque origin.
    Object.defineProperty(window, 'localStorage', { get() { throw new window.DOMException('Opaque origin', 'SecurityError'); } });
    Object.defineProperty(window, 'crypto', { value: undefined });
    window.eval(`${script}\nwindow.WorkbenchNativeLayout = WorkbenchNativeLayout;`);
    layout = window.WorkbenchNativeLayout.createWorkbenchLayout(host, primary, secondary);

    assert.deepEqual(size(primary), [690, 820]);
    assert.equal(sash('vertical').length, 0);
    assert.equal(host.querySelectorAll('.monaco-grid-view').length, 1);
    assert.equal(host.contains(secondary), false);

    layout.setSplit('right');
    assert.equal(sash('vertical').length, 1);
    assert.deepEqual(size(primary), [345, 820]);
    assert.deepEqual(size(secondary), [345, 820]);
    const text = secondary.querySelector('textarea');
    text.value = 'draft';

    drag(sash('vertical')[0], 345, 200, 440, 200);
    assert.deepEqual(size(primary), [440, 820]);
    assert.deepEqual(size(secondary), [250, 820]);
    mouse(sash('vertical')[0], 'dblclick');
    assert.deepEqual(size(primary), [345, 820]);

    resize(450, 680);
    assert.deepEqual(size(primary), [225, 680]);
    assert.deepEqual(size(secondary), [225, 680]);
    drag(sash('vertical')[0], 225, 200, 255, 200);
    assert.deepEqual(size(primary), [255, 680]);
    assert.deepEqual(size(secondary), [195, 680]);

    layout.setSplit('bottom');
    assert.equal(sash('vertical').length, 0);
    assert.equal(sash('horizontal').length, 1);
    assert.deepEqual(size(primary), [450, 340]);
    assert.deepEqual(size(secondary), [450, 340]);
    assert.equal(secondary.querySelector('textarea'), text);

    drag(sash('horizontal')[0], 200, 340, 200, 450);
    assert.deepEqual(size(primary), [450, 450]);
    layout.reset();
    assert.deepEqual(size(primary), [450, 340]);
    assert.deepEqual(size(secondary), [450, 340]);

    resize(300, 250);
    assert.equal(size(primary)[1] + size(secondary)[1], 250);
    assert.ok(size(primary)[1] > 0 && size(secondary)[1] > 0);
    layout.setSplit('right');
    assert.equal(size(primary)[0] + size(secondary)[0], 300);
    assert.ok(size(primary)[0] > 0 && size(secondary)[0] > 0);

    resize(1300, 820);
    layout.reset();
    assert.deepEqual(size(primary), [650, 820]);
    assert.deepEqual(size(secondary), [650, 820]);

    layout.setSplit('none');
    assert.equal(host.contains(secondary), false);
    assert.deepEqual(size(primary), [1300, 820]);
    layout.setSplit('right');
    assert.equal(host.contains(secondary), true);
    assert.equal(secondary.querySelector('textarea'), text);
    assert.equal(text.value, 'draft');

    layout.dispose();
    assert.equal(host.children.length, 0);
    assert.equal(resizeObserver.target, undefined);
  } finally {
    layout?.dispose();
    window.close();
  }
});
