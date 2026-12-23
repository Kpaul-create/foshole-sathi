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
  // Check the tablet width where the sidebar previously ended above the composer.
  for (const [width,height] of [[844,901],[390,844],[1366,825]]) {
    await page.setViewportSize({width,height});
    await fits();
    const rect=selector=>el(selector).boundingBox();
    const [mic,send,thread,panel]=await Promise.all(['.chat-composer .farm-mic','.composer-send','.chat-thread','.chat-main'].map(rect));
    assert.equal(mic.y,send.y);
    assert(mic.x+mic.width<=send.x && send.x+send.width<=width);
    assert(thread.height>height*0.4 && Math.abs(panel.width-thread.width)<4);
    assert(send.y+send.height<=height);
    if (width>820) {
      const sidebar=await rect('.sidebar');
      assert(Math.abs(sidebar.y+sidebar.height-height)<2);
    }
  }
  await page.setViewportSize({width:998,height:901});
  // Failed questions must remain editable and must never be auto-resubmitted.
  const question = 'How big is this plot?';
  await el('.chat-composer textarea').fill(question);
  await context.setOffline(true);
  await el('.composer-send').click();
  await el('.msg.failed').waitFor();
  await context.setOffline(false);
  assert.equal(await el('.chat-composer textarea').inputValue(), question);
  await el('.chat-composer textarea').fill('');
  await nav('Fields');
  await page.getByRole('button',{name:'Edit', exact:true}).first().click();
  await el('#profile-name').waitFor();
  assert(await page.evaluate(()=>!!document.activeElement.closest('[role="dialog"]')));
  await page.keyboard.press('Escape');
  await el('#profile-name').waitFor({state:'hidden'});
  console.log('Created, offline draft and edit dialog passed');await nav('Map');
  const canvas=el('.map-canvas');await canvas.waitFor();
  await el('.map-location-form input').fill('22.43005,88.50918');
  await el('.map-location-form button').click();
  await page.waitForTimeout(1000);
  await el('.map-tool.primary').click();
  const box=await canvas.boundingBox();
  for(const [x,y] of [[-26,-38],[36,-24],[22,39],[-40,27]])
    await canvas.click({position:{x:Math.floor(box.width*.5+x),y:Math.floor(box.height*.5+y)}});
  const preview = await el('.draft-measure').innerText();
  assert.match(preview, /4\/200.*ha.*m².*acres/s);
  console.log('Drawn');await context.setOffline(true);
  await el('.map-tool.primary').click();
  await page.waitForSelector('.map-tool.primary:enabled');
  assert(await el('.map-canvas.is-drawing').isVisible());
  await context.setOffline(false);
  console.log('Resuming');const saved=await submit('geo/0',()=>el('.map-tool.primary').click());
  assert.equal(saved.geometry.length,4);
  assert(preview.includes(saved.areaHa+' ha'), preview);
  await el('.boundary-summary').waitFor();
  assert((await el('.boundary-summary').innerText()).includes(saved.areaHa+' ha'));
  assert.equal(await page.locator('.live-plan').count(),0);
  await nav('Plot plan');
  await el('.plan-market strong').waitFor();
  assert.equal(await page.locator('.commodity-pick').count(),0);
  await nav('Markets');
  await el('.commodity-pick select').selectOption('tomato');
  await el('.quote-list strong').waitFor();
  await page.setViewportSize({width:390,height:844});
  await fits();
  await nav('Plot plan');
  await el('.plan-market strong').waitFor();
  await fits();
  await settings();
  await page.getByRole('switch',{name:'Dark mode'}).click();
  await el('.preferences .sheet-head button').click();
  await fits();
  if (process.env.CHECK_SYNC==='1') {
    await page.setViewportSize({width:1120,height:870});
    await nav('Dashboard');
    assert((await el('.dashboard-area').innerText()).includes(saved.areaHa+' ha'));
    await el('.add-field').click();
    for(const [key,v] of Object.entries({name:'Canal field',crop:'alu',season:'winter',soil:'loam',sown:'yesterday',stage:'growing',sownDate:date}))
      await el('#profile-'+key).fill(v);
    await el('.stage-options button:nth-child(2)').click();
    await submit('turn',()=>el('.save-profile').click());
    await nav('Map');
    await el('.map-tool.primary').click();
    for(const pt of ['22.433,88.511','22.433,88.512','22.434,88.512','22.434,88.511']){
      await el('.map-location-form input').fill(pt);
      await el('.map-location-form button').click();
    }
    const second=await submit('geo/1',()=>el('.map-tool.primary').click());
    assert.notEqual(saved.areaHa,second.areaHa);
    const active=async slot=>page.locator('.content-area[data-plot="'+slot+'"]:not([inert])').waitFor();
    await active(1);
    await el('.map-location-form input').fill(saved.centerLat+','+saved.centerLon);
    await el('.map-location-form button').click();
    await canvas.scrollIntoViewIfNeeded();
    await page.waitForTimeout(900);
    const frame=await canvas.boundingBox();
    await submit('turn',()=>canvas.click({position:{x:frame.width/2,y:frame.height/2}}));
    await active(0);
    console.log('Polygon selected');
    const switchIn=async (name,selector,from,to)=>{
      await nav(name);
      const picker=el(selector);
      await picker.waitFor();
      assert.equal(await picker.inputValue(),String(from),name);
      await submit('turn',()=>picker.selectOption(String(to)));
      await active(to);
      assert.equal(await el(selector).inputValue(),String(to),name);
      console.log(name,'selected',to);
    };
    await switchIn('Fuel','.fuel-form select',0,1);
    await el('.fuel-mapped').waitFor();
    await switchIn('Markets','.markets-page .header-select',1,0);
    await switchIn('Soil','.workspace-form select',0,1);
    await el('.texture-strip').waitFor();
    assert((await el('.soil-estimate').innerText()).includes(second.areaHa+' ha'));
    await switchIn('Leaf scans','.workspace-form select',1,0);
    await nav('Advisory');
    await el('.chat-compose textarea').fill('What is the area?');
    const answer=await submit('agent',()=>el('.chat-compose button[type=submit]').click());
    assert.equal(answer.slot,0);
    assert(answer.reply.includes(String(saved.areaHa)));
    await submit('tasks',()=>el('.chat-actions .secondary-button').click());
    await switchIn('Tasks','.plot-filter select',0,1);
    assert.equal(await page.locator('.task-row').count(),0);
    await nav('Reports');
    await el('.report-row').waitFor();
    assert(!(await el('.report-list').innerText()).includes('Green field'));
    await nav('Growing guide');
    await el('.grow-focus').waitFor();
    assert((await el('.grow-focus').innerText()).includes('Canal field'));
    await nav('Stores');
    assert.equal(await el('.plot-filter select').inputValue(),'1');
    await nav('Weather');
    await el('.weather-now').waitFor();
    assert((await el('.workspace-heading').innerText()).includes(second.areaHa+' ha'));
    await page.reload();
    await active(1);
    assert((await el('.dashboard-area').innerText()).includes(second.areaHa+' ha'));
    await settings();
    assert((await el('.mapped-total').innerText()).includes('2/2'));
    await page.keyboard.press('Escape');
    console.log('Two plots, map, AI, task filtering and reload passed');
  }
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
  if (process.env.CHECK_SYNC==='1') {
    const secondTab=await context.newPage();
    try {
      await secondTab.goto(base);
      await secondTab.locator('.dashboard-area').waitFor({timeout:60000});
      await nav('Map');
      await page.getByRole('button',{name:'Edit boundary',exact:true}).first().click();
      await el('.draft-measure').waitFor();
      // Simulate a real edit by another tab of this disposable account.
      const changed = await secondTab.evaluate(async ring=>{
        const session = await (await fetch('/api/session')).json();
        const response = await fetch('/api/geo/1',{method:'PUT',headers:{
          'Content-Type':'application/json','X-Sathi-Session':session.sessionTag,
          'X-Sathi-Boundary':session.bootstrap.geometry[1].updatedAt
        },body:JSON.stringify({geometry:ring})});
        if (!response.ok) throw Error('Edit failed: '+response.status);
        return response.json();
      },[[22.432,88.51],[22.432,88.513],[22.434,88.513],[22.434,88.51]]);
      await el('.map-tool.primary').click();
      await el('.draft-conflict').waitFor();
      assert(await el('.map-tool.primary').isDisabled());
      assert(await el('.map-canvas.is-drawing').isVisible());
      await page.getByRole('button',{name:/cancel/i}).first().click();
      await el('.boundary-summary').waitFor();
      assert((await el('.boundary-summary').innerText()).includes(changed.areaHa+' ha'));
      console.log('Conflicting boundary protected');
    } finally { await secondTab.close(); }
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
