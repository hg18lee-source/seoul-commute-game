import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { finishResult } from '../../dist/finish-result.js';
import { browserSession, fitsMobile } from './support.mjs';

const css=(await Promise.all(['style.css','online.css'].map(name=>
  readFile(new URL('../../dist/'+name,import.meta.url),'utf8')))).join('\n');

test('mobile results show comparison states, measured phases and retry controls',async t=>{
  const {page,check,screenshot}=await browserSession(t,{name:'result-390',trace:true});
  const timing={walk:20,wait:10,ride:30};
  const finish={tenths:750,activeTenths:600,penaltyTenths:150};
  const buttons='<button class="btn">재도전</button><button class="btn">메인 화면</button>';
  const actions=`<div id="dialog-actions" class="button-row result-actions">${buttons}</div>`;
  const open=markup=>page.setContent(`<!doctype html><html lang="ko"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style>
    <body><div id="dialog"><div class="dialog-card">${markup}</div></div></body></html>`);
  await check(async()=>{
    await open('<section class="result"><h2>도착</h2><div class="time-label">이번 기록</div><div class="time-main">01:15.0</div><div class="time-label">최고 기록</div><div class="time-best">01:15.0</div></section><div class="button-row">'+buttons+'</div>');
    await screenshot('before');
    for(const [previousBest,message] of [[null,'같은 규칙 첫 완주'],[800,'00:05.0 단축'],[700,'00:05.0 증가'],[750,'이전 최고 기록과 동일']]){
      await open(finishResult({...finish,previousBest},timing,2).replace(/<div id="dialog-actions"[^>]*><\/div>/,actions));
      await page.getByText(message,{exact:false}).waitFor();
      assert.match(await page.locator('.result-breakdown').innerText(),/탑승 지점 대기[\s\S]*00:10.0/);
      assert.match(await page.locator('.result-breakdown').innerText(),/2회 · \+00:15.0/);
      await fitsMobile(page,'.result-actions button');
      if(previousBest===800)await screenshot('after');
    }
  });
});
