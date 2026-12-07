const pager = id => `<div class="admin-pages"><button id="${id}-previous" disabled>이전</button>
<span id="${id}-page"></span><button id="${id}-next" disabled>다음</button></div>`;
const feedback = id => `<p id="${id}-status" role="status"></p><button id="${id}-retry" hidden>다시 시도</button>`;

export const adminPage = `<!doctype html><html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>출근 게임 관리자</title>
<link rel="stylesheet" href="/online.css"></head>
<body class="admin"><main><header><h1>출근 게임 관리자</h1><a href="/">게임 메인</a></header>
<nav class="admin-tabs" aria-label="관리자 메뉴">
<button type="button" data-panel="overview" aria-controls="overview" aria-current="true">운영 요약</button>
<button type="button" data-panel="journey" aria-controls="journey">출근 흐름</button>
<button type="button" data-panel="usage" aria-controls="usage">서비스 사용</button>
<button type="button" data-panel="history" aria-controls="history">요청 이력</button>
<button type="button" data-panel="errors" aria-controls="errors">오류 로그</button>
<button type="button" data-panel="basis" aria-controls="basis">집계 근거·실행 이력</button>
<button type="button" data-panel="monitor" aria-controls="monitor">자동 점검</button>
</nav>
<section id="audit-controls" hidden>
<h2>조회 조건</h2>
<form id="filters">
<label>시작일 <input name="from" type="date"></label><label>종료일 <input name="to" type="date"></label>
<label>코스 <select name="course"><option value="">전체 코스</option><option value="gongdeok-chungjeongno-office-walk">지하철 · 공덕 → 시청역</option><option value="gongdeok-chungjeongno-260-office-walk">버스 · 260번</option></select></label>
<label>사용자 ID <input name="user" maxlength="36"></label>
<label>작업 <select name="action"><option value="">전체 작업</option></select></label>
<label>결과 <select name="outcome"><option value="">전체</option><option value="ALLOW">허용</option><option value="BLOCK">차단</option><option value="FAIL">실패</option></select></label>
<label>검색 (ID·오류 코드·위치) <input name="search" maxlength="80"></label>
<label><input name="includeAdmin" type="checkbox" value="1"> 관리자 자체 요청 포함</label><button>필터 적용</button>
</form>
<p>코스 필터는 해당 코스 플레이와 공통 요청을 함께 포함합니다. 코스에 연결되지 않은 서버 오류도 오류 로그에서 확인할 수 있습니다.</p>
<p id="audit-period"></p><button id="audit-refresh">새로고침</button>
${feedback('audit')}
</section>
<div id="overview">
<section aria-labelledby="completion-title">
<h2 id="completion-title">오늘의 공식 완주 현황</h2><p id="completion-date">서울 기준</p>
<dl class="admin-metrics">
<div><dt>오늘 공식 완주</dt><dd id="completion-count">조회 중…</dd></div>
<div><dt>지하철 최단 기록</dt><dd id="completion-train">조회 중…</dd></div>
<div><dt>버스 최단 기록</dt><dd id="completion-bus">조회 중…</dd></div>
<div><dt>마지막 성공 갱신 시각</dt><dd id="completion-updated">조회 중…</dd></div>
</dl>
${feedback('completion')}
<button type="button" data-panel="basis">집계 기준·근거 보기</button>
</section>
<section aria-labelledby="overview-metrics-title"><h2 id="overview-metrics-title">선택 기간 운영 지표</h2>
<p id="overview-audit" role="status">조회 중…</p><button id="overview-audit-retry" hidden>다시 시도</button><dl class="admin-metrics">
<div><dt>신규 가입</dt><dd id="overview-signups">—</dd><small>선택 기간에 가입한 계정</small></div>
<div><dt>활동 계정</dt><dd id="overview-active-users">—</dd><small>선택 기간에 플레이한 로그인 계정</small></div>
<div><dt>API 요청</dt><dd id="overview-requests">—</dd><small>선택 기간에 처리한 요청</small></div>
<div><dt>서버 오류 (5xx)</dt><dd id="overview-server-errors">—</dd><small>서버 내부 오류로 응답한 요청 수</small></div>
<div><dt>응답 시간 p95</dt><dd id="overview-p95">—</dd><small>요청 95%가 이 시간 이내에 응답</small></div></dl>
<button type="button" data-panel="errors">오류 로그 보기</button>
</section>
<section><h2>완주 집계 자동화</h2>
<ol class="admin-flow"><li>공식 완주 저장</li><li>일일 집계 반영</li><li>관리자 현황 갱신</li></ol>
<p>공식 완주 저장 시 자동 집계하며, 화면은 30초 간격으로 갱신합니다.</p>
<dl class="admin-facts">
<dt>마지막 실행 계기</dt><dd id="completion-cause">조회 중…</dd>
<dt>실행 결과</dt><dd id="completion-result">조회 중…</dd>
<dt>원본 반영 상태</dt><dd id="completion-sync">조회 중…</dd>
</dl>
<button id="completion-recalculate">지금 다시 집계</button><p id="recalculate-status" role="status"></p>
<h3>오늘의 최근 집계 실행</h3>
${feedback('recent')}<ul id="recent-runs"></ul>
</section>
</div>
<section id="journey" hidden><h2>코스별 출근 흐름</h2><p>선택 기간에 시작한 플레이 기준입니다.</p>
<div class="table-wrap" tabindex="0"><table><thead><tr><th>코스</th><th>시작</th><th>완주</th><th>진행 중</th><th>취소</th><th>무효</th><th>완주율</th></tr></thead><tbody id="journey-rows"></tbody></table></div></section>
<section id="usage" hidden>
<h2>서비스 사용 현황</h2><p id="usage-summary"></p>
<div class="admin-columns"><div><h3>API별 요청 수</h3><ul id="actions"></ul></div>
<div><h3>사용자별 요청 수</h3><ul id="users"></ul>${pager('users')}</div></div>
</section>
<section id="history" hidden>
<h2>요청 이력</h2><p id="requests-empty"></p>
<div class="table-wrap" tabindex="0" aria-label="API 요청 이력"><table><thead><tr><th>시각 (KST)</th><th>사용자</th><th>작업</th><th>결과</th><th>상세</th></tr></thead>
<tbody id="requests"></tbody></table></div>${pager('requests')}
</section>
<section id="errors" hidden><h2>오류 로그</h2><p>서버 5xx 응답과 기록된 예외를 함께 표시합니다. 원본 메시지·스택·비밀값은 저장하지 않고, 유형·코드·발생 위치와 원인 요약만 보여줍니다.</p>
<p id="errors-summary"></p><p id="errors-empty"></p>${feedback('errors')}
<div class="table-wrap" tabindex="0" aria-label="서버 오류 로그"><table><thead><tr><th>발생 시각</th><th>작업</th><th>오류 유형·코드</th><th>발생 위치</th><th>원인</th><th>연결 ID</th></tr></thead><tbody id="errors-rows"></tbody></table></div>${pager('errors')}</section>
<section id="basis" hidden>
<h2 id="basis-title" tabindex="-1">집계 근거·실행 이력</h2>
<form id="basis-filter"><label>집계 대상일 (서울) <input name="date" type="date" required></label><button>조회</button></form>
<p id="basis-window"></p><p>해당 날짜에 저장된 공식 완주 중 코스별 현재 공식 버전과 일치하는 기록을 집계합니다.</p>
<section><h3>집계에 사용한 공식 완주</h3><ul id="evidence-versions"></ul>
${feedback('evidence')}<div class="table-wrap" tabindex="0" aria-label="공식 완주 원본"><table>
<thead><tr><th>완주 시각 (KST)</th><th>코스</th><th>공식 시간</th><th>원본 플레이 ID</th></tr></thead><tbody id="evidence-rows"></tbody></table></div>${pager('evidence')}</section>
<section><h3>집계 실행 이력</h3>${feedback('runs')}
<div class="table-wrap" tabindex="0" aria-label="집계 실행 이력"><table><thead><tr><th>종료 시각 (KST)</th><th>실행 계기</th><th>결과</th><th>연결 정보</th></tr></thead><tbody id="runs-rows"></tbody></table></div>${pager('runs')}</section>
</section>
<dialog id="detail" aria-labelledby="detail-title"><form method="dialog"><button>닫기</button></form>
<h2 id="detail-title">요청 상세</h2><p id="detail-status" role="status"></p><button id="detail-retry" hidden>다시 시도</button>
<div id="detail-content"></div></dialog>
<div id="monitor" hidden>
<section><h2>자동 점검과 알림</h2><button id="monitor-run">지금 점검</button>
<p id="monitor-feedback" role="status"></p>
<dl class="admin-metrics">
<div><dt>자동화</dt><dd id="monitor-automation">—</dd></div>
<div><dt>점검 상태</dt><dd id="monitor-status">—</dd></div>
<div><dt>마지막 시도</dt><dd id="monitor-attempt">—</dd></div>
<div><dt>마지막 성공</dt><dd id="monitor-success">—</dd></div>
<div><dt>다음 예정</dt><dd id="monitor-next">—</dd></div>
</dl></section>
<section aria-labelledby="report-title"><h2 id="report-title">운영 보고서 자동 작성</h2>
<p>게임의 공식 완주 기록을 모아 오늘 보고서를 2분마다 갱신하고, 다음 날 00:10에 전날 보고서를 마감합니다. PC·WSL·n8n과 연결 프로그램이 실행 중이어야 합니다.</p>
<dl class="admin-metrics"><div><dt>보고서 전송 상태</dt><dd id="report-status">—</dd></div>
<div><dt>최근 전송 결과 시각</dt><dd id="report-result">—</dd></div>
<div><dt>마지막 전송 성공</dt><dd id="report-success">—</dd></div></dl>
<p id="report-message" role="status"></p>
<a href="https://docs.google.com/spreadsheets/d/1nH4ZRhHzFIlb_cM5LgZZ9rmpHfmC7OKWkMpCDRRvaWs/edit#gid=0" target="_blank" rel="noopener noreferrer">운영 보고서 열기 ↗</a></section>
<section><h2>확인할 문제</h2><div id="monitor-open"></div></section>
<section><h2>해결 이력</h2><div id="monitor-resolved"></div></section>
<section><h2>최근 실행 이력</h2><ul id="monitor-history"></ul></section>
</div>
</main><script type="module" src="/admin-ui.js"></script></body></html>`;
