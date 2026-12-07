import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { makePool } from '../../server/db.mjs';
import { passwords } from '../../server/auth.mjs';
import { browserSession, fitsMobile } from './support.mjs';

const origin='http://127.0.0.1:8035';

async function localServer(t){
  const dbUrl=process.env.DATABASE_URL??'';
  assert.ok(/^postgresql:\/\/commute_local@localhost:5432\/commute_test_tutorial\?host=\/tmp\/commute-local\.[\w]+\/socket$/.test(dbUrl),
    'Run browser integration using tutorial/run-local.sh --browser.');
  const nickname='브라우저관리자';
  const password=randomBytes(24).toString('hex');
  const pool=makePool(dbUrl);
  try {
    await pool.query("INSERT INTO commute_users(id,nickname,login_id,password_hash,role) VALUES ($1,$2,$2,$3,'admin')",
      [randomUUID(),nickname,await passwords(process.env.PASSWORD_PEPPER).create(password)]);
  } finally {await pool.end();}
  const server=spawn(process.execPath,['scripts/dev.mjs'],{
    cwd:new URL('../../',import.meta.url),
    env:{PATH:process.env.PATH,PORT:'8035',DATABASE_URL:dbUrl,PASSWORD_PEPPER:process.env.PASSWORD_PEPPER},
    stdio:['ignore','pipe','ignore'],
  });
  const exited=new Promise(resolve=>server.once('close',resolve));
  t.after(async()=>{server.kill();await exited;});
  const output=createInterface({input:server.stdout});
  try {
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(new Error('Isolated server readiness timed out')),10000);
      output.on('line',line=>{if(line===origin){clearTimeout(timer);resolve();}});
      server.on('exit',()=>{clearTimeout(timer);reject(new Error('Isolated server could not start'));});
      server.on('error',()=>{clearTimeout(timer);reject(new Error('Isolated server could not start'));});
    });
  } finally {output.close();}
  return {nickname,password};
}

test('isolated browser checks tutorial, accounts, course entry and mobile administration', {timeout:120000}, async t=>{
  const admin=await localServer(t);
  const {page,check,screenshot}=await browserSession(t,{name:'integration-390'});
  page.setDefaultTimeout(12000);
  const button=(name)=>page.getByRole('button',{name,exact:true});
  const tutorial=page.getByRole('link',{name:'AI 출근 튜토리얼'});
  const asset=(name)=>page.waitForResponse(res=>new URL(res.url()).pathname.endsWith('/'+name)&&res.ok());
  const response=(operation,status=200)=>page.waitForResponse(res=>new URL(res.url()).pathname==='/api/'+operation&&res.status()===status);
  const menu=async()=>{
    await Promise.all([asset('commuter.glb'),page.goto(origin)]);
  };
  async function sign(nickname,password,submit){
    await page.locator('#account-form [name=nickname]').fill(nickname);
    await page.locator('#account-form [name=password]').fill(password);
    await page.locator('#account-form').getByRole('button',{name:submit,exact:true}).click();
  }
  await check(async()=>{
    check.step='guest tutorial and 3D assets';
    await menu();
    await tutorial.waitFor();
    await fitsMobile(page,'#menu-actions button, #menu-actions a');
    await Promise.all([page.waitForURL(origin+'/tutorial/'),
      ...['commuter.glb','gongdeok-entrance.glb','ticket-gate.glb'].map(asset),tutorial.click()]);
    await page.locator('#rail').click();
    await page.locator('#start:enabled').click();
    await page.locator('#skip:enabled').waitFor();
    await page.locator('#world').waitFor();
    await menu();

    check.step='signup help, inline errors and player account';
    const player='브라우저검증용';
    const pin=String(randomInt(1000,10000));
    await button('ID 생성').click();
    await page.locator('#nickname-rule').waitFor();
    await page.locator('#password-rule').waitFor();
    await sign('잘못된 닉네임','x','생성');
    assert.match(await page.locator('#nickname-error').innerText(),/공백/);
    assert.match(await page.locator('#password-error').innerText(),/숫자 4자리/);
    await sign(player,pin,'생성');
    await button('로그아웃').waitFor();
    await tutorial.waitFor({state:'hidden'});
    await button('로그아웃').click();
    await tutorial.waitFor();
    await button('로그인').click();
    await sign(player,pin,'로그인');
    await button('게임 시작').waitFor();
    await tutorial.waitFor({state:'hidden'});

    check.step='player administrator denial';
    assert.equal((await page.request.get(origin+'/administrator')).status(),403);
    assert.equal((await page.request.get(origin+'/api/admin-audit')).status(),403);

    for(const course of ['지하철','버스']){
      check.step=course+' course entry';
      await button('게임 시작').click();
      await Promise.all([response('play-start',201),
        page.locator('.course-choice').filter({hasText:course}).click()]);
      check.step=course+' HUD';
      // HUD children are positioned independently; the container has no visible box.
      await page.locator('#mode-label').waitFor();
      check.step=course+' course label';
      assert.match(await page.locator('#mode-label').innerText(),new RegExp(course));
      check.step=course+' pause and return';
      const pause=button('메인 화면');
      if(!await pause.isVisible())await page.locator('#pauseButton').click();
      await pause.click();
      await button('게임 시작').waitFor();
    }
    await button('로그아웃').click();
    await tutorial.waitFor();

    check.step='administrator login and metrics';
    await page.goto(origin+'/?admin=1');
    await Promise.all([response('admin-audit'),response('admin-completions'),
      page.waitForURL(origin+'/administrator'),sign(admin.nickname,admin.password,'로그인')]);
    await page.waitForFunction(()=>/건$/.test(document.querySelector('#overview-requests').textContent)&&
      /건$/.test(document.querySelector('#completion-count').textContent));
    await fitsMobile(page,'.admin button');
    await screenshot('admin-overview');

    check.step='390px filters and internal error table scroll';
    await Promise.all([response('admin-audit'),button('요청 이력').click()]);
    await page.locator('#filters').waitFor();
    await fitsMobile(page,'.admin button, .admin input, .admin select');
    await page.locator('#filters [name=outcome]').selectOption('ALLOW');
    await Promise.all([response('admin-audit'),button('필터 적용').click()]);
    await Promise.all([response('admin-errors'),button('오류 로그').click()]);
    const table=page.locator('#errors .table-wrap');
    const scrolled=await table.evaluate(node=>{
      node.scrollLeft=node.scrollWidth;
      return node.scrollWidth>node.clientWidth&&node.scrollLeft>0;
    });
    assert.equal(scrolled,true);
    await fitsMobile(page,'.admin button, .admin input, .admin select');
    await screenshot('admin-table');
  });
});
