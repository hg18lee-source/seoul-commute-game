import { randomUUID } from 'node:crypto';

const safeName = value => typeof value === 'string' && /^[A-Za-z][A-Za-z0-9_.]{0,79}$/.test(value)
  ? value : 'Error';
const safeCode = value => typeof value === 'string' && /^[A-Za-z0-9_.-]{1,40}$/.test(value)
  ? value : null;

export function errorSummary(error) {
  const errorType = safeName(error?.name);
  const errorCode = safeCode(error?.code);
  const sourceLine = String(error?.stack ?? '').split('\n').slice(1)
    .map(line => line.match(/([^\\/\s()]+\.m?js):(\d+):\d+\)?$/))
    .find(Boolean);
  const source = sourceLine ? `${sourceLine[1]}:${sourceLine[2]}` : null;
  let reason = errorCode ?? errorType;
  if (errorCode === 'ECONNREFUSED' || errorCode === '08006') reason = '데이터베이스 연결 거부';
  else if (errorCode === 'ETIMEDOUT' || errorCode === '57014') reason = '요청 처리 시간 초과';
  else if (errorCode === '23505') reason = '중복 데이터 제약 위반';
  else if (errorCode?.startsWith('08')) reason = '데이터베이스 연결 오류';
  else if (errorCode?.startsWith('23')) reason = '데이터 무결성 제약 위반';
  else if (errorCode?.startsWith('42')) reason = '데이터베이스 쿼리 오류';
  else if (!errorCode) reason = errorType === 'Error' ? '분류되지 않은 서버 오류' : `서버 오류 유형: ${errorType}`;
  return {errorType, errorCode, source, reason};
}

export async function logError(db, {requestId, playId = null, runId = null, at, action, error}) {
  const summary = errorSummary(error);
  await db.query(`INSERT INTO commute_errors
    (id,request_id,play_id,run_id,occurred_at,action,error_type,error_code,source,reason)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
  [randomUUID(), requestId, playId, runId, new Date(at), action, summary.errorType,
    summary.errorCode, summary.source, summary.reason]);
  return summary;
}
