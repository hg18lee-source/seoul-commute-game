const automation = {setup:'설정 필요', disabled:'비활성', active:'활성', delayed:'점검 지연'};
const status = {normal:'정상', issues:'문제 감지', delayed:'점검 지연'};
const receipt = {heartbeat:'자동화 연결', probe:'외부 응답 점검', outage:'서버 장애 감지', recovery:'서버 복구 감지', discord:'Discord 알림', sheets:'Google Sheets 보고'};
const outcome = {success:'성공', failed:'실패', disabled:'중지'};

export function startMonitor({api,element,$,stamp,setAccount}) {
  const feedback = $('monitor-feedback');
  const run = $('monitor-run');
  let requestKey, revision = 0;

  async function authenticate() {
    const {user} = await api('session');
    setAccount(user);
  }

  function card(issue) {
    const aggregate = issue.kind === 'aggregate';
    const server = issue.kind === 'server';
    const article = element('article');
    article.className = 'monitor-card';
    const evidence = aggregate
      ? issue.evidence.days.map(day => day.date + ' 공식 완주 ' + day.count + '건과 최근 집계 결과 불일치').join(' · ')
      : server ? '외부 점검에서 게임 API가 2회 연속 응답하지 않았습니다.'
      : '최근 ' + issue.evidence.windowMinutes + '분 서버 오류 ' + issue.evidence.count + '건';
    article.append(element('h3',aggregate ? '공식 완주와 집계 결과 불일치' : server ? '게임 서버 응답 장애' : '새 서버 오류'),
      element('p',evidence),
      element('p','최초 감지 ' + stamp(issue.first_at) + ' · 최근 감지 ' + stamp(issue.last_at)
        + ' · ' + issue.detections + '회'),
      element('p',issue.resolved_at ? '해결 ' + stamp(issue.resolved_at)
        : issue.acknowledged_at ? '확인 ' + stamp(issue.acknowledged_at) : '확인 대기'));
    const link = element('button',aggregate ? '집계 근거 보기' : '오류 로그 보기');
    link.onclick = () => {
      document.querySelector(aggregate ? '[data-panel=basis]' : '[data-panel=errors]').click();
      if (aggregate) {
        const form = $('basis-filter');
        form.elements.date.value = issue.evidence.days[0].date;
        form.requestSubmit();
      }
    };
    article.append(link);
    if (!issue.resolved_at && !issue.acknowledged_at) {
      const ack = element('button','확인 표시');
      ack.onclick = async () => {
        ack.disabled = true;
        try {
          await authenticate();
          await api('admin-monitor-ack',{id:issue.id});
          await refresh();
        } catch {
          feedback.textContent = '확인 표시를 저장하지 못했습니다.';
          ack.disabled = false;
        }
      };
      article.append(ack);
    }
    return article;
  }

  async function refresh() {
    const current = ++revision;
    try {
      const data = await api('admin-monitor');
      if (current !== revision) return;
      $('monitor-automation').textContent = automation[data.automation];
      $('monitor-status').textContent = status[data.status];
      $('monitor-attempt').textContent = stamp(data.lastAttemptAt);
      $('monitor-success').textContent = stamp(data.lastSuccessAt);
      $('monitor-next').textContent = stamp(data.nextAt);
      const report = data.report;
      $('report-status').textContent = ({disabled:'전송 중지',waiting:'전송 이력 없음',success:'정상 전송',failed:'전송 실패',delayed:'갱신 지연'})[report?.status] ?? '확인 필요';
      $('report-result').textContent = stamp(report?.lastResultAt);
      $('report-success').textContent = stamp(report?.lastSuccessAt);
      $('report-message').textContent = report?.status === 'failed' ? '최근 전송에 실패했습니다. 마지막 성공 시각과 n8n 실행 이력을 확인하세요.'
        : report?.status === 'delayed' ? '5분 이상 전송 성공이 없습니다. PC·WSL·n8n과 인터넷 연결을 확인하세요.'
        : report?.status === 'disabled' ? '보고서 전송이 중지된 상태입니다.'
        : report?.status === 'waiting' ? '아직 보고서 전송 결과가 도착하지 않았습니다.' : '전송 상태는 연결 프로그램이 보낸 결과로 확인합니다.';
      for (const [id,resolved] of [['monitor-open',false],['monitor-resolved',true]]) {
        const cards = data.issues.filter(issue => Boolean(issue.resolved_at) === resolved).map(card);
        $(id).replaceChildren(...(cards.length ? cards : [element('p','표시할 문제가 없습니다.')]));
      }
      const entries = [
        ...data.runs.map(row => ({at:row.attempted_at, label:(row.source === 'manual' ? '수동' : '예약')
          + ' 점검 · ' + (!row.finished_at ? '중단' : row.result?.success ? '성공' : '실패')})),
        ...data.receipts.map(row => ({at:row.occurred_at,label:receipt[row.kind] + ' · ' + outcome[row.status]})),
      ].sort((a,b) => b.at.localeCompare(a.at));
      $('monitor-history').replaceChildren(...entries.slice(0,20).map(row => element('li',stamp(row.at) + ' · ' + row.label)));
      feedback.textContent = entries.length ? '' : '점검 이력이 없습니다.';
    } catch {
      if (current !== revision) return;
      $('monitor-automation').textContent = '—';
      $('monitor-next').textContent = '—';
      $('monitor-status').textContent = '점검 지연';
      $('report-status').textContent = '조회 실패';
      $('report-result').textContent = '—';
      $('report-success').textContent = '—';
      $('report-message').textContent = '보고서 전송 상태를 조회하지 못했습니다.';
      feedback.textContent = '점검 상태를 조회하지 못했습니다.';
    }
  }

  run.onclick = async () => {
    run.disabled = true;
    feedback.textContent = '점검 중…';
    try {
      await authenticate();
      requestKey ??= crypto.randomUUID();
      const result = await api('admin-monitor-run',{key:requestKey});
      requestKey = undefined;
      await refresh();
      if (!result.success) feedback.textContent = '점검에 실패했습니다. 실행 이력을 확인해 주세요.';
    } catch {
      feedback.textContent = '점검 실행 결과를 확인하지 못했습니다. 다시 시도해 주세요.';
    } finally {
      run.disabled = false;
    }
  };
  setInterval(() => {if (!$('monitor').hidden && !run.disabled) void refresh();},30_000);
  return refresh;
}
