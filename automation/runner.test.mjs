import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { openRunner, smokeMessage, smokeRow, validateReport, localizeReportRows } from './runner.mjs';

const report = {
  date:'2026-12-06',updatedAt:'2026-12-06T15:10:00Z',zone:'Asia/Seoul',basis:'official-current-rules-records',
  count:1,errors:0,
  byCourse:[
    {course:'gongdeok-chungjeongno-office-walk',rules:'rail-1',count:1,fastestTenths:123},
    {course:'gongdeok-chungjeongno-260-office-walk',rules:'bus-1',count:0,fastestTenths:null},
  ],
};

test('daily summary distinguishes a zero count from an absent best time', () => {
  const rows = validateReport(report, report.date);
  assert.equal(rows[1][5],0);
  assert.equal(rows[1][6],'');
  assert.throws(() => validateReport({...report,count:0},report.date),/report_total/);
  assert.throws(() => validateReport(null,report.date),/report_schema/);
});

test('runner serializes report writes and preserves incidents, retries, and receipts across restarts', async t => {
  const dir = mkdtempSync(join(tmpdir(),'commute-runner-'));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  const key = join(dir,'fixture.json');
  const {privateKey} = generateKeyPairSync('rsa',{modulusLength:2048});
  writeFileSync(key,JSON.stringify({client_email:'fixture@example.test',private_key:privateKey.export({type:'pkcs8',format:'pem'})}));
  const channel = '123456789012345678';
  const config = {state:join(dir,'runner.sqlite'),game:'https://game.example.test',
    monitorToken:'check-fixture',reportToken:'report-fixture',discordToken:'bot-fixture',
    discordChannel:channel,googleKey:key,sheetId:'mock',sheetName:'Daily'};
  let now = Date.parse('2026-12-06T15:10:00Z');
  let network = true, reportWorks = true, discordFails = true, errors = 0;
  let discordCalls = 0, rows = [], updates = 0, checks = 0;
  const messages = [], receipts = [];
  const fetcher = async (input, options) => {
    const url = new URL(input);
    const body = typeof options.body === 'string' ? JSON.parse(options.body) : null;
    const ok = data => Response.json(data);
    if (url.host === 'game.example.test') {
      if (url.pathname.endsWith('/monitor-report')) {
        assert.equal(options.headers.Authorization,'Bearer report-fixture');
        return reportWorks ? ok(report) : new Response(null,{status:503});
      }
      if (!network) throw new TypeError('mock network down');
      if (url.pathname.endsWith('/monitor-check')) {
        checks++;
        assert.equal(options.headers.Authorization,'Bearer check-fixture');
        return ok({success:true,server:'responding',issues:errors ? ['errors'] : [],errors,aggregates:[]});
      }
      receipts.push(body);
      return ok({});
    }
    if (url.host === 'discord.com') {
      if (!body) return ok({id:channel});
      discordCalls++;
      if (discordFails) return new Response(null,{status:500});
      messages.push(body);
      return ok({id:String(discordCalls)});
    }
    if (url.host === 'oauth2.googleapis.com') return ok({access_token:'mock-access'});
    if (options.method === 'POST') rows.push(...body.values);
    else if (options.method === 'PUT') updates++;
    else return ok({values:[['key'],...rows.map(row => [row[0]])]});
    return ok({});
  };
  const open = () => openRunner(config,{fetcher,now:() => now});
  let runner = open();
  t.after(() => runner.close());
  const tick = async () => { now += 120_000; return runner.run('check'); };
  reportWorks = false;
  assert.equal((await runner.run('report')).complete,false);
  assert.equal(rows.length,0);
  reportWorks = true;
  await tick();
  assert.equal(rows.length,2);
  assert.equal((await runner.run('report',report.date)).complete,true);
  assert.equal(updates,2);
  assert.equal(rows.length,2);

  errors = 2;
  const priorChecks = checks;
  now += 120_000;
  await Promise.all([runner.run('check'),runner.run('check')]);
  assert.equal(checks,priorChecks+1);
  assert.equal(discordCalls,1);
  runner.close();
  runner = open();
  discordFails = false;
  await tick();
  await tick();
  assert.equal(messages.length,1);
  errors = 0;
  await tick();
  await tick();
  assert.equal(messages.length,2);
  assert.match(messages[1].content,/복구/);
  assert.notEqual(messages[0].nonce,messages[1].nonce);

  network = false;
  assert.equal((await tick()).verdict,'unreachable');
  assert.equal(messages.length,2);
  await tick();
  assert.equal(messages.length,3);
  await tick();
  assert.equal(messages.length,3);
  now += 3 * 3_600_000;
  await tick();
  runner.close();
  runner = open();
  network = true;
  await tick();
  await tick();
  assert.equal(messages.length,4);
  assert.deepEqual(receipts.filter(event => ['outage','recovery'].includes(event.kind)).map(event => event.kind),
    ['outage','outage','recovery']);
  assert.ok(receipts.some(event => event.kind === 'discord' && event.status === 'failed'));
  assert.ok(receipts.some(event => event.kind === 'sheets' && event.status === 'success'));
  await Promise.all([runner.smoke('sheets'),runner.smoke('sheets'),runner.smoke('discord')]);
  runner.close();
  runner = open();
  await runner.smoke('discord');
  assert.deepEqual(rows.at(-1),smokeRow);
  assert.equal(rows.length,3);
  assert.equal(messages.length,5);
  assert.equal(messages.at(-1).content,smokeMessage);
});

test('today report rows carry an explicit provisional status and share the final upsert key', () => {
 const live=validateReport({...report,status:'in-progress'},report.date);
 const final=validateReport({...report,status:'final'},report.date);
 assert.equal(live[0][11],'in-progress');
 assert.equal(final[0][11],'final');
 assert.equal(live[0][0],final[0][0]);
});

test('a successful live job does not suppress the next day final report', async t => {
 const dir=mkdtempSync(join(tmpdir(),'commute-live-final-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const key=join(dir,'key.json');
 const {privateKey}=generateKeyPairSync('rsa',{modulusLength:2048});
 writeFileSync(key,JSON.stringify({client_email:'fixture@example.test',private_key:privateKey.export({type:'pkcs8',format:'pem'})}));
 let at=Date.parse('2026-12-06T03:00:00Z'), queries=0;
 const written=[];
 const runner=openRunner({state:join(dir,'state.sqlite'),game:'https://game.example.test',monitorToken:'m',reportToken:'r',googleKey:key,sheetId:'mock',sheetName:'Daily'}, {now:()=>at,fetcher:async(input,options={})=>{
  const url=new URL(input);
  if(url.pathname.endsWith('/monitor-report')) {queries++;return Response.json({...report,status:queries===1?'in-progress':'final'});}
  if(url.host==='game.example.test') return Response.json({});
  if(url.host==='oauth2.googleapis.com') return Response.json({access_token:'mock'});
  if(options.method==='POST'||options.method==='PUT'){written.push(...JSON.parse(options.body).values);return Response.json({});}
  return Response.json({values:[['key']]});
 }});
 t.after(()=>runner.close());
 assert.equal((await runner.run('report','2026-12-06')).complete,true);
 at=Date.parse('2026-12-06T15:10:00Z');
 assert.equal((await runner.run('report')).complete,true);
 assert.equal(queries,2);
 assert.equal(written[0][11],'집계 중');
 assert.equal(written[2][11],'마감');
});

test('Korean report display preserves machine keys, Seoul time, seconds and empty best values',()=>{
 const raw=validateReport({...report,status:'in-progress'},report.date);
 const rows=localizeReportRows(raw);
 assert.equal(rows[0][0],raw[0][0]);assert.equal(rows[0][2],'2026-12-07 00:10:00');
 assert.equal(rows[0][4],'지하철 5호선 · 공덕 → 충정로');assert.equal(rows[0][6],12.3);
 assert.equal(rows[1][6],'');assert.equal(rows[0][11],'집계 중');
 assert.equal(localizeReportRows(validateReport(report,report.date))[0][11],'마감');
});
