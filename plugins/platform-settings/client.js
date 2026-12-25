/** Platform identity and site credentials live in one additional native settings section. */
window.__ModuleLoader__.load({
  id: '@platform/desktop-settings',
  factory(require) {
    const { createElement: h, useEffect, useRef, useState } = require('react');
    const { createSnapshotStore } = require('@deepseek-ai/dsh-client-store');
    const { Button, IconShieldOutlineMedium } = require('@deepseek-ai/dsh-client-ui-primitives');
    const ns = 'platformDesktop';
    const id = 'platform-center';
    const desktop = window.platformDesktop;
    const zh = {
      title: '配置中心', account: 'IAM 账号', demo: '演示账号', user: '当前账号', site: '站点', url: '配置中心地址',
      department: '部门', logout: '退出登录', leaving: '正在退出…', logoutFailed: '退出失败，请重试',
      reading: '正在读取账号…', failed: '无法读取当前账号', retry: '重新读取',
      route: '站点模型服务', endpoint: '服务地址', model: '默认模型', status: '配置状态',
      checking: '正在读取配置…', ready: '已就绪', unavailable: '暂时无法读取，请重新加载', reload: '重新加载',
      required: '请配置个人 API Key', changed: '请确认新的发送目标', mismatch: '请检查或更新个人 API Key',
      warning: '模型服务已变更。请核对地址和默认模型，继续原聊天会将相关历史发送至新服务。',
      accept: '确认使用此服务', accepted: '已确认新的发送目标。', denied: '无法确认目标，请核对最新配置。',
      key: '个人 API Key', saved: '已配置', optional: '未配置，可直接调用', missing: '待配置',
      unused: '无需认证，已保存的 Key 暂不使用', none: '无需 API Key', updated: '更新于',
      fill: '输入个人 API Key', replace: '输入新的 API Key 以替换', empty: '请输入个人 API Key。',
      hint: '保存后自动更新原生模型列表。仅在服务不提供列表时发送测试消息，可能产生费用。',
      testing: '正在测试…', save: '测试并保存', success: '已保存个人 API Key，模型列表已更新。',
      invalid: '未能验证并保存，请核对服务地址、网络和个人 API Key。',
      remove: '删除个人 API Key', confirm: '确认删除', cancel: '取消',
      removeHint: '删除后，此账号的其他设备也无法从配置中心获取该 Key。服务商签发的原 Key 仍然有效。',
      removed: '个人 API Key 已删除。', removeFailed: '删除失败，请核对最新配置。',
    };
    const en = {
      title: 'Configuration center', account: 'IAM account', demo: 'Demo account', user: 'Signed in as', site: 'Site',
      url: 'Configuration center URL', department: 'Department', logout: 'Sign out', leaving: 'Signing out…',
      logoutFailed: 'Could not sign out. Please try again.', reading: 'Loading account…', failed: 'Could not load account', retry: 'Retry',
      route: 'Site model service', endpoint: 'Endpoint', model: 'Default model', status: 'Configuration',
      checking: 'Loading…', ready: 'Ready', unavailable: 'Could not load configuration. Please retry.', reload: 'Reload',
      required: 'Enter your API key', changed: 'Confirm the new destination', mismatch: 'Check or update your API key',
      warning: 'Check the new endpoint and default model. Continuing a chat sends its relevant history to this service.',
      accept: 'Use this service', accepted: 'Destination confirmed.', denied: 'Check the latest configuration and try again.',
      key: 'Personal API key', saved: 'Configured', optional: 'Optional, currently empty', missing: 'Required',
      unused: 'Authentication is off. The stored key is unused.', none: 'No API key needed', updated: 'Updated',
      fill: 'Enter your API key', replace: 'Enter a replacement key', empty: 'Enter a key first.',
      hint: 'Saving updates the native model list. If listing is unsupported, a test message may incur charges.',
      testing: 'Testing…', save: 'Test and save', success: 'API key saved and model list updated.',
      invalid: 'Could not verify and save the key. Check the endpoint, network, and key.',
      remove: 'Delete personal API key', confirm: 'Delete key', cancel: 'Cancel',
      removeHint: 'All devices on this account will lose access to this key through the configuration center. The provider key remains valid.',
      removed: 'Personal API key deleted.', removeFailed: 'Could not delete the key. Check the latest configuration.',
    };

    const card = {
      margin: 0, padding: '0 16px', borderRadius: 'var(--dsw-radius-xl)',
      border: '0.5px solid var(--dsw-alias-settings-card-stroke)',
      background: 'var(--dsw-alias-settings-card-fill)',
    };
    const note = { color: 'var(--dsw-alias-label-secondary)', fontSize: 13, lineHeight: '20px' };
    const actions = { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginTop: 12 };
    const heading = { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 10 };
    const subtitle = { margin: 0, fontSize: 13, lineHeight: '22px', fontWeight: 500 };

    function Details({ rows }) {
      return h('dl', { style: card }, rows.map(([label, value], i) =>
        h('div', { key: label, style: {
          display: 'flex', gap: 20, justifyContent: 'space-between', fontSize: 14, lineHeight: '22px',
          padding: '14px 0', borderTop: i ? '0.5px solid var(--dsw-alias-border-l2)' : undefined,
        } }, h('dt', { style: { flexShrink: 0 } }, label),
        h('dd', { style: { ...note, margin: 0, overflowWrap: 'anywhere', textAlign: 'right' } }, value))));
    }

    function Account({ t, read, logout, real }) {
      const [account, setAccount] = useState();
      const [attempt, setAttempt] = useState(0);
      const [exit, setExit] = useState('logout');
      useEffect(() => {
        let current = true;
        setAccount(undefined);
        read().then(value => { if (current) setAccount(value); }, () => { if (current) setAccount(null); });
        return () => { current = false; };
      }, [read, attempt]);
      return h('section', null,
        h('div', { style: heading }, h('h3', { style: subtitle }, t(real ? 'account' : 'demo')),
          h(Button, { variant: 'outline', size: 'sm', disabled: exit === 'leaving', onClick() {
            setExit('leaving');
            logout().catch(() => setExit('logoutFailed'));
          } }, t(exit === 'leaving' ? 'leaving' : 'logout'))),
        exit === 'logoutFailed' && h('p', { role: 'alert' }, t('logoutFailed')),
        account === undefined && h('p', { style: note }, t('reading')),
        account === null && h('p', { role: 'alert' }, t('failed'), ' ',
          h(Button, { variant: 'outline', size: 'sm', onClick: () => setAttempt(n => n + 1) }, t('retry'))),
        account && h(Details, { rows: [
          [t('user'), account.name || account.userId],
          ...(account.department ? [[t('department'), account.department]] : []),
          [t('site'), account.siteName || account.siteId],
          ...(account.centerUrl ? [[t('url'), account.centerUrl]] : []),
        ] }));
    }

    function statusOf(info) {
      if (!info) return 'unavailable';
      if (info.needsConfirmation) return 'changed';
      if (info.ready) return 'ready';
      if (info.authMode === 'required' && !info.configured) return 'required';
      if (info.configured) return 'mismatch';
      return 'unavailable';
    }

    function keyStatus(info) {
      if (info.authMode === 'none') return info.configured ? 'unused' : 'none';
      if (info.configured) return 'saved';
      return info.authMode === 'optional' ? 'optional' : 'missing';
    }

    function SiteModel({ t, useModel, refresh, saveKey, clearKey, acceptModel }) {
      const { info, loading } = useModel(value => value);
      const field = useRef(null);
      const [pending, setPending] = useState('');
      const [confirm, setConfirm] = useState(null);
      const [message, setMessage] = useState('');
      useEffect(() => { void refresh(); }, [refresh]);
      const busy = !!pending || loading;
      const run = async (action, invoke, done, failed) => {
        if (busy) return;
        setPending(action);
        setMessage('');
        setConfirm(null);
        try {
          await invoke();
          setMessage(done);
        } catch {
          // Never show a raw error from testing a secret, including transport errors.
          setMessage(failed);
          await refresh();
        } finally {
          setPending('');
        }
      };
      const status = loading ? 'checking' : statusOf(info);
      const rows = info ? [[t('endpoint'), info.baseUrl], [t('model'), info.modelId]] : [];
      rows.push([t('status'), t(status)]);
      return h('section', null,
        h('div', { style: heading }, h('h3', { style: subtitle }, t('route')),
          h(Button, { variant: 'outline', size: 'sm', disabled: busy, onClick() {
            setMessage('');
            setConfirm(null);
            void refresh();
          } }, t('reload'))),
        h(Details, { rows }),
        info?.needsConfirmation && h('div', { role: 'alert', style: { ...card, marginTop: 16, padding: 16 } },
          h('p', { style: { ...note, marginTop: 0 } }, t('warning')),
          h(Button, { variant: 'primary', size: 'sm', disabled: busy, onClick: () => run('accept',
            () => acceptModel(info.version), 'accepted', 'denied') }, t('accept'))),
        info && h('section', { style: { marginTop: 28 } },
          h('h3', { style: { ...subtitle, marginBottom: 10 } }, t('key')),
          h('div', { style: { ...card, padding: 16 } },
            h('div', { style: { ...note, display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 } },
              h('span', null, t(keyStatus(info))),
              info.configured && info.updatedAt && h('span', null, t('updated'), ' ', new Date(info.updatedAt).toLocaleString())),
            info.authMode !== 'none' && !info.needsConfirmation && h('form', {
              autoComplete: 'off', onSubmit(event) {
                event.preventDefault();
                if (busy || !field.current) return;
                const candidate = field.current.value.trim();
                field.current.value = '';
                if (!candidate) { setMessage('empty'); return; }
                void run('save', () => saveKey(candidate, info.version), 'success', 'invalid');
              },
            },
            h('input', {
              key: info.version, ref: field, 'aria-label': t('key'), type: 'password', required: true,
              autoComplete: 'new-password', autoCorrect: 'off', spellCheck: false, disabled: busy,
              placeholder: t(info.configured ? 'replace' : 'fill'),
              style: { boxSizing: 'border-box', width: '100%', marginTop: 12, padding: '9px 11px',
                color: 'inherit', font: 'inherit', background: 'transparent', borderRadius: 8,
                border: '1px solid var(--dsw-alias-border-l2)' },
            }),
            h('p', { style: note }, t('hint')),
            h(Button, { type: 'submit', variant: 'primary', disabled: busy }, t(pending === 'save' ? 'testing' : 'save'))),
            info.configured && h('div', { style: actions }, confirm !== info.version
              ? h(Button, { size: 'sm', variant: 'outline', disabled: busy, onClick: () => { setConfirm(info.version); setMessage(''); } }, t('remove'))
              : h('div', null,
                h('p', { style: note }, t('removeHint')),
                h(Button, { size: 'sm', variant: 'outline', disabled: busy, onClick: () => run('clear',
                  () => clearKey(info.version), 'removed', 'removeFailed') }, t('confirm')),
                h(Button, { size: 'sm', disabled: busy, onClick: () => setConfirm(null) }, t('cancel')))))),
        message && h('p', { style: note, role: 'status' }, t(message)));
    }

    function Center(props) {
      return h('div', { style: { padding: '8px 0', color: 'var(--dsw-alias-label-primary)', display: 'grid', gap: 28 } },
        h('h2', { style: { margin: '0 0 -4px', fontSize: 18, lineHeight: '28px', fontWeight: 500 } }, props.t('title')),
        h(Account, { t: props.t, read: props.read, logout: props.logout, real: props.real }),
        props.real && h(SiteModel, props));
    }

    function CenterIcon({ size }) {
      return h(IconShieldOutlineMedium, { size });
    }

    function Brand() {
      return h('span', { style: { letterSpacing: 0, fontSize: 15, whiteSpace: 'nowrap' } }, 'Platform Desktop');
    }

    // A change pushed by Main supersedes an earlier read. DSH owns model
    // selection. This page never gates input or rewrites the catalog.
    function modelControls(ctx) {
      const model = createSnapshotStore({ loading: true });
      let generation = 0;
      ctx.effect(() => {
        const stop = desktop.onModelChange(info => {
          ++generation;
          model.set({ info, loading: false });
        });
        return () => { ++generation; stop(); };
      });
      async function update(request) {
        const token = ++generation;
        const info = await request();
        if (token === generation) model.set({ info, loading: false });
      }
      return {
        hooks: { model },
        refresh() {
          model.set({ ...model.getSnapshot(), loading: true });
          return update(() => desktop.model().catch(() => undefined));
        },
        saveKey: (key, version) => update(() => desktop.saveKey(key, version)),
        clearKey: version => update(() => desktop.clearKey(version)),
        acceptModel: version => update(() => desktop.acceptModel(version)),
      };
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(ns, { zh, en }));
        const t = ctx.locale.bind(ns);
        const real = desktop?.real === true;
        const injected = {
          real, read: () => desktop.account(), logout: () => desktop.logout(),
          ...(real ? modelControls(ctx) : {}),
        };
        ctx.slots.inject('sidebar.brand.name', () => ctx.slots.register({
          name: 'sidebar.brand.name', priority: -1,
        }, Brand));
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section', id, order: 15, locale: ns, label: () => t('title'), inject: () => injected,
        }, Center));
        ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
          name: 'settings.section.icon', id,
        }, CenterIcon));
      },
    };
  },
});
