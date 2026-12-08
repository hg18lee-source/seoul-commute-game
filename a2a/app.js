const $ = (selector) => document.querySelector(selector);
const alertBox = $('#alert');
let agentCard;
let callerToken;
let currentTask;
let requestBusy = false;

const states = {
  TASK_STATE_SUBMITTED: '접수됨', TASK_STATE_WORKING: '자동 테스트 실행 중',
  TASK_STATE_INPUT_REQUIRED: '추가 정보가 필요함', TASK_STATE_COMPLETED: '자동 테스트 실행 완료',
  TASK_STATE_FAILED: '실행 실패', TASK_STATE_CANCELED: '취소됨', TASK_STATE_REJECTED: '요청 거부',
};

function showAlert(message) {
  alertBox.textContent = message;
  alertBox.hidden = false;
}

function clearAlert() {
  alertBox.textContent = '';
  alertBox.hidden = true;
}

async function rpc(method, params) {
  const response = await fetch(agentCard.supportedInterfaces[0].url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'A2A-Version': '1.0',
      authorization: `Bearer ${callerToken}`,
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: crypto.randomUUID(), method, params }),
  });
  const payload = await response.json();
  if (payload.error) {
    const error = new Error(payload.error.message || 'A2A 요청에 실패했습니다.');
    error.code = payload.error.code;
    throw error;
  }
  return payload.result;
}

function renderTask(task) {
  currentTask = task;
  $('#task-card').hidden = false;
  $('#task-id').textContent = task.id;
  const state = task.status?.state;
  $('#task-status').textContent = states[state] || state || '상태 확인 중';
  $('#status-dot').className = `status-dot${state === 'TASK_STATE_COMPLETED' ? ' good' : state === 'TASK_STATE_FAILED' ? ' bad' : ''}`;
  const statusDetail = state === 'TASK_STATE_FAILED' || state === 'TASK_STATE_COMPLETED'
    ? task.status?.message?.parts?.map((part) => part.text || '').filter(Boolean).join('\n') || ''
    : '';
  $('#status-detail').textContent = statusDetail;
  $('#status-detail').hidden = !statusDetail;

  const question = state === 'TASK_STATE_INPUT_REQUIRED'
    ? task.status?.message?.parts?.map((part) => part.text || '').filter(Boolean).join('\n') || ''
    : '';
  $('#agent-question').hidden = !question;
  $('#question-text').textContent = question;

  const history = $('#history');
  history.replaceChildren();
  for (const message of task.history || []) {
    const row = document.createElement('div');
    row.className = 'history-item';
    const label = document.createElement('strong');
    label.textContent = message.role === 'ROLE_USER' ? '요청자' : '에이전트';
    const text = document.createElement('span');
    text.textContent = (message.parts || []).map((part) => part.text || '').join('\n');
    row.append(label, text);
    history.append(row);
  }

  const artifacts = $('#artifacts');
  artifacts.replaceChildren();
  for (const artifact of task.artifacts || []) {
    const heading = document.createElement('h3');
    heading.textContent = artifact.name || '작업 결과';
    const body = document.createElement('pre');
    body.textContent = (artifact.parts || []).map((part) => part.text || '').join('\n');
    artifacts.append(heading, body);
  }
  artifacts.hidden = !task.artifacts?.length;

  const needsInput = state === 'TASK_STATE_INPUT_REQUIRED';
  $('#request-card').hidden = needsInput || state === 'TASK_STATE_WORKING' || state === 'TASK_STATE_SUBMITTED';
  $('#answer-form').hidden = !needsInput;
  $('#new-task').hidden = !(state === 'TASK_STATE_COMPLETED' || state === 'TASK_STATE_FAILED' || state === 'TASK_STATE_CANCELED' || state === 'TASK_STATE_REJECTED');
  $('#task-error').hidden = true;
  $('#task-card').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

async function sendMessage(text, task = null) {
  const message = {
    messageId: crypto.randomUUID(), role: 'ROLE_USER', parts: [{ text }],
  };
  if (task) {
    message.taskId = task.id;
    message.contextId = task.contextId;
  }
  const result = await rpc('SendMessage', { message, configuration: { historyLength: 20, returnImmediately: false } });
  if (!result.task) throw new Error('에이전트가 Task 응답을 반환하지 않았습니다.');
  renderTask(result.task);
}

$('#request-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (requestBusy || currentTask?.status?.state === 'TASK_STATE_INPUT_REQUIRED') return;
  const field = $('#request-text');
  const text = field.value.trim();
  if (!text) return;
  requestBusy = true;
  $('#request-button').disabled = true;
  clearAlert();
  try {
    await sendMessage(text);
    field.value = '';
  } catch (error) {
    showAlert(error.message);
  } finally {
    requestBusy = false;
    $('#request-button').disabled = !callerToken;
  }
});

$('#answer-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (requestBusy || currentTask?.status?.state !== 'TASK_STATE_INPUT_REQUIRED') return;
  const field = $('#answer-text');
  const text = field.value.trim();
  if (!text || !currentTask?.id) return;
  requestBusy = true;
  $('#answer-button').disabled = true;
  clearAlert();
  try {
    await sendMessage(text, currentTask);
    field.value = '';
  } catch (error) {
    showAlert(error.message);
  } finally {
    requestBusy = false;
    $('#answer-button').disabled = false;
  }
});

$('#refresh-task').addEventListener('click', async () => {
  if (!currentTask?.id || requestBusy) return;
  requestBusy = true;
  clearAlert();
  try {
    renderTask(await rpc('GetTask', { id: currentTask.id, historyLength: 20 }));
  } catch (error) {
    showAlert(error.message);
  } finally { requestBusy = false; }
});

$('#copy-task-id').addEventListener('click', async () => {
  if (!currentTask?.id) return;
  await navigator.clipboard.writeText(currentTask.id);
  $('#copy-task-id').textContent = '복사됨';
  setTimeout(() => { $('#copy-task-id').textContent = '복사'; }, 1200);
});

$('#new-task').addEventListener('click', () => {
  currentTask = null;
  $('#task-card').hidden = true;
  $('#request-card').hidden = false;
  $('#request-text').focus();
});

async function start() {
  try {
    const [cardResponse, sessionResponse] = await Promise.all([
      fetch('/.well-known/agent-card.json'),
      fetch('/session', { method: 'POST' }),
    ]);
    if (!cardResponse.ok || !sessionResponse.ok) throw new Error('로컬 QA 서비스를 초기화하지 못했습니다. 주소와 서버 상태를 확인해 주세요.');
    agentCard = await cardResponse.json();
    const session = await sessionResponse.json();
    callerToken = session.token;
    $('#agent-name').textContent = agentCard.name;
    $('#agent-description').textContent = agentCard.description;
    $('#protocol-version').textContent = `A2A ${agentCard.supportedInterfaces[0].protocolVersion} / JSON-RPC 2.0 · A2A-Version: 1.0`;
    $('#protocol-url').textContent = agentCard.supportedInterfaces[0].url;
    $('#request-button').disabled = false;
  } catch (error) {
    showAlert(error.message);
  }
}

start();
