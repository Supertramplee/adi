import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { test } from 'node:test';
import { chatStream, testModel } from '../plugins/platform-model/wire.mjs';
import { profilePatch } from '../scripts/profile.mjs';

async function localModel(t, respond) {
  const server = createServer(respond);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  return { baseUrl: 'http://127.0.0.1:' + server.address().port + '/v1/', modelId: 'test', apiKey: '' };
}

function event(delta, finish = null) {
  return 'data: ' + JSON.stringify({ choices: [{ delta, finish_reason: finish }] }) + '\r\n\r\n';
}

test('IAM profile keeps native DSH models, settings and tools while demo remains mock-only', () => {
  const managed = profilePatch({ real: true, defaultModel: 'Qwen3.8-27B' });
  assert.match(managed, /provider: platform\n    model: "Qwen3.8-27B"/);
  assert.doesNotMatch(managed, /id: (?:ui-|llm-|credentials|preset-|permission|plugin-manager|terminal-controller)/);
  assert.match(managed, /id: platform-model/);
  assert.doesNotMatch(managed, /llm-mock|apiKey|baseUrl/);
  const demo = profilePatch();
  assert.doesNotMatch(demo, /platform-model/);
  assert.match(demo, /provider: mock/);
});

test('keyless route omits Authorization and a personal key is applied to that call only', async t => {
  const requests = [];
  const route = await localModel(t, async (req, res) => {
    let body = '';
    for await (const bytes of req) body += bytes;
    requests.push({ path: req.url, auth: req.headers.authorization, body: JSON.parse(body) });
    res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8' });
    const bytes = Buffer.from(event({ reasoning_content: '思考' }) + event({ content: '中文' }) +
      event({}, 'stop') + 'data: [DONE]\r\n\r\n');
    const split = bytes.indexOf('中文') + 1;
    res.write(bytes.subarray(0, split));
    setImmediate(() => res.end(bytes.subarray(split)));
  });
  const personal = randomUUID();
  const input = { messages: [{ role: 'user', content: '你好' }] };
  const chunks = await Array.fromAsync(chatStream(route, input));
  assert.deepEqual(chunks, [
    { type: 'reasoning', text: '思考' }, { type: 'text', text: '中文' },
    { type: 'finish', reason: { kind: 'stop' } },
  ]);
  assert.ok(await testModel({ ...route, apiKey: personal }));
  assert.ok(await testModel(route));
  assert.deepEqual(requests.map(req => req.auth), [undefined, 'Bearer ' + personal, undefined]);
  for (const { path, body } of requests) {
    assert.equal(path, '/v1/chat/completions');
    assert.equal(body.model, 'test');
    assert.equal(body.stream, true);
    assert.ok(!JSON.stringify(body).includes(personal));
  }
  assert.deepEqual(requests[0].body.messages, input.messages);
  assert.deepEqual(requests[1].body.messages, [{ role: 'user', content: '接口测试。仅回复 OK' }]);
});

test('missing key, redirection, authentication rejection and truncated streams fail safely', async t => {
  let calls = 0;
  const key = randomUUID();
  const route = await localModel(t, (req, res) => {
    calls++;
    if (calls === 1) return res.writeHead(307, { location: '/other' }).end();
    if (calls === 2) return res.writeHead(401).end(key);
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end(event({ content: 'incomplete' }));
  });
  await assert.rejects(testModel({ ...route, apiKey: undefined }), { code: 'INVALID_CREDENTIAL' });
  assert.equal(calls, 0);
  await assert.rejects(testModel(route), { code: 'TRANSPORT' });
  assert.equal(calls, 1);
  await assert.rejects(testModel({ ...route, apiKey: key }), e =>
    e.code === 'AUTH' && e.status === 401 && !String(e).includes(key) && !JSON.stringify(e).includes(key));
  await assert.rejects(testModel(route), { code: 'STREAM_CLOSED' });
});

test('stop generation aborts the in-flight response', { timeout: 2000 }, async t => {
  const closed = Promise.withResolvers();
  const route = await localModel(t, (req, res) => {
    res.once('close', closed.resolve);
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(event({ content: 'partial' }));
  });
  const controller = new AbortController();
  const stream = chatStream(route, { messages: [] }, controller.signal);
  assert.equal((await stream.next()).value.text, 'partial');
  controller.abort();
  await assert.rejects(stream.next(), { name: 'AbortError' });
  await closed.promise;
});
