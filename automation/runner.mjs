import { createHash, sign } from 'node:crypto';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';

const interval = 120_000;
const dateFormat = new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'});
const basicHeaders = {'Content-Type':'application/json'};
export const smokeRow = ['monitor-smoke|v1','2000-01-01','',0,'TEST',0,'',0,'synthetic-test','smoke-v1','Asia/Seoul'];
export const smokeMessage = '[자동 점검 연결 테스트] 테스트 메시지입니다. 실제 장애나 복구를 의미하지 않습니다.';
const scoped = token => ({...basicHeaders, Authorization:'Bearer ' + token});
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');

export function validateReport(data, date) {
  if (data?.date !== date || data.zone !== 'Asia/Seoul' || data.basis !== 'official-current-rules-records'
    || !Number.isFinite(Date.parse(data.updatedAt)) || !Number.isSafeInteger(data.count) || data.count < 0
    || !Number.isSafeInteger(data.errors) || data.errors < 0 || !Array.isArray(data.byCourse)
    || data.byCourse.length !== 2) throw new Error('report_schema');
  const courses = new Set(['gongdeok-chungjeongno-office-walk','gongdeok-chungjeongno-260-office-walk']);
  for (const row of data.byCourse) {
    if (!courses.delete(row.course) || !/^[\w.-]{1,100}$/.test(row.rules)
      || !Number.isSafeInteger(row.count) || row.count < 0
      || (row.count === 0 ? row.fastestTenths !== null : !Number.isSafeInteger(row.fastestTenths) || row.fastestTenths < 1))
      throw new Error('report_schema');
  }
  if (data.byCourse.reduce((sum,row) => sum + row.count,0) !== data.count) throw new Error('report_total');
  return data.byCourse.map(row => [
    [date,row.course,row.rules].join('|'), date, data.updatedAt, data.count, row.course, row.count,
    row.fastestTenths ?? '', data.errors, data.basis, row.rules, data.zone, data.status ?? 'final',
  ]);
}

export function localizeReportRows(rows) {
  const stamp = new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
  const courses = {'gongdeok-chungjeongno-office-walk':'지하철 5호선 · 공덕 → 충정로','gongdeok-chungjeongno-260-office-walk':'버스 260번 · 공덕 → 충정로'};
  return rows.map(row => {
    const value=[...row];
    value[2]=stamp.format(new Date(row[2]));
    value[4]=courses[row[4]];
    value[6]=row[6] === '' ? '' : row[6] / 10;
    value[11]=row[11] === 'in-progress' ? '집계 중' : '마감';
    return value;
  });
}

export function openRunner(config, {fetcher = fetch, now = Date.now} = {}) {
  const db = new DatabaseSync(config.state);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=3000;
    CREATE TABLE IF NOT EXISTS state (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, kind TEXT NOT NULL, body TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0, next INTEGER NOT NULL, done INTEGER NOT NULL DEFAULT 0);`);
  const state = key => JSON.parse(db.prepare('SELECT value FROM state WHERE key=?').get(key)?.value ?? 'null');
  const save = (key,value) => db.prepare('INSERT INTO state VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
    .run(key,JSON.stringify(value));
  const add = (id,kind,body,at) => db.prepare('INSERT OR IGNORE INTO jobs (id,kind,body,next) VALUES(?,?,?,?)')
    .run(id,kind,JSON.stringify(body),at);
  const get = id => db.prepare('SELECT * FROM jobs WHERE id=?').get(id);
  const discordIdentity = createHash('sha256').update(JSON.stringify([config.discordChannel,config.discordToken])).digest('hex');
  const sheetIdentity = JSON.stringify([config.sheetId,config.sheetName]);
  const targets = [new URL(config.game).origin,config.discordChannel,config.sheetId,config.sheetName];
  if (JSON.stringify(state('targets') ?? targets) !== JSON.stringify(targets)) {
    db.close();
    throw new Error('automation_target_changed');
  }
  save('targets',targets);

  async function json(url, options = {}) {
    const res = await fetcher(url,{...options,redirect:'error',signal:AbortSignal.timeout(5000)});
    if (!res.ok) {
      const error = new Error('remote_http');
      error.status = res.status;
      if (res.status === 503 && new URL(url).origin === new URL(config.game).origin) {
        const body = await res.json().catch(() => null);
        error.setup = ['automation_disabled','automation_setup'].includes(body?.error);
      }
      error.retryAfter = Math.ceil(Number(res.headers.get('retry-after')) * 1000);
      throw error;
    }
    return res.json();
  }

  function game(path, token, body) {
    return json(new URL('/api/' + path,config.game),{
      headers:scoped(token), ...(body === undefined ? {} : {method:'POST',body:JSON.stringify(body)}),
    });
  }

  function receipt(kind, key, status, at, evidence = {}) {
    add('receipt:' + kind + ':' + key,'receipt',{kind,key,status,at,...evidence},at);
  }

  function monitorVerdict(issues, evidence, at, failureAt = at) {
    const prior = state('incident') ?? {};
    for (const [kind, symptom] of Object.entries(evidence)) {
      const incident = prior[kind];
      if (issues.includes(kind)) {
        if (incident?.active) {
          if (kind === 'server') prior[kind] = {...incident,lastAt:at,detections:Math.min(100000,incident.detections + 1)};
          continue;
        }
        const key = kind + ':' + at;
        const details = {key,kind,symptom,at:kind === 'server' ? failureAt : at,lastAt:at,detections:1,active:true};
        if (kind === 'server') receipt('outage',key,'success',at,{firstAt:failureAt,detections:1});
        add('open:' + key,'discord',{...details,recovered:false},at);
        prior[kind] = details;
      } else if (incident?.active) {
        if (kind === 'server') {
          if (incident.detections > 1) receipt('outage',incident.key + ':latest','success',incident.lastAt,
            {firstAt:incident.at,detections:incident.detections});
          receipt('recovery',incident.key,'success',at);
        }
        add('close:' + incident.key,'discord',{...incident,recovered:true,recoveredAt:at},at);
        prior[kind] = {...incident,active:false};
      }
    }
    save('incident',prior);
  }

  async function check(at) {
    const slot = Math.floor(at / interval);
    const previousSlot = state('checked');
    if (slot <= (previousSlot ?? -1)) return state('verdict');
    let result;
    let setup = false;
    let checkFailed = false;
    try {
      result = await game('monitor-check',config.monitorToken,{slot});
      if (result?.success === false && result.server === 'check_failed') {
        checkFailed = true;
        throw new Error('check_failed');
      }
      if (result?.success !== true || result.server !== 'responding' || !Array.isArray(result.issues)
        || !Number.isSafeInteger(result.errors) || !Array.isArray(result.aggregates)
        || result.aggregates.some(day => !/^\d{4}-\d{2}-\d{2}$/.test(day.date) || !Number.isSafeInteger(day.count)
          || typeof day.mismatch !== 'boolean' || typeof day.pending !== 'boolean')
        || result.issues.some(issue => !['aggregate','errors'].includes(issue)))
        throw new Error('check_schema');
    } catch (error) {
      setup = error.setup || [400,401,403,404,405].includes(error.status);
      result = undefined;
    }
    const discordVerified = state('discordVerified');
    if (result && config.discordToken && config.discordChannel &&
      (discordVerified?.identity !== discordIdentity || at - discordVerified.at > 1_800_000)) {
      try {
        const channel = await json(new URL('/api/v10/channels/' + config.discordChannel,'https://discord.com'),{
          headers:{Authorization:'Bot ' + config.discordToken},
        });
        if (channel.id === config.discordChannel) save('discordVerified',{identity:discordIdentity,at});
      } catch {
        // Channel access is checked again at the next scheduled probe.
      }
    }
    db.exec('BEGIN IMMEDIATE');
    try {
      const streak = result || setup || checkFailed ? 0 : (previousSlot === slot - 1 ? state('failures') ?? 0 : 0) + 1;
      const failureAt = streak > 1 ? state('failureAt') ?? at : at;
      save('failures',streak);
      save('failureAt',streak ? failureAt : null);
      if (!result && !setup && !checkFailed) receipt('probe',String(slot),'failed',at);
      if (result) {
        save('gameReachableAt',at);
        monitorVerdict(result.issues,{
          server:'게임 API 정상 응답',
          aggregate:'공식 완주 집계 불일치 · ' + result.aggregates.filter(day => day.mismatch && !day.pending)
            .map(day => day.date + ' ' + day.count + '건').join(', '),
          errors:'최근 15분 서버 오류 ' + result.errors + '건',
        },at);
        const lastReport = state('lastSheetSuccess');
        const verified = state('discordVerified');
        const ready = lastReport?.identity === sheetIdentity && at - lastReport.at < 27 * 3_600_000
          && state('discordWriteVerified') === discordIdentity
          && verified?.identity === discordIdentity && at - verified.at <= 1_800_000 && !state('discordFault');
        receipt('heartbeat',String(slot),ready ? 'success' : 'failed',at);
      } else if (!setup && !checkFailed && streak >= 2) {
        monitorVerdict(['server'],{server:'게임 점검 API가 2회 연속 실패했습니다.'},at,failureAt);
      }
      save('checked',slot);
      save('verdict',result ? 'checked' : setup ? 'setup' : checkFailed ? 'check_failed' : 'unreachable');
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    return state('verdict');
  }

  async function sendDiscord(id, details) {
    if (!config.discordToken || !config.discordChannel) throw new Error('discord_setup');
    const {kind,symptom,at,recovered,recoveredAt} = details;
    const states = {server:'서버 점검',aggregate:'공식 완주 집계',errors:'서버 오류'};
    const content = details.test ? smokeMessage : [
      (recovered ? '복구' : '문제 감지') + ' · ' + states[kind],
      '발생 시각 ' + new Date(at).toISOString(),
      recovered ? '복구 시각 ' + new Date(recoveredAt).toISOString() : null,
      '확인된 증상 ' + symptom,
      new URL('/administrator#monitor',config.game).href,
    ].filter(Boolean).join('\n');
    await json(new URL('/api/v10/channels/' + config.discordChannel + '/messages','https://discord.com'),{
      method:'POST',headers:{...basicHeaders,Authorization:'Bot ' + config.discordToken},
      body:JSON.stringify({content,allowed_mentions:{parse:[]},
        nonce:createHash('sha256').update(id).digest('hex').slice(0,25),enforce_nonce:true}),
    });
  }

  async function sheetsToken() {
    const account = JSON.parse(readFileSync(config.googleKey,'utf8'));
    const iat = Math.floor(now() / 1000);
    const assertion = encode({alg:'RS256',typ:'JWT'}) + '.' + encode({
      iss:account.client_email,scope:'https://www.googleapis.com/auth/spreadsheets',
      aud:'https://oauth2.googleapis.com/token',iat,exp:iat+300,
    });
    const token = await json('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({
      grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion:assertion + '.' + sign('RSA-SHA256',Buffer.from(assertion),account.private_key).toString('base64url'),
    })});
    return scoped(token.access_token);
  }

  async function report(date) {
    const response = await game('monitor-report?date=' + date,config.reportToken);
    save('gameReachableAt',now());
    return writeRows(localizeReportRows(validateReport(response,date)));
  }

  async function writeRows(rows) {
    if (!config.googleKey || !config.sheetId || !config.sheetName) throw new Error('sheets_setup');
    const headers = await sheetsToken();
    const name = "'" + config.sheetName.replaceAll("'","''") + "'!";
    const base = 'https://sheets.googleapis.com/v4/spreadsheets/' + config.sheetId + '/values/';
    const range = address => base + encodeURIComponent(name + address);
    const {values = []} = await json(range('A1:A'),{headers});
    if (values[0]?.[0] !== 'key') throw new Error('sheets_header');
    const pending = [];
    for (const row of rows) {
      const matches = values.flatMap((entry,index) => entry[0] === row[0] ? [index + 1] : []);
      if (matches.length > 1) throw new Error('sheets_duplicate');
      if (!matches.length) pending.push(row);
      else await json(range('A' + matches[0] + ':L' + matches[0]) + '?valueInputOption=RAW',
        {method:'PUT',headers,body:JSON.stringify({values:[row]})});
    }
    if (pending.length) await json(range('A:L') + ':append?valueInputOption=RAW&insertDataOption=INSERT_ROWS',
      {method:'POST',headers,body:JSON.stringify({values:pending})});
  }

  async function drain(at) {
    const receiptEligible = at - (state('gameReachableAt') ?? 0) <= interval;
    const jobs = db.prepare(`
      SELECT * FROM jobs WHERE done=0 AND next<=? AND (kind<>'receipt' OR ?=1)
      ORDER BY CASE kind WHEN 'discord' THEN 0 WHEN 'sheets' THEN 1 ELSE 2 END,rowid LIMIT 6`)
      .all(at,Number(receiptEligible));
    for (const job of jobs) {
      const body = JSON.parse(job.body);
      const attempt = job.attempts + 1;
      // Persist the attempt before sending so a crash cannot cause unlimited retries.
      db.prepare('UPDATE jobs SET attempts=?,next=? WHERE id=?').run(attempt,at+interval,job.id);
      const key = job.id;
      let failure;
      try {
        if (attempt > (job.kind === 'receipt' ? 30 : 3)) throw new Error('retry_limit');
        if (job.kind === 'discord') {
          const open = get('open:' + body.key);
          if (body.recovered && open?.done === 0) {
            db.prepare('UPDATE jobs SET attempts=?,next=? WHERE id=?').run(job.attempts,at+interval,job.id);
            continue;
          }
          await sendDiscord(job.id,body);
        } else if (job.kind === 'sheets') await report(body.date);
        else await game('monitor-receipt',body.kind === 'sheets' ? config.reportToken : config.monitorToken,body);
      } catch (error) {
        failure = error;
      }
      db.exec('BEGIN IMMEDIATE');
      try {
        if (!failure) {
          db.prepare('UPDATE jobs SET done=1 WHERE id=?').run(job.id);
          if (job.kind !== 'receipt') receipt(job.kind,key + ':' + attempt,'success',at);
          if (job.kind === 'sheets') save('lastSheetSuccess',{identity:sheetIdentity,at});
          if (job.kind === 'discord') {
            save('discordFault',false);
            save('discordWriteVerified',discordIdentity);
          }
        } else {
          const limit = job.kind === 'receipt' ? 30 : 3;
          const wait = Math.max(interval,failure.retryAfter || 0);
          db.prepare('UPDATE jobs SET done=?,next=? WHERE id=?').run(attempt >= limit ? -1 : 0,at+wait,job.id);
          if (job.kind !== 'receipt') receipt(job.kind,key + ':' + attempt,'failed',at);
          if (job.kind === 'discord') save('discordFault',true);
        }
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    }
  }

  let ongoing = Promise.resolve();
  return {
    run(kind, requestedDate) {
      const task = ongoing.then(async () => {
        const at = now();
        let job, verdict;
        if (kind === 'check') verdict = await check(at);
        else {
          const date = requestedDate ?? dateFormat.format(at - 86_400_000);
          const parsed = Date.parse(date + 'T00:00:00+09:00');
          if (!Number.isFinite(parsed) || dateFormat.format(parsed) !== date || date > dateFormat.format(at))
            throw new Error('report_date');
          job = 'sheets:' + (date === dateFormat.format(at) ? 'live:' : 'final:') + date;
          if (!get(job)) add(job,'sheets',{date},at);
          else if (requestedDate && get(job).done !== 0) {
            job += ':' + at;
            add(job,'sheets',{date},at);
          }
        }
        await drain(at);
        if (job) await drain(now());
        return job ? {complete:get(job).done === 1} : {complete:verdict === 'checked',verdict,discordDelivery:state('discordFault') ? 'failed' : 'clear'};
      });
      ongoing = task.catch(() => {});
      return task;
    },
    smoke(kind) {
      const task = ongoing.then(async () => {
        const target = kind === 'sheets' ? sheetIdentity : discordIdentity;
        const job = 'smoke:' + kind + ':' + createHash('sha256').update(target).digest('hex').slice(0,16);
        if (state(job)) return;
        if (kind === 'sheets') await writeRows([smokeRow]);
        else {
          await sendDiscord(job,{test:true});
          save('discordWriteVerified',discordIdentity);
        }
        save(job,true);
      });
      ongoing = task.catch(() => {});
      return task;
    },
    close() {db.close();},
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const env = process.env;
  const config = {
    state:env.COMMUTE_AUTOMATION_STATE, game:env.COMMUTE_GAME_URL, monitorToken:env.COMMUTE_MONITOR_TOKEN,
    reportToken:env.COMMUTE_REPORT_TOKEN, discordToken:env.COMMUTE_DISCORD_BOT_TOKEN,
    discordChannel:env.COMMUTE_DISCORD_CHANNEL, googleKey:env.COMMUTE_GOOGLE_KEY_FILE,
    sheetId:env.COMMUTE_SHEET_ID, sheetName:env.COMMUTE_SHEET_NAME,
  };
  const localToken = env.COMMUTE_RUNNER_TOKEN;
  const writes = env.COMMUTE_EXTERNAL_WRITES;
  if (env.COMMUTE_GAME_URL) {
    const game = new URL(env.COMMUTE_GAME_URL);
    if (game.username || game.password || game.search || game.hash
      || (game.protocol !== 'https:' && !(game.protocol === 'http:' && ['127.0.0.1','localhost'].includes(game.hostname))))
      throw new Error('game_origin');
  }
  if (!config.state || !config.game || !config.monitorToken || !config.reportToken || !localToken || localToken.length < 32)
    throw new Error('runner_setup');
  if (config.discordChannel && !/^\d{17,22}$/.test(config.discordChannel)) throw new Error('discord_channel');
  if (config.sheetId && !/^[\w-]+$/.test(config.sheetId)) throw new Error('sheet_id');
  const runner = openRunner(config);
  const server = createServer(async (req,res) => {
    res.setHeader('content-type','application/json');
    if (req.headers.authorization !== 'Bearer ' + localToken) {res.writeHead(403).end('{}'); return;}
    const url = new URL(req.url,'http://127.0.0.1');
    const kind = {'/check':'check','/report':'report','/report-today':'report'}[url.pathname];
    const smoke = {'/test/sheets':'sheets','/test/discord':'discord'}[url.pathname];
    if (req.method !== 'POST' || !(writes === 'smoke' && smoke || writes === 'approved' && kind)) {res.writeHead(404).end('{}'); return;}
    try {
      if (smoke) {
        await runner.smoke(smoke);
        res.writeHead(200).end('{"complete":true}');
        return;
      }
      const result = await runner.run(kind,url.pathname === '/report-today' ? dateFormat.format(Date.now()) : url.searchParams.get('date') ?? undefined);
      res.writeHead(result.complete ? 200 : 503).end(JSON.stringify(result));
    } catch {
      res.writeHead(503).end('{"error":"runner_failed"}');
    }
  });
  server.requestTimeout = 10_000;
  server.listen(5680,'127.0.0.1');
}
