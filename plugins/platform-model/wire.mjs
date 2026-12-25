// Shared by the desktop's explicit connection test and the DSH Host. This
// module has no dependency on the local DSH build or provider SDK defaults.
export class ModelError extends Error {
  constructor(message, code, status) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

function endpoint({ baseUrl, modelId, apiKey }, path = 'chat/completions') {
  const url = URL.parse(baseUrl);
  const loopback = url && ['127.0.0.1', '[::1]'].includes(url.hostname);
  if (!url || !(url.protocol === 'https:' || (loopback && url.protocol === 'http:')) ||
      url.username || url.password || url.search || url.hash || typeof modelId !== 'string' || !modelId.trim())
    throw new ModelError('请检查配置中心的模型地址与模型 ID', 'INVALID_CONFIG');
  // The center decides whether an empty key is explicitly allowed. A missing
  // field is never an instruction to try an unauthenticated request.
  if (typeof apiKey !== 'string' || !/^[!-~]*$/.test(apiKey))
    throw new ModelError('请检查个人 API Key', 'INVALID_CREDENTIAL');
  url.pathname = url.pathname.replace(/\/+$/, '') + '/' + path;
  return url;
}

function rejected(status) {
  switch (status) {
    case 401: return new ModelError('模型认证失败，请检查个人 API Key', 'AUTH', status);
    case 403: return new ModelError('无权调用此模型，请检查个人 API Key 或模型权限', 'AUTH', status);
    case 429: return new ModelError('模型服务已限流，请稍后重试', 'RATE_LIMIT', status);
    default: return new ModelError('模型调用失败，HTTP ' + status, 'HTTP_' + status, status);
  }
}

function invalid() {
  return new ModelError('模型返回了无效的流式响应', 'INVALID_RESPONSE');
}

// Parse SSE independently of network chunk boundaries, including split UTF-8
// characters and CRLF. Never forward raw response/error bodies to diagnostics.
async function* events(body) {
  let buffer = '';
  for await (const part of body.pipeThrough(new TextDecoderStream())) {
    buffer += part;
    for (;;) {
      const boundary = /\r?\n\r?\n/.exec(buffer);
      if (!boundary) break;
      const event = buffer.slice(0, boundary.index);
      buffer = buffer.slice(boundary.index + boundary[0].length);
      const data = event.split(/\r?\n/).filter(line => line.startsWith('data:'))
        .map(line => line.slice(5).trimStart()).join('\n');
      if (!data) continue;
      if (data.trim() === '[DONE]') return;
      let payload;
      try { payload = JSON.parse(data); } catch { throw invalid(); }
      if (payload?.error || !Array.isArray(payload?.choices)) throw invalid();
      yield payload;
    }
    if (buffer.length > 1024 * 1024) throw invalid();
  }
  throw new ModelError('模型响应中断，请检查服务连接', 'STREAM_CLOSED');
}

export async function* chatStream(route, input, signal, headers = {}) {
  const url = endpoint(route);
  const timeout = AbortSignal.timeout(180000);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  try {
    const response = await fetch(url, {
      method: 'POST', redirect: 'error', signal: combined,
      headers: {
        ...headers, 'content-type': 'application/json', accept: 'text/event-stream',
        ...(route.apiKey ? { authorization: 'Bearer ' + route.apiKey } : {}),
      },
      body: JSON.stringify({
        model: route.modelId, messages: input.messages, stream: true,
        stream_options: { include_usage: true },
        max_tokens: input.maxTokens, temperature: input.temperature, stop: input.stop,
        ...(input.probe && /^qwen/i.test(route.modelId) ? { chat_template_kwargs: { enable_thinking: false } } : {}),
      }),
    });
    if (!response.ok || !response.body || !response.headers.get('content-type')?.startsWith('text/event-stream')) {
      await response.body?.cancel().catch(() => {});
      throw response.ok ? invalid() : rejected(response.status);
    }
    let visible = false;
    let finish;
    for await (const { choices, usage } of events(response.body)) {
      const choice = choices[0];
      if (choice) {
        const delta = choice.delta ?? {};
        if (delta.tool_calls || delta.function_call || finish) throw invalid();
        const reasoning = delta.reasoning_content ?? delta.reasoning;
        if (reasoning != null && typeof reasoning !== 'string') throw invalid();
        if (delta.content != null && typeof delta.content !== 'string') throw invalid();
        if (reasoning) yield { type: 'reasoning', text: reasoning };
        if (delta.content) {
          visible ||= !!delta.content.trim();
          yield { type: 'text', text: delta.content };
        }
        if (choice.finish_reason) {
          if (!['stop', 'length'].includes(choice.finish_reason)) throw invalid();
          finish = choice.finish_reason === 'length' ? 'max-tokens' : 'stop';
        }
      }
      if (usage && [usage.prompt_tokens, usage.completion_tokens].every(x => Number.isSafeInteger(x) && x >= 0)) {
        yield { type: 'usage', usage: { inputTokens: usage.prompt_tokens, outputTokens: usage.completion_tokens } };
      }
    }
    if (!finish) throw invalid();
    if (!visible) throw new ModelError('模型未返回正文', 'EMPTY_RESPONSE');
    yield { type: 'finish', reason: { kind: finish } };
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof ModelError) throw error;
    if (timeout.aborted) throw new ModelError('模型服务响应超时', 'TIMEOUT');
    throw new ModelError('无法连接模型服务，请检查网络和模型地址', 'TRANSPORT');
  }
}

export async function testModel(route, signal) {
  const prompt = { role: 'user', content: '接口测试。仅回复 OK' };
  const timeout = AbortSignal.timeout(30000);
  const check = signal ? AbortSignal.any([timeout, signal]) : timeout;
  try {
    for await (const _ of chatStream(route, { messages: [prompt], maxTokens: 128, probe: true }, check)) {
      // Require a complete response and discard all model-generated output.
    }
    return true;
  } catch (error) {
    if (timeout.aborted) throw new ModelError('模型连接测试超时', 'TIMEOUT');
    throw error;
  }
}

// Discover only at the approved endpoint. Never follow a redirect with the
// personal credential, or pass through arbitrary provider metadata to the UI.
export async function listModels(route, signal, verify = false) {
  const url = endpoint(route, 'models');
  const timeout = AbortSignal.timeout(8000);
  const res = await fetch(url, {
    redirect: 'error', signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    headers: { accept: 'application/json', ...(route.apiKey ? { authorization: 'Bearer ' + route.apiKey } : {}) },
  });
  if (!res.ok) {
    await res.body?.cancel();
    // Some compatible endpoints only expose chat/completions.
    if (res.status === 404 || res.status === 405) {
      if (verify) await testModel(route, signal);
      return [{ id: route.modelId, name: route.modelId }];
    }
    throw rejected(res.status);
  }
  let text = '';
  for await (const chunk of res.body.pipeThrough(new TextDecoderStream())) {
    text += chunk;
    if (text.length > 2 * 1024 * 1024) throw invalid();
  }
  let data;
  try { data = JSON.parse(text)?.data; } catch { throw invalid(); }
  if (!Array.isArray(data)) throw invalid();
  const models = new Map();
  for (const row of data) {
    const id = row?.id;
    if (typeof id !== 'string' || !/^[a-zA-Z0-9_.:/-]{1,200}$/.test(id) || models.has(id)) continue;
    const length = row.max_model_len ?? row.context_length ?? row.context_window;
    models.set(id, { id, name: id, ...(Number.isSafeInteger(length) && length > 0 ? { contextWindow: length } : {}) });
  }
  if (!models.size) throw new ModelError('当前账号没有可用模型', 'EMPTY_CATALOG');
  return [...models.values()];
}
