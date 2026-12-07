import { allow, block, pageNumber, uuid } from './plays.mjs';
import { courses } from './rules.mjs';

export async function audit(db, ctx, result, duration) {
  const calls=ctx.external??[];
  await db.query(
    'INSERT INTO commute_audit(id,at,user_id,action,method,http_status,outcome,reason,duration_ms,play_id,cache_hit,external_calls,external_failures) '+
    'VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)',
    [ctx.id,new Date(ctx.at),ctx.user?.id??null,ctx.action,ctx.method,result.status,result.outcome,result.reason,
      Math.max(0,Math.round(duration)),ctx.playId??null,ctx.cached??null,calls.length,calls.filter(call=>call.result!=='ok').length]);
  for (const [i,call] of calls.entries()) {
    await db.query('INSERT INTO commute_upstream(request_id,call_number,provider,operation,at,duration_ms,http_status,result) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
      [ctx.id,i+1,call.provider,call.operation,new Date(call.at),call.duration,call.status,call.result]);
  }
}

const fields='a.id,a.at,a.user_id,u.nickname,a.action,a.method,a.http_status,a.outcome,a.reason,a.duration_ms,'+
  'a.play_id,a.cache_hit,a.external_calls,a.external_failures';
const outcomes=['ALLOW','BLOCK','FAIL'];

function requestCursor(value) {
  if (!value) return undefined;
  const [at,id,extra]=value.split(',');
  const date=new Date(at);
  if (extra!==undefined||!uuid(id)||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(at)
    ||!Number.isFinite(date.getTime())||date.toISOString().slice(0,23)!==at.slice(0,23)) return undefined;
  return [at,id];
}

export async function dashboard(db,url,actions) {
  const p=url.searchParams, from=p.get('from'), to=p.get('to'), action=p.get('action'),
    outcome=p.get('outcome'), user=p.get('user'), course=p.get('course'), search=p.get('search')?.trim(),
    includeAdmin=p.get('includeAdmin')==='1', page=pageNumber(url);
  const before=p.get('before'), cursor=requestCursor(before);
  if (before!==null&&!cursor) return block(400,'filter');
  const now=new Date();
  const lastWeek=new Date(now.getTime()-7*86400000);
  const isoDay=/^\d{4}-\d{2}-\d{2}$/;
  if ([from,to].some(day=>day&&(!isoDay.test(day)||!Number.isFinite(Date.parse(day))))
      ||(user&&!uuid(user))||(action&&!actions.includes(action))||(outcome&&!outcomes.includes(outcome))
      ||(course&&!Object.hasOwn(courses,course))||(search&&search.length>80)) return block(400,'filter');
  const data=[from ? new Date(from+'T00:00:00+09:00') : lastWeek,
    to ? new Date(Date.parse(to+'T00:00:00+09:00')+86400000) : now];
  if (data[0]>=data[1]) return block(400,'filter');
  let where='a.at >= $1 AND a.at < $2';
  for (const [field,value] of [['user_id',user],['action',action],['outcome',outcome]]) {
    if (value) {data.push(value);where+=' AND a.'+field+'=$'+data.length;}
  }
  if (search) {
    data.push('%'+search+'%');
    where+=' AND (a.id::text ILIKE $'+data.length+' OR coalesce(a.play_id::text,\'\') ILIKE $'+data.length+')';
  }
  if (course) {
    data.push(course);
    where+=' AND (a.play_id IS NULL OR EXISTS (SELECT 1 FROM commute_plays p WHERE p.id=a.play_id AND p.course=$'+data.length+'))';
  }
  const usageWhere=includeAdmin ? where : where+" AND a.action NOT LIKE 'admin-%' AND a.action<>'audit-prune' AND a.action NOT LIKE 'monitor-%'";
  const join=' FROM commute_audit a LEFT JOIN commute_users u ON a.user_id=u.id WHERE '+usageWhere;
  const {rows:[users]}=await db.query('SELECT count(*) FILTER (WHERE created_at >= $1 AND created_at < $2)::int AS signups '+
    'FROM commute_users',data.slice(0,2));
  const {rows:[metrics]}=await db.query(
    "SELECT count(*)::int AS requests,count(*) FILTER (WHERE a.outcome='ALLOW')::int AS allowed,"+
    "count(*) FILTER (WHERE a.outcome='BLOCK')::int AS blocked,count(*) FILTER (WHERE a.outcome='FAIL')::int AS failed,"+
    "count(*) FILTER (WHERE a.http_status>=500)::int AS server_errors,"+
    "count(*) FILTER (WHERE a.action='transit')::int AS transit_requests,count(*) FILTER (WHERE a.cache_hit)::int AS cache_hits,"+
    'COALESCE(sum(a.external_calls),0)::int AS external_calls,COALESCE(sum(a.external_failures),0)::int AS external_failures,'+
    'COALESCE(round(percentile_cont(0.95) WITHIN GROUP (ORDER BY a.duration_ms))::int,0) AS p95_ms'+join,data);
  const {rows:byAction}=await db.query('SELECT a.action,count(*)::int AS count'+join+' GROUP BY a.action ORDER BY count DESC,a.action',data);
  const {rows:byUser}=await db.query('SELECT a.user_id,u.nickname,count(*)::int AS count'+join+
    ' GROUP BY a.user_id,u.nickname ORDER BY count DESC,a.user_id LIMIT 26 OFFSET $'+(data.length+1),[...data,(page-1)*25]);
  const boundary=cursor ? ' AND (a.at < $'+(data.length+1)+' OR (a.at = $'+(data.length+1)+
    ' AND a.id > $'+(data.length+2)+'))' : '';
  const offset=cursor ? '' : ' OFFSET $'+(data.length+1);
  const {rows}=await db.query("SELECT "+fields+
    ",to_char(a.at AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') || ',' || a.id AS cursor"+join+
    boundary+' ORDER BY a.at DESC,a.id LIMIT 26'+offset,[...data,...(cursor ?? [(page-1)*25])]);
  const journeyParams=[data[0],data[1]];
  let journeyWhere='started_at >= $1 AND started_at < $2';
  if (course) {journeyParams.push(course);journeyWhere+=' AND course=$3';}
  else {journeyParams.push(Object.keys(courses));journeyWhere+=' AND course=ANY($3::text[])';}
  const {rows:journey}=await db.query(`SELECT course,count(*)::int AS started,
    count(*) FILTER (WHERE status='success')::int AS completed,
    count(*) FILTER (WHERE status='active')::int AS active,
    count(*) FILTER (WHERE status='cancelled')::int AS cancelled,
    count(*) FILTER (WHERE status='invalid')::int AS invalid
    FROM commute_plays WHERE ${journeyWhere} GROUP BY course ORDER BY course`,journeyParams);
  const {rows:[activeUsers]}=await db.query('SELECT count(DISTINCT user_id)::int AS total FROM commute_plays WHERE '+journeyWhere,journeyParams);
  return allow({users:users.signups,activeUsers:activeUsers.total,metrics,journey:journey.map(row=>({...row,
    completion_rate:row.started?Math.round(row.completed*1000/row.started)/10:0})),byAction,byUser:byUser.slice(0,25),
    rows:rows.slice(0,25).map(({cursor,...row})=>row), page,next:rows.length>25||byUser.length>25,
    nextCursor:rows.length>25?rows[24].cursor:null,
    nextRequests:rows.length>25,nextUsers:byUser.length>25,actions,includeAdmin,
    period:{from:data[0].toISOString(),to:data[1].toISOString()}},200,'admin_view');
}

export const serverErrorRows=`WITH issue_rows AS (
    SELECT coalesce(e.id,a.id) AS id,a.id AS request_id,coalesce(e.play_id,a.play_id) AS play_id,e.run_id,
      a.at AS occurred_at,coalesce(e.action,a.action) AS action,coalesce(e.error_type,'HTTPError') AS error_type,
      coalesce(e.error_code,'HTTP_'||a.http_status::text) AS error_code,coalesce(e.source,'API /api/'||a.action) AS source,
      coalesce(e.reason,'서버가 HTTP '||a.http_status::text||' 응답 · '||a.reason) AS reason,
      a.user_id,a.outcome,p.course
    FROM commute_audit a
    LEFT JOIN LATERAL (SELECT x.* FROM commute_errors x WHERE x.request_id=a.id ORDER BY x.occurred_at DESC LIMIT 1) e ON true
    LEFT JOIN commute_plays p ON p.id=coalesce(e.play_id,a.play_id)
    WHERE a.http_status>=500
    UNION ALL
    SELECT e.id,e.request_id,e.play_id,e.run_id,e.occurred_at,e.action,e.error_type,e.error_code,e.source,e.reason,
      a.user_id,a.outcome,p.course
    FROM commute_errors e LEFT JOIN commute_audit a ON a.id=e.request_id
    LEFT JOIN commute_plays p ON p.id=e.play_id
    WHERE NOT EXISTS (SELECT 1 FROM commute_audit a2 WHERE a2.id=e.request_id AND a2.http_status>=500)
  )`;

export async function errorLog(db,url,actions) {
  const p=url.searchParams, from=p.get('from'), to=p.get('to'), search=p.get('search')?.trim(),
    course=p.get('course'),action=p.get('action'),outcome=p.get('outcome'),user=p.get('user'),
    includeAdmin=p.get('includeAdmin')==='1',page=pageNumber(url);
  const isoDay=/^\d{4}-\d{2}-\d{2}$/;
  if ([from,to].some(day=>day&&(!isoDay.test(day)||!Number.isFinite(Date.parse(day)))) || (search&&search.length>80)
      ||(course&&!Object.hasOwn(courses,course))||(action&&!actions.includes(action)&&action!=='completion-aggregate')
      ||(outcome&&!outcomes.includes(outcome))||(user&&!uuid(user)))
    return block(400,'filter');
  const now=new Date(), lastWeek=new Date(now.getTime()-7*86400000);
  const values=[from?new Date(from+'T00:00:00+09:00'):lastWeek,to?new Date(Date.parse(to+'T00:00:00+09:00')+86400000):now];
  if (values[0]>=values[1]) return block(400,'filter');
  let where='occurred_at >= $1 AND occurred_at < $2';
  for (const [field,value] of [['action',action],['outcome',outcome],['user_id',user],['course',course]]) {
    if(value){values.push(value);where+=field==='course'
      ? ' AND ('+field+'=$'+values.length+' OR '+field+' IS NULL)'
      : ' AND '+field+'=$'+values.length;}
  }
  if (!includeAdmin) where+=" AND action NOT LIKE 'admin-%' AND action<>'audit-prune'";
  if (search) {values.push('%'+search+'%');where+=' AND (request_id::text ILIKE $'+values.length+
    ' OR play_id::text ILIKE $'+values.length+' OR run_id::text ILIKE $'+values.length+
    ' OR error_code ILIKE $'+values.length+' OR source ILIKE $'+values.length+' OR reason ILIKE $'+values.length+')';}

  const offset=values.length+1;
  const {rows}=await db.query(`${serverErrorRows} SELECT id,request_id,play_id,run_id,occurred_at,action,error_type,error_code,source,reason`+
    ' FROM issue_rows WHERE '+where+' ORDER BY occurred_at DESC,id DESC LIMIT 26 OFFSET $'+offset,
  [...values,(page-1)*25]);
  const {rows:[summary]}=await db.query(`${serverErrorRows} SELECT count(*)::int AS total,
    count(*) FILTER (WHERE occurred_at >= now()-interval '24 hours')::int AS last_24h FROM issue_rows WHERE `+where,values);
  return allow({rows:rows.slice(0,25),page,next:rows.length>25,summary},200,'admin_errors');
}

export async function detail(db,url) {
  const id=url.searchParams.get('id');
  if (!uuid(id)) return block(400,'request_id');
  const {rows:[request]}=await db.query('SELECT '+fields+
    ' FROM commute_audit a LEFT JOIN commute_users u ON a.user_id=u.id WHERE a.id=$1',[id]);
  if (!request) return block(404,'request_not_found');
  const {rows:external}=await db.query('SELECT call_number,provider,operation,at,duration_ms,http_status,result FROM commute_upstream WHERE request_id=$1 ORDER BY call_number',[id]);
  const {rows:[play]}=request.play_id?await db.query('SELECT id,course,rules,status,started_at,seen_at,invalid_reason FROM commute_plays WHERE id=$1',[request.play_id]):{rows:[]};
  return allow({request,external,play:play??null},200,'admin_detail');
}

export async function prune(db, days) {
  await db.query("UPDATE commute_plays SET status='invalid',invalid_reason='connection_lost' WHERE status='active' AND seen_at<=now()-interval '10 seconds'");
  const {rowCount}=await db.query("DELETE FROM commute_audit WHERE at<now()-$1*interval '1 day'",[days]);
  await db.query("DELETE FROM commute_progress WHERE received_at<now()-$1*interval '1 day'",[days]);
  return rowCount;
}
