window.__ModuleLoader__.load({
  id: '@platform/aip-workbench',
  factory(require) {
    const React = require('react');
    const id = '@platform/aip-workbench';
    const kind = 'aip-workbench';
    const title = () => 'AIP 工作台';

    const html = __AIP_PREVIEW_HTML__;
    const style = { display: 'block', width: '100%', height: '100%', border: 0 };
    const frame = { title: title(), sandbox: 'allow-scripts', style };

    function DesktopTab({ sessionId, useTabInfo }) {
      const { tab } = useTabInfo();
      const channel = React.useRef(null);
      const refresh = React.useCallback(event => {
        if (event?.detail !== channel.current) channel.current?.postMessage({ refresh: true });
      }, []);
      React.useEffect(() => {
        if (tab.visible) refresh();
      }, [tab.visible, refresh]);
      React.useEffect(() => {
        window.addEventListener('focus', refresh);
        window.addEventListener('aip-folder-changed', refresh);
        return () => {
          window.removeEventListener('focus', refresh);
          window.removeEventListener('aip-folder-changed', refresh);
          channel.current?.close();
        };
      }, [refresh]);
      function connect(event) {
        channel.current?.close();
        const { port1, port2 } = new MessageChannel();
        channel.current = port1;
        port1.onmessage = async ({ data }) => {
          if (tab.signal.aborted || channel.current !== port1) return;
          const { id, request } = data;
          let result;
          try {
            result = await window.platformDesktop.workspace(sessionId, request);
          } catch {
            result = { ok: false, code: 'UNAVAILABLE', message: '工作区连接已断开，请重试' };
          }
          if (tab.signal.aborted || channel.current !== port1) return;
          port1.postMessage({ id, result });
          if (result.ok && (request.action === 'set' || request.action === 'clear' || request.action === 'save')) {
            window.dispatchEvent(new CustomEvent('aip-folder-changed', { detail: port1 }));
          }
        };
        event.currentTarget.contentWindow.postMessage('aip.connect', '*', [port2]);
      }
      const srcDoc = React.useMemo(() =>
        html.replace('<head>', () => '<head><script>' + __AIP_FRAME_JS__ + '</script>'), []);
      return React.createElement('iframe', { ...frame, srcDoc, onLoad: connect });
    }

    function Workbench(props) {
      return window.platformDesktop?.workspace
        ? React.createElement(DesktopTab, { ...props, key: props.sessionId })
        : React.createElement('iframe', { ...frame, srcDoc: html });
    }

    return {
      inject: ['slots', 'sidebarRightTabs', 'sidebarRight'],
      apply(ctx) {
        ctx.effect(() => ctx.sidebarRightTabs.register({
          id, kind, title, keepMounted: true,
          guide: [{
            id: 'preview', order: 15, title,
            description: () => '查看代码、数据集、推理结果和评估指标',
          }],
        }));
        ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
          name: 'sidebar.right.pane.tab', key: id,
        }, Workbench));

        // In the IAM edition the user opens the additional tab from DSH's
        // native tab picker. Do not change the active pane on session switches.
        if (window.platformDesktop?.real) return;
        // The session store exists after React commits the native right sidebar.
        // Do not reopen a tab the reviewer has closed in this session.
        const visited = new Set();
        function OpenOnFirstVisit({ useSidebarMounted }) {
          const session = useSidebarMounted(value => value);
          React.useEffect(() => {
            if (session === undefined || visited.has(session)) return;
            if (ctx.sidebarRight.mounted.getSnapshot() !== session) return;
            ctx.sidebarRight.openTab(kind);
            visited.add(session);
          }, [session]);
          return null;
        }
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay', id,
          inject: () => ({ hooks: { sidebarMounted: ctx.sidebarRight.mounted } }),
        }, OpenOnFirstVisit));
      },
    };
  },
});
