import { serverErrorRows } from './audit.mjs';
import { transaction } from './db.mjs';
import { completionOverview, seoulDate } from './daily-completions.mjs';

const interval = 120_000;
const grace = 300_000;
const errorWindow = 900_000;

async function errorCount(db, from, to) {
  const { rows: [row] } = await db.query(`${serverErrorRows}
    SELECT count(*)::int AS count FROM issue_rows
    WHERE occurred_at >= $1 AND occurred_at < $2
      AND action NOT IN ('monitor-check','monitor-report','monitor-receipt','admin-monitor-run')`, [from, to]);
  return row.count;
}

export async function dailyReport(db, date, at) {
  const start = Date.parse(date + 'T00:00:00+09:00');
  const summary = await completionOverview(db, date);
  return {
    date, status: date === seoulDate(at) ? 'in-progress' : 'final', updatedAt: new Date(at), zone: summary.zone, basis: 'official-current-rules-records',
    count: summary.count,
    byCourse: summary.byCourse.map(({ course, rules, count, fastest }) => ({
      course, rules, count, fastestTenths: fastest?.tenths ?? null,
    })),
    errors: await errorCount(db, new Date(start), new Date(start + 86_400_000)),
  };
}

async function updateIssue(db, kind, detected, evidence, now, scope = '') {
  if (detected === null) return;
  if (!detected) {
    await db.query('UPDATE commute_monitor_issues SET resolved_at=$2 WHERE kind=$1 AND scope=$3 AND resolved_at IS NULL', [kind, now, scope]);
    return;
  }
  await db.query(`
    INSERT INTO commute_monitor_issues(kind,first_at,last_at,evidence,scope) VALUES($1,$2,$2,$3,$4)
    ON CONFLICT (kind,scope) WHERE resolved_at IS NULL DO UPDATE SET
      last_at=excluded.last_at, evidence=excluded.evidence, detections=commute_monitor_issues.detections+1`,
  [kind, now, evidence, scope]);
}

async function aggregateEvidence(db, date) {
  const summary = await completionOverview(db, date);
  const mismatch = !summary.matchesLastRun && (summary.count > 0 || Boolean(summary.lastSuccessAt));
  return { date, count: summary.count, mismatch };
}

export async function runMonitor(pool, key, source, at) {
  const now = new Date(at);
  await transaction(pool,db => db.query(`
    INSERT INTO commute_monitor_runs(run_key,source,attempted_at) VALUES($1,$2,$3)
    ON CONFLICT DO NOTHING`, [key,source,now]));
  return transaction(pool,async db => {
    await db.query('SELECT pg_advisory_xact_lock(624023083)');
    const { rows: [previous] } = await db.query('SELECT attempted_at,sequence,result FROM commute_monitor_runs WHERE run_key=$1', [key]);
    if (previous.result) return previous.result;
    // A newer committed run owns the current verdict. Leave an interrupted older run visible.
    const { rowCount: superseded } = await db.query(`
      SELECT 1 FROM commute_monitor_runs WHERE (attempted_at,sequence) > ($1,$2) AND finished_at IS NOT NULL LIMIT 1`,
    [previous.attempted_at,previous.sequence]);
    if (superseded) return {success:false,server:'check_failed'};
    await db.query('SAVEPOINT monitor_queries');
    let result;
    try {
      await db.query("SET LOCAL statement_timeout = '2500ms'");
      const { rows: [prior] } = await db.query(`
        SELECT result FROM commute_monitor_runs
        WHERE result->>'success'='true' ORDER BY finished_at DESC,sequence DESC LIMIT 1`);
      const dates = new Set([seoulDate(at),seoulDate(at - 86_400_000)]);
      for (const day of prior?.result.aggregates ?? []) if (day.mismatch) dates.add(day.date);
      const aggregates = [];
      for (const date of dates) {
        const day = await aggregateEvidence(db,date);
        const last = prior?.result.aggregates.find(item => item.date === date && item.mismatch);
        const since = day.mismatch ? last?.since ?? at : null;
        aggregates.push({...day,since,pending:day.mismatch && at - since < grace});
      }
      const errors = await errorCount(db, new Date(at - errorWindow), now);
      for (const day of aggregates) {
        await updateIssue(db,'aggregate',day.pending ? null : day.mismatch,
          {days:[day],graceMinutes:grace / 60_000},now,day.date);
      }
      await updateIssue(db,'errors',errors > 0,{count:errors,windowMinutes:errorWindow / 60_000},now);
      const { rows } = await db.query("SELECT DISTINCT kind FROM commute_monitor_issues WHERE resolved_at IS NULL AND kind <> 'server' ORDER BY kind");
      result = {success:true,server:'responding',issues:rows.map(row => row.kind),errors,aggregates};
    } catch {
      await db.query('ROLLBACK TO SAVEPOINT monitor_queries');
      result = {success:false,server:'check_failed'};
    }
    await db.query('RELEASE SAVEPOINT monitor_queries');
    await db.query('UPDATE commute_monitor_runs SET finished_at=clock_timestamp(),result=$2 WHERE run_key=$1', [key,result]);
    return result;
  });
}

export async function recordMonitorReceipt(db, body) {
  const at = new Date(body.at);
  const {rowCount} = await db.query(`INSERT INTO commute_monitor_receipts(event_key,kind,status,occurred_at)
    VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`, [body.kind + ':' + body.key,body.kind,body.status,at]);
  if (!rowCount || !['outage','recovery'].includes(body.kind)) return;
  await db.query('SELECT pg_advisory_xact_lock(624023083)');
  const {rows:[latest]} = await db.query(`
    SELECT event_key FROM commute_monitor_receipts WHERE kind IN ('outage','recovery')
    ORDER BY occurred_at DESC,event_key DESC LIMIT 1`);
  if (latest.event_key !== body.kind + ':' + body.key) return;
  await updateIssue(db,'server',body.kind === 'outage',{failures:2},at);
  if (body.kind === 'outage') {
    await db.query(`UPDATE commute_monitor_issues SET first_at=least(first_at,$1), detections=greatest(detections,$2)
      WHERE kind='server' AND resolved_at IS NULL`, [new Date(body.firstAt),body.detections]);
  }
}

export async function monitorView(db, config, at) {
  const { rows: runs } = await db.query('SELECT source,attempted_at,finished_at,result FROM commute_monitor_runs ORDER BY attempted_at DESC,sequence DESC LIMIT 20');
  const { rows: [latest] } = await db.query("SELECT finished_at FROM commute_monitor_runs WHERE result->>'success'='true' ORDER BY finished_at DESC,sequence DESC LIMIT 1");
  const { rows: issues } = await db.query(`
    SELECT id,kind,first_at,last_at,detections,evidence,acknowledged_at,resolved_at
    FROM commute_monitor_issues ORDER BY (resolved_at IS NULL) DESC,last_at DESC LIMIT 30`);
  const { rows: receipts } = await db.query(`
    SELECT kind,status,occurred_at FROM commute_monitor_receipts ORDER BY occurred_at DESC LIMIT 20`);
  const { rows: [heartbeat] } = await db.query(`
    SELECT status,occurred_at FROM commute_monitor_receipts WHERE kind='heartbeat' ORDER BY occurred_at DESC LIMIT 1`);
  const {rows:[sheet]} = await db.query(`
    SELECT max(occurred_at) AS last_result_at,
      max(occurred_at) FILTER (WHERE status='success') AS last_success_at,
      (array_agg(status ORDER BY occurred_at DESC,event_key DESC))[1] AS latest_status
    FROM commute_monitor_receipts WHERE kind='sheets'`);
  const sheetStatus = !sheet.last_result_at ? 'waiting'
    : sheet.latest_status === 'disabled' ? 'disabled' : sheet.latest_status === 'failed' ? 'failed'
    : !sheet.last_success_at ? 'waiting'
    : at - sheet.last_success_at.getTime() >= grace ? 'delayed' : 'success';
  const report = {status:sheetStatus,lastResultAt:sheet.last_result_at,lastSuccessAt:sheet.last_success_at};
  const fresh = heartbeat?.status === 'success' && at - heartbeat.occurred_at.getTime() < grace;
  const automation = config.monitorMode === 'disabled' || heartbeat?.status === 'disabled' ? 'disabled'
    : !(config.monitorSecret?.length >= 32) || !(config.reportSecret?.length >= 32) || config.monitorSecret === config.reportSecret || !heartbeat || heartbeat.status === 'failed' ? 'setup' : fresh ? 'active' : 'delayed';
  const last = runs[0];
  const lastProbe = receipts.find(row => row.kind === 'probe');
  const newerProbe = lastProbe && (!last || lastProbe.occurred_at > last.attempted_at);
  const status = issues.some(issue => issue.kind === 'server' && !issue.resolved_at) ? 'issues'
    : newerProbe || !last?.result?.success || at - last.attempted_at.getTime() >= grace || automation === 'delayed'
    ? 'delayed' : issues.some(issue => !issue.resolved_at) ? 'issues' : 'normal';
  return { automation, status, report, lastAttemptAt: newerProbe ? lastProbe.occurred_at : last?.attempted_at ?? null, lastSuccessAt: latest?.finished_at ?? null,
    nextAt: automation === 'active' ? new Date(Math.floor(at / interval) * interval + interval) : null, issues, runs, receipts };
}
