import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createA2AServer, runIsolatedNodeProcess } from './agent.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function startServer(t, options = {}) {
  const server = createA2AServer(options);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const cardResponse = await fetch(`${base}/.well-known/agent-card.json`);
  assert.equal(cardResponse.status, 200);
  const card = await cardResponse.json();
  assert.equal(card.supportedInterfaces[0].protocolBinding, 'JSONRPC');
  assert.equal(card.supportedInterfaces[0].protocolVersion, '1.0');
  assert.equal(card.version, '0.2.0', 'agent software version is distinct from A2A protocol version');
  assert.equal(card.supportedInterfaces[0].url, `${base}/a2a`);
  assert.equal(card.capabilities.streaming, false);
  assert.equal(card.capabilities.pushNotifications, false);
  const firstSessionResponse = await fetch(`${base}/session`, { method: 'POST' });
  const firstSession = await firstSessionResponse.json();
  const foreignOriginResponse = await fetch(`${base}/session`, {
    method: 'POST', headers: { origin: 'https://untrusted.example' },
  });
  assert.equal(foreignOriginResponse.status, 403);
  return { base, card, firstSession };
}

async function rpc(base, { token, version = '1.0', method, params, id = 1 } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (version !== null) headers['A2A-Version'] = version;
  if (token) headers.authorization = `Bearer ${token}`;
  const response = await fetch(`${base}/a2a`, {
    method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
  });
  return { status: response.status, body: await response.json() };
}

test('local HTTP screen and A2A v1.0 multi-turn flow preserve one caller-owned Task', async (t) => {
  const { base, card, firstSession } = await startServer(t);
  assert.ok(firstSession.token);
  const home = await fetch(`${base}/`);
  assert.equal(home.status, 200);
  assert.match(await home.text(), /에이전트 명함/);
  assert.match(await (await fetch(`${base}/app.js`)).text(), /message\.taskId = task\.id/);
  assert.equal(card.skills[0].name, '로컬 자동 테스트 실행');
  assert.deepEqual(card.securityRequirements, [{ localSession: [] }]);

  const missingVersion = await rpc(base, { token: firstSession.token, version: null, method: 'GetTask', params: { id: 'unavailable' }, id: 2 });
  assert.equal(missingVersion.body.error.code, -32009);
  assert.equal(missingVersion.body.id, 2);
  const oldVersion = await rpc(base, { token: firstSession.token, version: '0.3', method: 'GetTask', params: { id: 'unavailable' }, id: 3 });
  assert.equal(oldVersion.body.error.code, -32009);
  const patchVersion = await rpc(base, { token: firstSession.token, version: '1.0.0', method: 'GetTask', params: { id: 'unavailable' }, id: 4 });
  assert.equal(patchVersion.body.error.code, -32009);
  const noAuth = await rpc(base, { token: null, method: 'GetTask', params: { id: 'unavailable' }, id: 5 });
  assert.equal(noAuth.status, 401);
  assert.equal(noAuth.body.error.code, -32010);
  const wrongContentTypeResponse = await fetch(`${base}/a2a`, {
    method: 'POST', headers: { 'A2A-Version': '1.0', authorization: `Bearer ${firstSession.token}`, 'content-type': 'text/plain' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 6, method: 'GetTask', params: { id: 'unavailable' } }),
  });
  assert.equal((await wrongContentTypeResponse.json()).error.code, -32005);

  const unsupported = await rpc(base, { token: firstSession.token, method: 'SendStreamingMessage', params: {} });
  assert.equal(unsupported.body.error.code, -32004);
  const unknownMethod = await rpc(base, { token: firstSession.token, method: 'NotAnA2AMethod', params: {} });
  assert.equal(unknownMethod.body.error.code, -32601);
  const unsupportedConfigField = await rpc(base, { token: firstSession.token, method: 'SendMessage', params: {
    message: { messageId: 'm-config', role: 'ROLE_USER', parts: [{ text: '여정 테스트' }] },
    configuration: { customUnsupportedOption: true },
  } });
  assert.equal(unsupportedConfigField.body.error.code, -32602);
  const badConfig = await rpc(base, { token: firstSession.token, method: 'SendMessage', params: {
    message: { messageId: 'm-invalid', role: 'ROLE_USER', parts: [{ text: '여정 테스트' }] },
    configuration: { returnImmediately: true },
  } });
  assert.equal(badConfig.body.error.code, -32004);

  const secondSessionResponse = await fetch(`${base}/session`, { method: 'POST' });
  const secondSession = await secondSessionResponse.json();
  assert.notEqual(firstSession.token, secondSession.token);

  const pendingResult = await rpc(base, { token: firstSession.token, method: 'SendMessage', params: {
    message: { messageId: 'request-1', role: 'ROLE_USER', parts: [{ text: '이번 변경을 확인해줘.' }] },
    configuration: { historyLength: 20, returnImmediately: false },
  } });
  assert.equal(pendingResult.body.jsonrpc, '2.0');
  const pending = pendingResult.body.result.task;
  assert.equal(pending.status.state, 'TASK_STATE_INPUT_REQUIRED');
  assert.equal(pending.history.at(-1).role, 'ROLE_AGENT');
  assert.match(pending.history.at(-1).parts[0].text, /이 작업에 답변/);

  const otherCallerRead = await rpc(base, { token: secondSession.token, method: 'GetTask', params: { id: pending.id }, id: 7 });
  assert.equal(otherCallerRead.body.error.code, -32001);
  const otherCallerReply = await rpc(base, { token: secondSession.token, method: 'SendMessage', params: {
    message: { messageId: 'foreign-reply', role: 'ROLE_USER', taskId: pending.id, contextId: pending.contextId, parts: [{ text: '여정 테스트 실행' }] },
  }, id: 8 });
  assert.equal(otherCallerReply.body.error.code, -32001);

  const completedResult = await rpc(base, { token: firstSession.token, method: 'SendMessage', params: {
    message: { messageId: 'request-2', role: 'ROLE_USER', taskId: pending.id, contextId: pending.contextId, parts: [{ text: '여정 테스트를 실행해줘.' }] },
    configuration: { historyLength: 20, returnImmediately: false },
  }, id: 9 });
  const completed = completedResult.body.result.task;
  assert.equal(completed.id, pending.id);
  assert.equal(completed.status.state, 'TASK_STATE_COMPLETED');
  assert.match(completed.status.message.parts[0].text, /모두 통과했습니다/);
  assert.equal(completed.artifacts[0].name, 'qa-run-result.md');
  assert.match(completed.artifacts[0].parts[0].text, /- 테스트: 16개/);
  assert.match(completed.artifacts[0].parts[0].text, /AI 모델 검토 아님/);
  assert.equal(completed.history.filter((message) => message.role === 'ROLE_AGENT').length, 1);
  assert.equal(completed.history.length, 3);

  const readBack = await rpc(base, { token: firstSession.token, method: 'GetTask', params: { id: pending.id, historyLength: 20 }, id: 10 });
  assert.equal(readBack.body.result.id, pending.id);
  assert.equal(readBack.body.result.artifacts[0].artifactId, completed.artifacts[0].artifactId);
  const wrongCallerCanStillNotRead = await rpc(base, { token: secondSession.token, method: 'GetTask', params: { id: pending.id }, id: 11 });
  assert.equal(wrongCallerCanStillNotRead.body.error.code, -32001);
});

test('격리 runner에서 실제 test assertion 실패는 completed findings로 기록된다', async (t) => {
  const { base, firstSession } = await startServer(t, {
    executeTests: () => runIsolatedNodeProcess({
      args: ['--test', 'a2a/test-fixtures/intentional-failure.fixture.mjs'], cwd: root,
    }),
  });
  const response = await rpc(base, { token: firstSession.token, method: 'SendMessage', params: {
    message: { messageId: 'finding-request', role: 'ROLE_USER', parts: [{ text: '여정 테스트' }] },
  } });
  const task = response.body.result.task;
  assert.equal(task.status.state, 'TASK_STATE_COMPLETED');
  assert.match(task.status.message.parts[0].text, /실패 항목 1개를 발견/);
  assert.equal(task.artifacts[0].name, 'qa-findings.md');
  assert.match(task.artifacts[0].parts[0].text, /- 테스트: 1개/);
  assert.match(task.artifacts[0].parts[0].text, /- 통과: 0개/);
  assert.match(task.artifacts[0].parts[0].text, /- 실패: 1개/);
});

test('실제 spawn 시작 실패는 FAILED와 execution-error Artifact로 기록된다', async (t) => {
  const { base, firstSession } = await startServer(t, {
    executeTests: () => runIsolatedNodeProcess({
      executable: path.join(tmpdir(), `a2a-spawn-missing-${randomUUID()}`), args: [], cwd: root,
    }),
  });
  const response = await rpc(base, { token: firstSession.token, method: 'SendMessage', params: {
    message: { messageId: 'spawn-failure-request', role: 'ROLE_USER', parts: [{ text: '여정 테스트' }] },
  } });
  const task = response.body.result.task;
  assert.equal(task.status.state, 'TASK_STATE_FAILED');
  assert.match(task.status.message.parts[0].text, /프로세스를 시작하지 못했습니다/);
  assert.equal(task.artifacts[0].name, 'qa-execution-error.md');
  assert.match(task.artifacts[0].parts[0].text, /spawn_error/);
  assert.match(task.artifacts[0].parts[0].text, /제품 결함 발견 여부는 판정하지 않았습니다/);
});

test('격리 runner 시간 초과는 프로세스를 종료하고 FAILED Artifact로 기록된다', async (t) => {
  const { base, firstSession } = await startServer(t, {
    executeTests: () => runIsolatedNodeProcess({
      args: ['a2a/test-fixtures/timeout.fixture.mjs'], cwd: root, timeoutMs: 500,
    }),
  });
  const response = await rpc(base, { token: firstSession.token, method: 'SendMessage', params: {
    message: { messageId: 'timeout-request', role: 'ROLE_USER', parts: [{ text: '여정 테스트' }] },
  } });
  const task = response.body.result.task;
  assert.equal(task.status.state, 'TASK_STATE_FAILED');
  assert.match(task.status.message.parts[0].text, /제한 시간/);
  assert.equal(task.artifacts[0].name, 'qa-execution-error.md');
  assert.match(task.artifacts[0].parts[0].text, /timeout/);
  assert.match(task.artifacts[0].parts[0].text, /실행 실패/);
});
