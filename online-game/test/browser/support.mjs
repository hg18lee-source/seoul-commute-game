import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

export const results=new URL('../../browser-results/',import.meta.url);
export const mobile={width:390,height:844};

export async function browserSession(t,{trace=false,name}){
  const browser=await chromium.launch();
  t.after(()=>browser.close());
  const context=await browser.newContext({viewport:mobile});
  const page=await context.newPage();
  const problems=[];
  page.on('pageerror',()=>problems.push('uncaught browser error'));
  page.on('console',msg=>{if(msg.type()==='error')problems.push('browser console error');});
  const asset=/\.(?:glb|js|mjs|css)$/i;
  const important=url=>asset.test(url.pathname)||url.pathname.startsWith('/api/');
  const label=url=>url.pathname.split('/').at(-1);
  page.on('response',response=>{
    const url=new URL(response.url());
    if(important(url)&&response.status()>=400)problems.push(`HTTP ${response.status()} · ${label(url)}`);
  });
  page.on('requestfailed',request=>{
    const url=new URL(request.url());
    if(important(url)&&request.failure()?.errorText!=='net::ERR_ABORTED')problems.push(`Request failed · ${label(url)}`);
  });
  await mkdir(results,{recursive:true,mode:0o700});
  if(trace)await context.tracing.start({screenshots:true,snapshots:true,sources:false});
  async function screenshot(suffix){
    await page.screenshot({path:fileURLToPath(new URL(`${name}-${suffix}.png`,results)),
      mask:[page.locator('input[type=password]')]});
  }
  async function check(work){
    try {
      await work();
      assert.deepEqual(problems,[]);
      if(trace)await context.tracing.stop();
    } catch(error) {
      await screenshot('failure').catch(()=>{});
      if(trace)await context.tracing.stop({path:fileURLToPath(new URL(`${name}-trace.zip`,results))}).catch(()=>{});
      // Playwright errors may include filled values or request headers.
      if(!trace)throw new Error(`Browser integration failed at ${check.step}. ${problems.join('; ')}`);
      throw error;
    }
  }
  check.step='startup';
  return {page,check,screenshot};
}

export async function fitsMobile(page, selector){
  const layout=await page.evaluate(selector=>{
    const viewport=document.documentElement.clientWidth;
    const clipped=[...document.querySelectorAll(selector)].filter(node=>{
      if(!node.getClientRects().length||node.closest('.table-wrap'))return false;
      const bounds=node.getBoundingClientRect();
      return bounds.left<-.5||bounds.right>viewport+.5||node.scrollWidth>node.clientWidth+1;
    }).length;
    return {clipped,overflow:document.documentElement.scrollWidth-viewport};
  },selector);
  assert.ok(layout.overflow<=1,'page horizontally overflows');
  assert.equal(layout.clipped,0,'a visible control is clipped');
}
