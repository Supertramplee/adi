import { LlmAdapter, LlmError, resolveRetryPolicy } from '../../.platform/dsh/packages/llm/llm/lib/index.js';
import { PiAiAdapter } from '../../.platform/dsh/packages/llm/llm-pi-ai/lib/index.js';

export const inject = ['llm', 'agentDefaultModel'];
const provider = 'platform';

// Let the shipped adapter handle tools, streaming, usage and assistant replay.
// The SDK never receives the account key. Its required local credential is
// replaced at the network boundary, including removal for anonymous routes.
function nativeAdapter(route, model) {
  const profiles = PiAiAdapter.resolveProfiles({
    [provider]: {
      displayName: '配置中心', baseURL: route.baseUrl, api: 'openai-completions', models: [model],
    },
  });
  return new PiAiAdapter({
    profiles: () => profiles, auth: {}, resolveApiKey: async () => 'managed',
    async fetch(input, init) {
      const request = new Request(input, init);
      if (request.method !== 'POST' || request.url !== route.baseUrl + '/chat/completions') {
        throw new Error('模型请求目标与配置不符');
      }
      request.headers.delete('authorization');
      if (route.apiKey) request.headers.set('authorization', 'Bearer ' + route.apiKey);
      const response = await fetch(request, { redirect: 'error' });
      if (response.ok) return response;
      await response.body?.cancel();
      if (response.status === 401 && process.connected)
        process.send({ type: 'platform:model:invalid', version: route.version }, () => {});
      // SDK exceptions can surface provider error text in the conversation.
      return new Response(null, { status: response.status });
    },
  });
}

class PlatformModel extends LlmAdapter {
  constructor(resolve, lifetime) {
    super();
    this.resolve = resolve;
    this.lifetime = lifetime;
    this.catalog = { models: [] };
  }

  providerInfo() { return { id: provider, name: '配置中心' }; }
  providerRetryPolicy() { return resolveRetryPolicy({ mode: 'normal', maxRetries: 0 }, provider); }
  async listModels() { return this.catalog.models.map(({ id, name }) => ({ provider, id, name })); }

  async resolveModel(owner, id) {
    const { models, defaultModel } = this.catalog;
    // Retain the previous profile's alias for stored sessions only.
    const model = models.find(m => m.id === id) ?? (id === 'default' && models.find(m => m.id === defaultModel));
    if (owner !== provider) throw new LlmError('模型来源不可用', 'UNKNOWN_MODEL');
    return { provider, id, name: model?.name || id, inputModalities: ['text'],
      ...(model?.contextWindow ? { context: { contextWindow: model.contextWindow } } : {}) };
  }

  async prepareCall(owner, id) {
    const catalog = this.catalog;
    return { model: await this.resolveModel(owner, id), stream: options => this.stream(options, catalog) };
  }

  async *stream(options, catalog = this.catalog) {
    if (!options.sessionId) throw new LlmError('当前调用缺少会话', 'INVALID_REQUEST');
    const model = catalog.models.find(m => m.id === options.model)
      ?? (options.model === 'default' && catalog.models.find(m => m.id === catalog.defaultModel));
    if (!model || this.catalog !== catalog)
      throw new LlmError(this.catalog.message || '请在模型列表中重新选择可用模型', 'INVALID_CONFIG');
    const signal = options.signal ? AbortSignal.any([options.signal, this.lifetime]) : this.lifetime;
    const route = await this.resolve(options.sessionId, model.id, catalog.version, signal);
    signal.throwIfAborted();
    if (route.modelId !== model.id || route.version !== catalog.version)
      throw new LlmError('模型配置已更新，请重新选择', 'INVALID_CONFIG');
    yield* nativeAdapter(route, model).stream({ ...options, model: model.id, signal });
  }
}

export async function apply(ctx) {
  const lifetime = new AbortController();
  const pending = new Map();
  const initial = Promise.withResolvers();
  const adapter = new PlatformModel(resolve, lifetime.signal);
  let serial = 0;
  const close = () => { lifetime.abort(); initial.resolve(); };
  const receive = message => {
    if (message?.type === 'shutdown' || message?.type === 'platform:logout') close();
    if (lifetime.signal.aborted) return;
    if (message?.type === 'platform:model:result') pending.get(message.serial)?.(message.result);
    if (message?.type !== 'platform:model:catalog') return;
    adapter.catalog = message;
    initial.resolve();
    const current = ctx.agentDefaultModel.currentSelection();
    const { models, defaultModel } = message;
    if (current.provider === provider && models.length && !models.some(m => m.id === current.model)) {
      const model = models.find(m => m.id === defaultModel)?.id ?? models[0].id;
      void ctx.agentDefaultModel.saveSelection({ provider, model }).catch(() => {
        ctx.logger.warn('无法保存新的站点默认模型，请在模型列表中选择');
      });
    }
    ctx.emit('llm/models-updated', provider);
  };
  ctx.effect(() => {
    process.on('message', receive);
    process.on('disconnect', close);
    return () => {
      close();
      process.off('disconnect', close);
      process.off('message', receive);
    };
  });
  async function resolve(sessionId, modelId, version, signal) {
    signal.throwIfAborted();
    if (!process.connected) throw new LlmError('请重新登录', 'ACCOUNT_SIGN_IN_REQUIRED');
    const id = ++serial;
    const { promise, resolve, reject } = Promise.withResolvers();
    const abort = () => reject(signal.reason);
    const unavailable = () => reject(new LlmError('配置中心不可用，请重新加载', 'INVALID_CONFIG'));
    const timer = setTimeout(unavailable, 30000);
    pending.set(id, resolve);
    signal.addEventListener('abort', abort, { once: true });
    try {
      process.send({ type: 'platform:model:resolve', serial: id, sessionId, modelId, version }, error => {
        if (error) unavailable();
      });
      const result = await promise;
      if (!result?.ok) throw new LlmError(result?.message || '请检查模型设置', 'INVALID_CONFIG');
      return result;
    } finally {
      clearTimeout(timer);
      pending.delete(id);
      signal.removeEventListener('abort', abort);
    }
  }
  // A restarted Host requests the latest snapshot. Future changes arrive on
  // the same channel and invalidate DSH's native model menus without polling.
  if (process.connected) {
    const timer = setTimeout(initial.resolve, 5000);
    try {
      process.send({ type: 'platform:model:catalog' }, error => { if (error) initial.resolve(); });
      await initial.promise;
    } finally { clearTimeout(timer); }
  }
  if (!lifetime.signal.aborted) ctx.llm.registerAdapter([provider], adapter);
}
