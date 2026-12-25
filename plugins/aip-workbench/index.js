// Only the source-built desktop attaches this private IPC channel. No network route.
import { handleWorkspace } from './workspace.mjs';

export const inject = ['workspaceRegistry'];

export async function dispatch(registry, identity, sessionId, request) {
  const resolve = () => registry.list().filter(ws => ws.sessionIds.includes(sessionId));
  const matches = resolve();
  const root = matches[0]?.path;
  if (!root || matches.length !== 1) {
    return { ok: false, code: 'MISSING', message: '请在左侧打开本地项目后重试' };
  }
  const isCurrent = () => {
    const current = resolve();
    return identity.isCurrent() && current.length === 1 && current[0].path === root;
  };
  return handleWorkspace({ ...identity, sessionId, root, isCurrent }, request);
}

export function apply(ctx) {
  const { DSH_PLATFORM_USER: userId, DSH_HOME: home } = process.env;
  if (!home || !process.send || !['engineer', 'guest'].includes(userId)) return;
  ctx.effect(() => {
    let active = true;
    const identity = { userId, siteId: 'demo-site', home, isCurrent: () => active && process.connected };
    const receive = async msg => {
      if (msg?.type === 'platform:logout' || msg?.type === 'shutdown') active = false;
      if (!active || msg?.type !== 'platform:request' || !Number.isSafeInteger(msg.serial)) return;
      let result;
      try {
        result = await dispatch(ctx.workspaceRegistry, identity, msg.sessionId, msg.request);
      } catch {
        result = { ok: false, code: 'UNAVAILABLE', message: '工作区暂不可用，请重试' };
      }
      if (active && process.connected) {
        process.send({ type: 'platform:result', serial: msg.serial, result }, () => {});
      }
    };
    process.on('message', receive);
    return () => {
      active = false;
      process.off('message', receive);
    };
  });
}
