import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { adminPage } from '../../server/admin-page.mjs';

export async function monitorAssets() {
  const result = {'/administrator':adminPage};
  for (const name of ['admin-ui.js','admin-monitor.js','admin-completions.js','online.js','online.css','style.css'])
    result['/' + name] = await readFile(new URL('../../dist/' + name,import.meta.url),'utf8');
  return result;
}

export async function exerciseMonitor(page, files) {
  let ran = false, acknowledged = false;
  const now = '2026-12-07T05:34:00Z';
  await page.route('https://monitor.fixture.test/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (files[path]) return route.fulfill({body:files[path],contentType:path.endsWith('.css') ? 'text/css' :
      path.endsWith('.js') ? 'text/javascript' : 'text/html'});
    if (path === '/api/session') return route.fulfill({json:{user:{role:'admin',csrf:'fixture'}}});
    if (path === '/api/admin-monitor-run') {
      ran = route.request().headers()['x-csrf-token'] === 'fixture';
      return route.fulfill({json:{success:true}});
    }
    if (path === '/api/admin-monitor-ack') {
      acknowledged = route.request().postDataJSON().id === '1';
      return route.fulfill({json:{}});
    }
    if (path === '/api/admin-monitor') return route.fulfill({json:{
      automation:'setup',status:ran ? 'issues' : 'delayed',lastAttemptAt:ran ? now : null,
      lastSuccessAt:ran ? now : null,nextAt:null,issues:ran ? [{id:'1',kind:'errors',first_at:now,last_at:now,
        detections:2,evidence:{windowMinutes:15,count:2},acknowledged_at:acknowledged ? now : null,resolved_at:null}] : [],
      report:{status:'success',lastResultAt:now,lastSuccessAt:now},runs:[],receipts:[],
    }});
    return route.fulfill({status:503,json:{error:'fixture'}});
  });
  await page.goto('https://monitor.fixture.test/administrator',{timeout:10000});
  await page.getByRole('button',{name:'자동 점검',exact:true}).click({timeout:5000});
  await page.getByText('설정 필요',{exact:true}).waitFor({timeout:5000});
  await page.getByText('정상 전송',{exact:true}).waitFor({timeout:5000});
  assert.equal(await page.locator('#report-success').textContent(),'2026-12-07 14:34:00');
  assert.match(await page.getByRole('link',{name:'운영 보고서 열기'}).getAttribute('href'),/^https:\/\/docs\.google\.com\/spreadsheets\/d\//);
  await page.getByRole('button',{name:'지금 점검'}).click({timeout:5000});
  await page.getByRole('heading',{name:'새 서버 오류'}).waitFor({timeout:5000});
  await page.getByRole('button',{name:'확인 표시'}).click({timeout:5000});
  await page.getByText('확인 2026-12-07 14:34:00',{exact:true}).waitFor({timeout:5000});
  const layouts = [];
  for (const width of [390,1440]) {
    await page.setViewportSize({width,height:900});
    layouts.push(await page.evaluate(() => ({width:innerWidth,scroll:document.documentElement.scrollWidth})));
  }
  return {layouts,ran,acknowledged,open:await page.locator('#monitor-open article').count(),
    resolved:await page.locator('#monitor-resolved article').count()};
}

test('administrator monitor retains acknowledged issues and fits mobile and desktop widths', async () => {
  const browser = await chromium.launch();
  try {
    const result = await exerciseMonitor(await browser.newPage(),await monitorAssets());
    assert.deepEqual(result,{layouts:[{width:390,scroll:390},{width:1440,scroll:1440}],
      ran:true,acknowledged:true,open:1,resolved:0});
  } finally {
    await browser.close();
  }
});
