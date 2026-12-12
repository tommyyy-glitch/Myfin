// UI regression coverage for the installed app layout, with synthetic profiles only.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createPreviewServer} from '../scripts/preview-myfin.mjs';

const {chromium}=await import(process.env.MYFIN_PLAYWRIGHT_PATH||'playwright');
const worker=readFileSync(new URL('../sw.js',import.meta.url),'utf8');
const version=worker.match(/const CACHE='myfin-(v\d+)'/)[1];
const server=createPreviewServer();
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,executablePath:process.env.MYFIN_BROWSER_EXECUTABLE});
try{
  const page=await browser.newPage({isMobile:true,hasTouch:true,serviceWorkers:'block',timezoneId:'Asia/Hong_Kong'});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  await page.goto(origin);
  await page.waitForFunction(()=>!_refreshing);
  await page.addStyleTag({content:'*{animation:none!important;transition:none!important}'});
  const checkButtons=async selector=>{
    const controls=await page.locator(selector).evaluateAll(btns=>btns.map(b=>{
      const r=b.getBoundingClientRect(),parent=b.parentElement.getBoundingClientRect();
      return {label:b.textContent.trim(),height:r.height,width:r.width,
        fits:r.left>=parent.left-1&&r.right<=parent.right+1&&r.right<=innerWidth&&b.scrollWidth<=b.clientWidth+1};
    }));
    assert.ok(controls.length>0,selector);
    for(const item of controls)assert.ok(item.height>=44&&item.width>=44&&item.fits,JSON.stringify(item));
  };
  for(const [width,height,top] of [[320,568,20],[360,780,47],[375,667,20],[393,852,59],[402,874,62]]){
    await page.setViewportSize({width,height});
    for(const lang of ['zh','en']){
      await page.evaluate(({lang,top})=>{
        document.documentElement.style.setProperty('--st',top+'px');
        S=createAppState();S.automationPaused=true;S.lang=lang;S.theme=lang==='zh'?'dark':'light';
        S.fx={...DEFAULT_FX,updated:Date.now()};FX=S.fx;
        S.budget={...S.budget,amount:12000,cur:'HKD'};
        S.accounts=[{id:'cash',kind:'cash',cur:'HKD',opening:123456.78,label:'Cash'}];
        applyI18n();applyTheme();goTabIndex(0);renderHome();
      },{lang,top});
      const data=()=>page.evaluate(()=>JSON.stringify(profileSnapshot()));
      const before=await data();
      assert.equal(await page.locator('#h-budget-card .budget-mini strong').last().textContent(),await page.evaluate(()=>fmt(12000)));
      assert.equal(await page.locator('#home-quick-value').textContent(),await page.evaluate(()=>fmt(123456.78)));
      await page.evaluate(()=>goTabIndex(2));
      await checkButtons('.pnl-board-tools button,.pnl-calendar-tools button');
      await page.locator('#pnl-filter-btn').click();
      assert.equal(await page.locator('#pnl-filter-btn').getAttribute('aria-expanded'),'true');
      await checkButtons('#pnl-pie-filters button');
      await page.locator('#pnl-filter-btn').click();
      await page.locator('.pnl-board-tools button:last-child').click();
      assert.equal(await page.locator('#m-calc').isVisible(),true);
      await page.locator('#m-calc .mclose').click();
      await page.evaluate(()=>goTabIndex(3));
      assert.equal(await page.locator('#app-version').innerText(),version);
      assert.equal(await page.locator('.icon-settings button').count(),3);
      await checkButtons('.icon-settings button');
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      assert.equal(await data(),before,'Layout and navigation leave saved data unchanged');
    }
  }
  assert.deepEqual(errors,[]);
  console.log('Mobile budget, P&L controls, settings, and app version passed at five sizes in both languages.');
}finally{await browser.close();server.close();}
