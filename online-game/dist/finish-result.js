export function timeText(seconds) {
  const tenths=Math.round(seconds*10);
  return String(Math.floor(tenths/600)).padStart(2,'0')+':' +
    String(Math.floor(tenths/10)%60).padStart(2,'0')+'.'+tenths%10;
}

const phases=[['walk','도보 구간'],['wait','탑승 지점 대기'],['ride','탑승']];

export function splitActiveTime(activeTenths, timing) {
  const total=phases.reduce((sum,[key])=>sum+(timing?.[key]??0),0);
  if (!Number.isInteger(activeTenths)||activeTenths<0||!(total>0)) return null;
  let elapsed=0, previous=0;
  return phases.map(([key,label])=>{
    elapsed+=timing[key]??0;
    const boundary=Math.round(elapsed/total*activeTenths);
    const tenths=boundary-previous;
    previous=boundary;
    return {label,tenths};
  });
}

export function finishResult(result, timing, collisions) {
  const {tenths,previousBest,penaltyTenths}=result;
  const difference=tenths-previousBest;
  const comparison=previousBest===null?'같은 규칙 첫 완주 · 비교할 이전 기록 없음':
    previousBest===undefined?'이전 최고 기록 미집계':
    difference<0?`개인 최고 기록 갱신 · ${timeText(-difference/10)} 단축`:
    '신기록 갱신 실패';
  const row=(label,value)=>`<div><dt>${label}</dt><dd>${value}</dd></div>`;
  const recordedPenalty=Number.isInteger(penaltyTenths);
  return `<section class="result"><h2>도착</h2>
    <div class="time-label">이번 공식 기록</div><div class="time-main">${timeText(tenths/10)}</div>
    <p class="result-comparison">${comparison}</p>
    <dl class="result-breakdown">
      ${row('이전 개인 최고',Number.isInteger(previousBest)?timeText(previousBest/10):previousBest===null?'없음':'미집계')}
      ${row('NPC 충돌 패널티',recordedPenalty?`${Number.isInteger(collisions)?collisions+'회 · ':''}+${timeText(penaltyTenths/10)}`:'미집계')}
    </dl>
    <p class="result-tip">다음에는 보행자와 간격을 두고 충돌 패널티를 줄여 보세요.</p></section><div id="dialog-actions" class="button-row result-actions"></div>`;
}
