import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TASK_TTL_MS = 30 * 60 * 1000;
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const MAX_BODY_BYTES = 1_000_000;
const A2A_VERSION = '1.0';
const ROUTES = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/app.css', ['app.css', 'text/css; charset=utf-8']],
  ['/status.css', ['status.css', 'text/css; charset=utf-8']],
]);
const KNOWN_UNSUPPORTED = new Map([
  ['SendStreamingMessage', -32004], ['SubscribeToTask', -32004], ['CancelTask', -32004],
  ['ListTasks', -32004], ['GetExtendedAgentCard', -32004],
  ['CreateTaskPushNotificationConfig', -32003], ['GetTaskPushNotificationConfig', -32003],
  ['ListTaskPushNotificationConfigs', -32003], ['DeleteTaskPushNotificationConfig', -32003],
]);

function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

function makeRpcError(id, code, message, data) {
  const error = { code, message };
  if (data !== undefined) error.data = data;
  return { jsonrpc: '2.0', id: id ?? null, error };
}

function responseJson(res, status, payload, headers = {}) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    ...headers,
  });
  res.end(JSON.stringify(payload));
}

function taskWire(task, historyLength) {
  const result = { id: task.id, contextId: task.contextId, status: task.status };
  if (task.artifacts.length) result.artifacts = task.artifacts;
  if (historyLength === 0) result.history = [];
  else if (Number.isInteger(historyLength) && historyLength > 0) result.history = task.history.slice(-historyLength);
  else result.history = task.history;
  return result;
}

function agentMessage(task, text) {
  return {
    messageId: randomUUID(), role: 'ROLE_AGENT', taskId: task.id, contextId: task.contextId,
    parts: [{ text }],
  };
}

function textFromMessage(message) {
  return message.parts.map((part) => part.text).join('\n').trim();
}

function parseTapSummary(output) {
  const match = output.match(/^# tests (\d+)\s*\r?\n# suites \d+\s*\r?\n# pass (\d+)\s*\r?\n# fail (\d+)/m);
  if (!match) return null;
  return { total: Number(match[1]), passed: Number(match[2]), failed: Number(match[3]) };
}

export function runIsolatedNodeProcess({ executable = process.execPath, args, cwd = ROOT, timeoutMs = 120_000 } = {}) {
  return new Promise((resolve) => {
    let stdout = '';
    let timedOut = false;
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };
    let child;
    try {
      child = spawn(executable, args, {
        cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'],
        env: { PATH: process.env.PATH || '', HOME: process.env.HOME || '', NODE_OPTIONS: '' },
      });
    } catch {
      resolve({ kind: 'execution_error', reason: 'spawn_error' });
      return;
    }
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      if (stdout.length < 512_000) stdout += chunk.slice(0, 512_000 - stdout.length);
    });
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGTERM');
      setTimeout(() => { if (child.exitCode === null) child.kill('SIGKILL'); }, 1000).unref();
    }, timeoutMs);
    child.once('error', () => finish({ kind: 'execution_error', reason: 'spawn_error' }));
    child.once('close', (code) => {
      if (timedOut) return finish({ kind: 'execution_error', reason: 'timeout' });
      const summary = parseTapSummary(stdout);
      if (!summary) return finish({ kind: 'execution_error', reason: 'runner_no_summary' });
      if (code === 0 && summary.failed === 0) return finish({ kind: 'passed', summary });
      if (code !== 0 && summary.failed > 0) return finish({ kind: 'findings', summary });
      finish({ kind: 'execution_error', reason: 'runner_exit', exitCode: code });
    });
  });
}

export function runJourneyTests({ timeoutMs = 120_000 } = {}) {
  return runIsolatedNodeProcess({
    args: ['--test', 'test/journey.test.mjs', 'test/npc.test.mjs'],
    cwd: path.join(ROOT, 'online-game'), timeoutMs,
  });
}

function makeArtifact(name, text) {
  return { artifactId: randomUUID(), name, parts: [{ text }] };
}

function completeTask(task, result) {
  if (result.kind === 'execution_error') {
    const reasonText = {
      spawn_error: '테스트 프로세스를 시작하지 못했습니다.',
      timeout: '테스트 프로세스가 제한 시간 안에 끝나지 않았습니다.',
      runner_no_summary: '테스트 실행기가 결과 요약을 만들지 못해 실행 결과를 검증할 수 없습니다.',
      runner_exit: `테스트 실행기가 예상하지 못한 종료 코드 ${result.exitCode}로 끝났습니다.`,
      executor_error: '테스트 실행기에서 예외가 발생했습니다.',
      invalid_runner_result: '테스트 실행기가 형식이 맞지 않는 결과를 반환했습니다.',
    }[result.reason] || '테스트 실행 중 시스템 장애가 발생했습니다.';
    task.status = { state: 'TASK_STATE_FAILED', message: agentMessage(task, `자동 테스트 실행 장애: ${reasonText}`), timestamp: new Date().toISOString() };
    task.artifacts = [makeArtifact('qa-execution-error.md', [
      '# 자동 테스트 실행 장애', '', `- 상태: 실행 실패 (${result.reason})`, `- 설명: ${reasonText}`,
      '- 결함 판정: 테스트를 정상 실행해 결과를 얻지 못했으므로 제품 결함 발견 여부는 판정하지 않았습니다.',
    ].join('\n'))];
    return;
  }

  const { total, passed, failed } = result.summary;
  if (result.kind === 'findings') {
    task.status = { state: 'TASK_STATE_COMPLETED', message: agentMessage(task, `자동 테스트 실행은 완료됐으며 실패 항목 ${failed}개를 발견했습니다. 이는 실행 장애가 아니라 테스트 결과입니다.`), timestamp: new Date().toISOString() };
    task.artifacts = [makeArtifact('qa-findings.md', [
      '# 자동 테스트 검토 결과', '', '- 처리 방식: 로컬 자동 테스트 실행 (AI 모델 검토 아님)',
      '- 실행 상태: 완료', `- 테스트: ${total}개`, `- 통과: ${passed}개`, `- 실패: ${failed}개`,
      '- 판정: 테스트가 실패 항목을 보고했습니다. 이 실행 결과는 runner 장애와 구분됩니다. 개별 실패의 수정 위치는 저장소 테스트 출력으로 추가 조사해야 합니다.',
    ].join('\n'))];
    return;
  }

  task.status = { state: 'TASK_STATE_COMPLETED', message: agentMessage(task, `로컬 자동 테스트 ${total}개가 모두 통과했습니다. AI 모델 검토는 실행하지 않았습니다.`), timestamp: new Date().toISOString() };
  task.artifacts = [makeArtifact('qa-run-result.md', [
    '# 로컬 자동 테스트 결과', '', '- 처리 방식: Node.js 여정·NPC 테스트 실행 (AI 모델 검토 아님)',
    `- 실행 상태: 완료`, `- 테스트: ${total}개`, `- 통과: ${passed}개`, `- 실패: ${failed}개`,
  ].join('\n'))];
}

export function createA2AServer({ executeTests = runJourneyTests, taskTtlMs = TASK_TTL_MS, sessionTtlMs = SESSION_TTL_MS } = {}) {
  const tasks = new Map();
  const sessions = new Map();

  function callerFor(req) {
    const match = /^Bearer ([A-Za-z0-9_-]{40,})$/.exec(req.headers.authorization || '');
    if (!match) return null;
    const key = hashToken(match[1]);
    const record = sessions.get(key);
    if (!record || record.expiresAt <= Date.now()) {
      sessions.delete(key);
      return null;
    }
    return record.callerId;
  }

  function validateLocalRequest(req, server) {
    let host;
    try { host = new URL(`http://${req.headers.host || ''}`); } catch { return false; }
    const allowedHost = ['127.0.0.1', 'localhost'].includes(host.hostname)
      && Number(host.port) === server.address()?.port;
    if (!allowedHost) return false;
    if (!req.headers.origin) return true;
    try {
      const origin = new URL(req.headers.origin);
      return origin.protocol === 'http:' && origin.host === host.host
        && ['127.0.0.1', 'localhost'].includes(origin.hostname);
    } catch { return false; }
  }

  async function handleA2A(req, res) {
    let raw = '';
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > MAX_BODY_BYTES) { responseJson(res, 413, { error: 'Request body too large' }); return; }
    }
    let rpc;
    try { rpc = JSON.parse(raw); } catch {
      responseJson(res, 200, makeRpcError(null, -32700, 'Invalid JSON payload'));
      return;
    }
    const id = rpc && typeof rpc === 'object' && !Array.isArray(rpc) ? rpc.id : null;
    if (!rpc || typeof rpc !== 'object' || Array.isArray(rpc) || rpc.jsonrpc !== '2.0'
        || !(typeof rpc.id === 'string' || typeof rpc.id === 'number') || typeof rpc.method !== 'string') {
      responseJson(res, 200, makeRpcError(id, -32600, 'Request payload validation error'));
      return;
    }
    const version = req.headers['a2a-version'] || '0.3';
    if (version !== A2A_VERSION) {
      responseJson(res, 200, makeRpcError(rpc.id, -32009, `A2A protocol version ${version} is not supported`, {
        '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'VERSION_NOT_SUPPORTED',
        domain: 'a2a-protocol.org', metadata: { requestedVersion: version, supportedVersion: A2A_VERSION },
      }));
      return;
    }
    const contentType = (req.headers['content-type'] || '').split(';', 1)[0].trim().toLowerCase();
    if (contentType !== 'application/json') {
      responseJson(res, 200, makeRpcError(rpc.id, -32005, 'Content-Type application/json is required'));
      return;
    }
    const callerId = callerFor(req);
    if (!callerId) {
      responseJson(res, 401, makeRpcError(rpc.id, -32010, 'Authentication required'), { 'www-authenticate': 'Bearer realm="local-a2a"' });
      return;
    }
    if (!rpc.params || typeof rpc.params !== 'object' || Array.isArray(rpc.params)) {
      responseJson(res, 200, makeRpcError(rpc.id, -32602, 'params must be an object'));
      return;
    }

    try {
      let result;
      if (rpc.method === 'SendMessage') {
        result = await sendMessage(rpc.params, callerId);
      } else if (rpc.method === 'GetTask') {
        result = getTask(rpc.params, callerId);
      } else if (KNOWN_UNSUPPORTED.has(rpc.method)) {
        const code = KNOWN_UNSUPPORTED.get(rpc.method);
        throw Object.assign(new Error(code === -32003 ? 'Push notifications are not supported' : 'Operation is not supported'), { rpcCode: code });
      } else {
        throw Object.assign(new Error('Method not found'), { rpcCode: -32601 });
      }
      responseJson(res, 200, { jsonrpc: '2.0', id: rpc.id, result });
    } catch (error) {
      responseJson(res, 200, makeRpcError(rpc.id, error.rpcCode ?? -32603, error.message, error.data));
    }
  }

  async function sendMessage(params, callerId) {
    const allowedParams = new Set(['message', 'configuration', 'metadata', 'tenant']);
    if (Object.keys(params).some((key) => !allowedParams.has(key))) {
      throw Object.assign(new Error('Unsupported SendMessage parameter'), { rpcCode: -32602 });
    }
    if (params.tenant !== undefined || params.metadata !== undefined) {
      throw Object.assign(new Error('Tenant routing and custom metadata are not supported'), { rpcCode: -32004 });
    }
    const message = params.message;
    if (!message || typeof message !== 'object' || Array.isArray(message)) {
      throw Object.assign(new Error('message must be an object'), { rpcCode: -32602 });
    }
    if (message.role !== 'ROLE_USER') throw Object.assign(new Error('message.role must be ROLE_USER'), { rpcCode: -32602 });
    if (typeof message.messageId !== 'string' || !message.messageId.trim()) {
      throw Object.assign(new Error('message.messageId is required'), { rpcCode: -32602 });
    }
    if (!Array.isArray(message.parts) || message.parts.length === 0
        || message.parts.some((part) => !part || typeof part !== 'object' || Array.isArray(part) || typeof part.text !== 'string')) {
      throw Object.assign(new Error('message.parts must contain text parts'), { rpcCode: -32602 });
    }
    for (const key of ['taskId', 'contextId']) {
      if (message[key] !== undefined && (typeof message[key] !== 'string' || !message[key])) {
        throw Object.assign(new Error(`message.${key} must be a non-empty string`), { rpcCode: -32602 });
      }
    }
    const configuration = params.configuration ?? {};
    if (!configuration || typeof configuration !== 'object' || Array.isArray(configuration)) {
      throw Object.assign(new Error('configuration must be an object'), { rpcCode: -32602 });
    }
    const supportedConfiguration = new Set(['acceptedOutputModes', 'historyLength', 'returnImmediately', 'taskPushNotificationConfig']);
    if (Object.keys(configuration).some((key) => !supportedConfiguration.has(key))) {
      throw Object.assign(new Error('Unsupported SendMessage configuration field'), { rpcCode: -32602 });
    }
    if (configuration.returnImmediately !== undefined && typeof configuration.returnImmediately !== 'boolean') {
      throw Object.assign(new Error('configuration.returnImmediately must be boolean'), { rpcCode: -32602 });
    }
    if (configuration.returnImmediately === true) {
      throw Object.assign(new Error('Non-blocking task execution is not supported'), { rpcCode: -32004 });
    }
    if (configuration.taskPushNotificationConfig !== undefined) {
      throw Object.assign(new Error('Push notifications are not supported'), { rpcCode: -32003 });
    }
    if (configuration.historyLength !== undefined && (!Number.isInteger(configuration.historyLength) || configuration.historyLength < 0)) {
      throw Object.assign(new Error('configuration.historyLength must be a non-negative integer'), { rpcCode: -32602 });
    }
    const accepted = configuration.acceptedOutputModes;
    if (accepted !== undefined && (!Array.isArray(accepted) || accepted.length === 0 || accepted.some((mode) => mode !== 'text/plain'))) {
      throw Object.assign(new Error('Only text/plain output is supported'), { rpcCode: -32005 });
    }

    let task;
    if (message.taskId) {
      task = tasks.get(message.taskId);
      if (!task || task.ownerId !== callerId) throw Object.assign(new Error('Task not found'), { rpcCode: -32001 });
      if (message.contextId && message.contextId !== task.contextId) {
        throw Object.assign(new Error('message.contextId does not match task'), { rpcCode: -32602 });
      }
      if (task.status.state !== 'TASK_STATE_INPUT_REQUIRED') {
        throw Object.assign(new Error('Messages are not accepted for this task state'), { rpcCode: -32004 });
      }
    } else {
      task = {
        id: randomUUID(), contextId: message.contextId || randomUUID(), ownerId: callerId,
        status: { state: 'TASK_STATE_WORKING', timestamp: new Date().toISOString() },
        history: [], artifacts: [], createdAt: Date.now(), initialRequest: '',
      };
    }

    task.history.push({ ...message, taskId: task.id, contextId: task.contextId });
    tasks.set(task.id, task);
    const text = textFromMessage(message);
    const prompt = [task.initialRequest, text].filter(Boolean).join('\n').toLowerCase();
    if (!task.initialRequest) task.initialRequest = text;
    if (!/journey|여정|경로|game-unit|게임.*테스트/.test(prompt)) {
      const clarification = agentMessage(task, '어떤 검증을 실행할까요? 지원 기능은 여정·NPC 자동 테스트 실행입니다. 요청에 “여정 테스트” 또는 “journey”를 포함해 이 작업에 답변해 주세요.');
      task.status = { state: 'TASK_STATE_INPUT_REQUIRED', message: clarification, timestamp: new Date().toISOString() };
      task.history.push(clarification);
      return { task: taskWire(task, configuration.historyLength) };
    }

    task.status = { state: 'TASK_STATE_WORKING', timestamp: new Date().toISOString() };
    let result;
    try { result = await executeTests(); } catch {
      result = { kind: 'execution_error', reason: 'executor_error' };
    }
    if (!result || !['passed', 'findings', 'execution_error'].includes(result.kind)
        || (result.kind !== 'execution_error' && !result.summary)) {
      result = { kind: 'execution_error', reason: 'invalid_runner_result' };
    }
    completeTask(task, result);
    return { task: taskWire(task, configuration.historyLength) };
  }

  function getTask(params, callerId) {
    if (Object.keys(params).some((key) => !['id', 'historyLength'].includes(key))) {
      throw Object.assign(new Error('Unsupported GetTask parameter'), { rpcCode: -32602 });
    }
    if (typeof params.id !== 'string' || !params.id) {
      throw Object.assign(new Error('id is required'), { rpcCode: -32602 });
    }
    if (params.historyLength !== undefined && (!Number.isInteger(params.historyLength) || params.historyLength < 0)) {
      throw Object.assign(new Error('historyLength must be a non-negative integer'), { rpcCode: -32602 });
    }
    const task = tasks.get(params.id);
    if (!task || task.ownerId !== callerId) throw Object.assign(new Error('Task not found'), { rpcCode: -32001 });
    return taskWire(task, params.historyLength);
  }

  const server = createServer(async (req, res) => {
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('x-frame-options', 'DENY');
    res.setHeader('content-security-policy', "default-src 'self'; connect-src 'self'; style-src 'self'; script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
    res.setHeader('referrer-policy', 'no-referrer');
    if (!validateLocalRequest(req, server)) { res.writeHead(403).end(); return; }

    if (req.method === 'GET' && req.url === '/.well-known/agent-card.json') {
      const card = {
        name: 'Seoul Commute Local QA Agent',
        description: '서울 출근 게임의 여정·NPC 테스트를 로컬에서 실행합니다. AI 모델 리뷰는 제공하지 않습니다.',
        supportedInterfaces: [{ url: `http://${req.headers.host}/a2a`, protocolBinding: 'JSONRPC', protocolVersion: A2A_VERSION }],
        version: '0.2.0', capabilities: { streaming: false, pushNotifications: false },
        defaultInputModes: ['text/plain'], defaultOutputModes: ['text/plain'],
        securitySchemes: { localSession: { httpAuthSecurityScheme: {
          scheme: 'Bearer', bearerFormat: 'ephemeral local caller token',
          description: 'Obtain a caller-scoped temporary token from POST /session on this loopback service.',
        } } },
        securityRequirements: [{ localSession: [] }],
        skills: [{ id: 'journey-tests', name: '로컬 자동 테스트 실행', description: '여정 및 NPC Node 테스트를 실행해 결과 Artifact를 반환합니다. AI 리뷰는 하지 않습니다.', tags: ['qa', 'automated-tests'], inputModes: ['text/plain'], outputModes: ['text/plain'] }],
      };
      responseJson(res, 200, card);
      return;
    }

    if (req.method === 'POST' && req.url === '/session') {
      const token = randomBytes(32).toString('base64url');
      const callerId = randomUUID();
      const expiresAt = Date.now() + sessionTtlMs;
      sessions.set(hashToken(token), { callerId, expiresAt });
      responseJson(res, 201, { token, expiresAt: new Date(expiresAt).toISOString() });
      return;
    }

    if (req.method === 'POST' && req.url === '/a2a') {
      await handleA2A(req, res);
      return;
    }

    if (req.method === 'GET' && ROUTES.has(req.url)) {
      const [filename, contentType] = ROUTES.get(req.url);
      const content = await readFile(path.join(ROOT, 'a2a', filename));
      res.writeHead(200, { 'content-type': contentType, 'cache-control': 'no-store' });
      res.end(content);
      return;
    }

    res.writeHead(404).end();
  });

  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [id, task] of tasks) if (now - task.createdAt > taskTtlMs) tasks.delete(id);
    for (const [hash, session] of sessions) if (session.expiresAt <= now) sessions.delete(hash);
  }, 60_000);
  cleanup.unref();
  server.on('close', () => clearInterval(cleanup));
  return server;
}
