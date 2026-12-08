import assert from 'node:assert/strict';
import { test } from 'node:test';
import { finishResult, splitActiveTime } from '../dist/finish-result.js';
import { BUS_COURSE, COURSE } from '../dist/journey.js';
import { advance } from '../server/plays.mjs';
import { initialState, officialRules } from '../server/rules.mjs';

test('rounded phase times sum to the server active time regardless of client clock drift',()=>{
  for (const timing of [{walk:1,wait:1,ride:1},{walk:18,wait:0,ride:87.5},{walk:0,wait:0,ride:1}]) {
    for(const active of [0,1,100,1037]) {
      const phases=splitActiveTime(active,timing);
      assert.equal(phases.reduce((sum,phase)=>sum+phase.tenths,0),active);
      assert.ok(phases.every(phase=>phase.tenths>=0));
      if(timing.wait===0)assert.equal(phases[1].tenths,0);
    }
  }
  assert.equal(splitActiveTime(100,{}),null);
});

test('completion shows prior best, first run, improvement, tie, slower run and unknown details',()=>{
  const base={tenths:750,activeTenths:600,penaltyTenths:150};
  const timing={walk:20,wait:10,ride:30};
  for (const [previousBest,label] of [[null,'첫 완주'],[763,'00:01.3 단축'],[750,'신기록 갱신 실패'],[720,'신기록 갱신 실패']]) {
    const html=finishResult({...base,previousBest},timing,2);
    assert.ok(html.includes(label));
    assert.ok(html.includes('2회 · +00:15.0'));
    assert.ok(html.includes('01:15.0'));
    assert.match(html,/NPC 충돌 패널티/);
    assert.match(html,/다음에는 보행자와 간격을 두고 충돌 패널티를 줄여 보세요\./);
    for(const text of ['기본 소요 시간','도보 구간','탑승 지점 대기','<dt>탑승</dt>','측정 시간','증가','페널티'])assert.ok(!html.includes(text));
  }
  assert.match(finishResult({tenths:601},null),/미집계/);
});

test('finish reads the rule-scoped prior best before saving validated rail and bus totals',async()=>{
  const id='00000000-0000-4000-8000-000000000001';
  const ctx={user:{id},tokenHash:Buffer.alloc(32)};
  for (const course of [COURSE,BUS_COURSE]) {
    for (const previous of [null,800,700]) {
      const state=initialState(course.id);
      const finish=course.finishPoint??{x:0,z:-25.2};
      const point={...state.point,x:finish.x,z:finish.z,t:60,penalty:15,
        station:course.transport==='train'?course.destination:course.origin,stage:course.transport==='bus'?'office':'exit-street'};
      state.point=point;
      state.wall=70000;
      const version=officialRules[course.id];
      const play={id,course:course.id,rules:version,state,status:'active',seq:1,
        start_ms:0,seen_ms:70000,paused_ms:10000,pause_ms:null};
      const order=[];
      const db={query:async(sql,params)=>{
        if(sql.includes('FROM commute_plays'))return {rows:[play]};
        if(sql.includes('FOR NO KEY UPDATE'))order.push('lock');
        if(sql.includes('AS previous_best')){
          order.push('compare');
          assert.deepEqual(params,[id,course.id,version,version]);
          return {rows:[{previous_best:previous,best:previous}]};
        }
        if(sql.startsWith('INSERT INTO commute_records')){
          order.push('save');
          assert.deepEqual(params.slice(0,5),[id,id,course.id,version,750]);
        }
        return {rows:[]};
      }};
      const result=await advance(db,ctx,{id,seq:2,wall:70000,events:[{kind:'sample',wall:70000,after:point}]},'play-finish',70000);
      assert.equal(result.status,201,course.id+' '+JSON.stringify(result.body));
      assert.deepEqual(order,['lock','compare','save']);
      assert.deepEqual(result.body,{tenths:750,best:Math.min(previous??750,750),previousBest:previous,
        activeTenths:600,penaltyTenths:150,course:course.id});
    }
  }
});
