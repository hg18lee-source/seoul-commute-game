import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '../online-game/node_modules/playwright/index.mjs';
import { createA2AServer, runIsolatedNodeProcess } from './agent.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('browser screen links the question answer to the existing Task and displays the result', async (t) => {
  const server = createA2AServer();
  server.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 980 } });
  const errors = [];
  const a2aCalls = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('request', (request) => {
    if (request.url().endsWith('/a2a') && request.method() === 'POST') {
      a2aCalls.push({ body: request.postDataJSON(), headers: request.headers() });
    }
  });
  try {
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.getByText('Seoul Commute Local QA Agent').waitFor();
    await page.getByText('A2A 1.0 / JSON-RPC 2.0', { exact: true }).waitFor();
    await page.locator('.protocol-details summary').click();
    await page.getByText('A2A 1.0 / JSON-RPC 2.0 · A2A-Version: 1.0', { exact: true }).waitFor();
    await page.locator('#request-text').fill('이번 변경의 테스트를 확인해줘.');
    await page.getByRole('button', { name: /작업 요청/ }).click();
    await page.getByText('추가 정보가 필요함').waitFor();
    const taskId = await page.locator('#task-id').textContent();
    assert.ok(taskId?.length > 20);
    assert.doesNotMatch(await page.locator('body').innerText(), /Bearer [A-Za-z0-9_-]{40,}/);
    assert.equal(await page.locator('#request-card').isVisible(), false);
    assert.equal(await page.locator('#answer-form').isVisible(), true);
    assert.match(await page.locator('#question-text').textContent(), /이 작업에 답변/);

    await page.locator('#answer-text').fill('여정 테스트를 실행해줘.');
    await page.getByRole('button', { name: /같은 작업에 답변/ }).click();
    await page.locator('#task-status').getByText('자동 테스트 실행 완료').waitFor({ timeout: 15_000 });
    await page.locator('#artifacts').getByText(/테스트: 16개/).waitFor();
    assert.equal(await page.locator('#task-id').textContent(), taskId);
    assert.equal(await page.locator('#answer-form').isVisible(), false);
    assert.equal(await page.locator('#agent-question').isVisible(), false);
    assert.match(await page.locator('#status-detail').textContent(), /AI 모델 검토는 실행하지 않았습니다/);
    assert.equal(await page.locator('#request-card').isVisible(), true);
    assert.match(await page.locator('#artifacts').textContent(), /AI 모델 검토 아님/);
    assert.equal(await page.locator('#history .history-item').count(), 3);
    assert.equal(a2aCalls.length, 2);
    assert.equal(a2aCalls[0].body.params.message.taskId, undefined);
    assert.equal(a2aCalls[1].body.params.message.taskId, taskId);
    assert.ok(a2aCalls[1].body.params.message.contextId);
    assert.equal(a2aCalls[0].headers['a2a-version'], '1.0');
    assert.equal(a2aCalls[1].headers['a2a-version'], '1.0');
    assert.equal(a2aCalls[0].body.jsonrpc, '2.0');
    assert.equal(a2aCalls[1].body.jsonrpc, '2.0');
    assert.deepEqual(errors, []);

    const evidence = path.join(root, 'evidence', 'reviews', 'a2a-round2');
    await mkdir(evidence, { recursive: true });
    await page.screenshot({ path: path.join(evidence, 'desktop-flow.png'), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    const widths = await page.evaluate(() => ({ viewport: innerWidth, document: document.documentElement.scrollWidth }));
    assert.ok(widths.document <= widths.viewport, `horizontal overflow: ${JSON.stringify(widths)}`);
    await page.screenshot({ path: path.join(evidence, 'mobile-flow.png'), fullPage: true });
  } finally {
    await browser.close();
  }
});

test('browser displays actual isolated test findings, spawn failure, and timeout consistently', async (t) => {
  const executeProfiles = [
    () => runIsolatedNodeProcess({ args: ['--test', 'a2a/test-fixtures/intentional-failure.fixture.mjs'], cwd: root }),
    () => runIsolatedNodeProcess({ executable: path.join(tmpdir(), `a2a-ui-missing-${randomUUID()}`), args: [], cwd: root }),
    () => runIsolatedNodeProcess({ args: ['a2a/test-fixtures/timeout.fixture.mjs'], cwd: root, timeoutMs: 500 }),
  ];
  let nextProfile = 0;
  const server = createA2AServer({ executeTests: () => executeProfiles[nextProfile++]() });
  server.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 980 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.getByText('Seoul Commute Local QA Agent').waitFor();

    await page.locator('#request-text').fill('여정 테스트');
    await page.getByRole('button', { name: /작업 요청/ }).click();
    await page.locator('#task-status').getByText('자동 테스트 실행 완료').waitFor();
    assert.match(await page.locator('#status-detail').textContent(), /실패 항목 1개를 발견/);
    assert.equal(await page.locator('#artifacts h3').textContent(), 'qa-findings.md');
    assert.match(await page.locator('#artifacts').textContent(), /실패: 1개/);

    await page.locator('#new-task').click();
    await page.locator('#request-text').fill('여정 테스트');
    await page.getByRole('button', { name: /작업 요청/ }).click();
    await page.locator('#task-status').getByText('실행 실패').waitFor();
    assert.match(await page.locator('#status-detail').textContent(), /프로세스를 시작하지 못했습니다/);
    assert.equal(await page.locator('#artifacts h3').textContent(), 'qa-execution-error.md');
    assert.match(await page.locator('#artifacts').textContent(), /spawn_error/);

    await page.locator('#new-task').click();
    await page.locator('#request-text').fill('여정 테스트');
    await page.getByRole('button', { name: /작업 요청/ }).click();
    await page.locator('#task-status').getByText('실행 실패').waitFor();
    assert.match(await page.locator('#status-detail').textContent(), /제한 시간/);
    assert.equal(await page.locator('#artifacts h3').textContent(), 'qa-execution-error.md');
    assert.match(await page.locator('#artifacts').textContent(), /timeout/);
    assert.equal(nextProfile, 3);
    assert.deepEqual(errors, []);

    const evidence = path.join(root, 'evidence', 'reviews', 'a2a-round2');
    await mkdir(evidence, { recursive: true });
    await page.screenshot({ path: path.join(evidence, 'execution-error-states.png'), fullPage: true });
  } finally {
    await browser.close();
  }
});
