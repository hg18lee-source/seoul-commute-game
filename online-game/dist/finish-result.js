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
  const {tenths,previousBest,activeTenths,penaltyTenths}=result;
  const difference=tenths-previousBest;
  const comparison=previousBest===null?'같은 규칙 첫 완주 · 비교할 이전 기록 없음':
    previousBest===undefined?'이전 최고 기록 미집계':
    difference<0?`개인 최고 기록 갱신 · ${timeText(-difference/10)} 단축`:
    difference>0?`최고 기록 미갱신 · ${timeText(difference/10)} 증가`:'이전 최고 기록과 동일';
  const times=splitActiveTime(activeTenths,timing);
  const row=(label,value)=>`<div><dt>${label}</dt><dd>${value}</dd></div>`;
  const recordedPenalty=Number.isInteger(penaltyTenths);
  const tip=!times?'다음 완주에서 구간별 시간을 확인해 보세요.':
    penaltyTenths>0?'다음에는 보행자와 간격을 두고 충돌 추가 시간을 줄여 보세요.':
    '다음 완주에서 가장 길었던 '+times.reduce((a,b)=>a.tenths>=b.tenths?a:b).label+' 시간을 비교해 보세요.';
  return `<section class="result"><h2>도착</h2>
    <div class="time-label">이번 공식 기록</div><div class="time-main">${timeText(tenths/10)}</div>
    <p class="result-comparison">${comparison}</p>
    <dl class="result-breakdown">
      ${row('이전 개인 최고',Number.isInteger(previousBest)?timeText(previousBest/10):previousBest===null?'없음':'미집계')}
      ${row('기본 소요 시간',Number.isInteger(activeTenths)?timeText(activeTenths/10):'미집계')}
      ${phases.map(([,label],i)=>row(label,times?timeText(times[i].tenths/10):'미집계')).join('')}
      ${row('NPC 충돌 페널티',recordedPenalty?`${Number.isInteger(collisions)?collisions+'회 · ':''}+${timeText(penaltyTenths/10)}`:'미집계')}
    </dl>
    ${times?'<p>도보 구간에는 지도 확인과 일반 정지가 포함됩니다. 구간별 측정 시간은 서버의 기본 소요 시간에 맞춰 배분했습니다.</p>':''}
    <p class="result-tip">${tip}</p></section><div id="dialog-actions" class="button-row result-actions"></div>`;
}
