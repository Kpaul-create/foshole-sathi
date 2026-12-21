import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';

const base=process.env.SATHI_BROWSER_URL || 'https://fsathi.pages.dev';
const local=base==='http://127.0.0.1:8776';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined,args:['--disable-gpu']});
const context=await browser.newContext({viewport:{width:998,height:901}});
const page=await context.newPage();
page.setDefaultTimeout(42000);
const issues=[];
page.on('pageerror',e=>issues.push(e.message));
page.on('response',r=>{
  if (r.url().startsWith(base+'/api/') && r.status()>=400) console.log(r.status(),new URL(r.url()).pathname);
});
if (local) await page.route(base+'/**',route=>{
  const url=new URL(route.request().url());
  if (url.pathname.startsWith('/api/')) return route.continue({headers:{...route.request().headers,"X-Deploy":"local"}});
  const file=path.resolve('dist','.'+(url.pathname==='/'?'/index.html':url.pathname));
  if (!file.startsWith(path.resolve('dist')+path.sep)||!fs.existsSync(file)) return route.abort();
  return route.fulfill({path:file});
});
const el=selector=>page.locator(selector).first();
const nav=async name=>{
  if (page.viewportSize().width<=820) await el('.topbar-left button').click();
  await page.locator('.sidebar button').filter({hasText:new RegExp('^'+name+'$','i')}).first().click();
};
const submit=async (route,action)=>{
  const [reply]=await Promise.all([page.waitForResponse(r=>r.url().endsWith('/api/'+route)&&r.request().method()!=='GET',{timeout:105000}),action()]);
  assert.equal(reply.status(),200,route);
  return reply.json();
};
const fits=async()=>assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
let created=false;
try {
  await page.goto(base,{waitUntil:'domcontentloaded'});
  await el('.language-switch button:nth-child(2)').click();
  await el('.welcome-tools button:nth-child(2)').click();
  await el('#typed-consent').fill('yes');
  await submit('onboard',()=>el('.typed-consent-submit').click());created=true;
  console.log('Onboarded'); await el('.farm-mic').waitFor();
  await nav('Fields');
  assert.equal(await page.locator('.farm-chip,.test-badge,.topbar [aria-label="Memory"]').count(),0);
  const settings=()=>el('.topbar button[aria-label="Settings"]').click();
  await settings();
  await page.getByRole('switch',{name:'Dark mode'}).click();
  await page.keyboard.press('Shift+Tab');
  assert(await page.evaluate(()=>!!document.activeElement.closest('[role="dialog"]')));
  await page.keyboard.press('Escape');
  await el('.preferences').waitFor({state:'hidden'});
  assert(await el('.topbar button[aria-label="Settings"]').evaluate(node=>document.activeElement===node));
  await page.reload();
  console.log('Onboarded'); await el('.farm-mic').waitFor();
  assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');
  await el('.add-field').click();
  const date=new Date(Date.now()-86400000).toISOString().slice(0,10);
  for(const [key,v] of Object.entries({name:'Green field',crop:'dhan',season:'aman',soil:'clay',sown:'yesterday',stage:'growing',sownDate:date})){
    const input=el('#profile-'+key);
    if (await input.count()||key==='name')await input.fill(v);
  }
  await el('.stage-options button:nth-child(2)').click();
  await submit('turn',()=>el('.save-profile').click());
  console.log('Created');await nav('Map');
  const canvas=el('.map-canvas');await canvas.waitFor();
  await el('.map-location-form input').fill('22.43005,88.50918');
  await el('.map-location-form button').click();
  await page.waitForTimeout(1000);
  await el('.map-tool.primary').click();
  const box=await canvas.boundingBox();
  for(const [x,y] of [[-26,-38],[36,-24],[22,39],[-40,27]])
    await canvas.click({position:{x:Math.floor(box.width*.5+x),y:Math.floor(box.height*.5+y)}});
  console.log('Drawn');await context.setOffline(true);
  await el('.map-tool.primary').click();
  await page.waitForSelector('.map-tool.primary:enabled');
  assert(await el('.map-canvas.is-drawing').isVisible());
  await context.setOffline(false);
  console.log('Resuming');const saved=await submit('geo/0',()=>el('.map-tool.primary').click());
  assert.equal(saved.geometry.length,4);
  await el('.live-plan .budget').waitFor();
  await nav('Plot plan');
  await el('.quote-list strong').waitFor();
  await nav('Markets');
  await el('.commodity-pick select').selectOption('tomato');
  await el('.quote-list strong').waitFor();
  await page.setViewportSize({width:390,height:844});
  await fits();
  await nav('Plot plan');
  await el('.quote-list strong').waitFor();
  await fits();
  await settings();
  await page.getByRole('switch',{name:'Dark mode'}).click();
  await el('.preferences .sheet-head button').click();
  await fits();
  if (process.env.CHECK_LEAF==='1') {
    // Smoke-test the exact browser model artifact. A colour swatch checks the
    // runtime, never disease accuracy. No test image is stored in a farm.
    const bundle=fs.readdirSync('dist/assets').find(name=>/^leaf-.*[.]js$/.test(name));
    const count=await page.evaluate(async name=>{
      const runtime=await import('/assets/'+name);
      const canvas=document.createElement('canvas');
      canvas.width=canvas.height=224;
      const ctx=canvas.getContext('2d');
      ctx.fillStyle='green';ctx.fillRect(0,0,224,224);
      const sample=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg'));
      const result=JSON.parse(await Object.values(runtime)[0](sample,0,''));
      return result.predictions.length;
    },bundle);
    assert.equal(count,3);
  }
  assert.deepEqual(issues,[]);
  console.log('Browser passed: onboarding, focus, dark mode, plots, interrupted save, markets, mobile layout');
} catch (error) {
  console.log('Page errors', issues);
  throw error;
} finally {
  await context.setOffline(false);
  try {
    if (created && local) {
      const status=await page.evaluate(async()=> (await fetch('/api/forget',{method:'POST',body:'{}'})).status);
      console.log('Local cleanup',status);
      if (status!==200) process.exitCode=1;
    } else if (created) {
      const deletion=await context.request.post(base+'/api/forget',{data:{},headers:local?{'X-Deploy':'local'}:{}});
      assert.equal(deletion.status(),200);
    }
  } finally {await browser.close()}
}
