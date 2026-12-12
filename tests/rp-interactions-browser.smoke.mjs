// Mobile interactions in a clean context. Only the checked-out app is served.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const {chromium}=await import(process.env.MYFIN_PLAYWRIGHT_PATH||'playwright');
const browser=await chromium.launch({headless:true,executablePath:process.env.MYFIN_BROWSER_EXECUTABLE});
const root=new URL('../',import.meta.url);
const allowed=new Set(['index.html','browser-chrome.js','cloud-auth.js','cloud-ui.js','assets/vendor/xlsx-0.20.3.full.min.js']);
const origin='http://127.0.0.1:49150';
try{
  const context=await browser.newContext({viewport:{width:402,height:874},isMobile:true,hasTouch:true,serviceWorkers:'block',timezoneId:'Asia/Hong_Kong'});
  await context.route('**/*',route=>{
    const url=new URL(route.request().url()),file=url.pathname.slice(1)||'index.html';
    if(url.origin!==origin||!allowed.has(file))return route.abort();
    return route.fulfill({body:readFileSync(new URL(file,root)),contentType:file.endsWith('.js')?'text/javascript':'text/html'});
  });
  const p=await context.newPage(),errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.setDefaultTimeout(4500);
  await p.goto(origin);
  await p.waitForFunction(()=>!_refreshing);
  await p.addStyleTag({content:':root{--st:62px!important;--sb:34px!important}*{transition:none!important;animation:none!important}'});
  await p.evaluate(()=>{
    S=createAppState();S.automationPaused=true;S.theme='dark';S.lang='zh';
    S.accounts=[{id:'cash',label:'Synthetic cash',kind:'cash',cur:'HKD',opening:800}];
    const base={cur:'HKD',date:today(),settled:false,acctId:'cash',amount:52.68,amtHKD:52.68,originalAmount:100,originalAmtHKD:100};
    S.people=[
      {...base,id:'a',name:'Alpha',dir:'r'},
      {...base,id:'b',name:'Beta',dir:'r'},
      {...base,id:'h',name:'Hidden',dir:'p',excluded:true},
      {...base,id:'s',name:'Closed',dir:'p',settled:true,amount:0,amtHKD:0,originalAmount:47.32,originalAmtHKD:47.32},
    ];
    for(const person of S.people){
      addRPMove(person,'settle',47.32,47.32);
      syncRPSettlementState(person);
    }
    saveS({skipCloud:true});applyTheme();applyI18n();goTabIndex(1);setWalletPane('ar');
  });
  const financial=()=>p.evaluate(()=>JSON.stringify([S.people,S.txns,S.accounts]));
  const before=await financial();
  const backdrop=async id=>{
    const rect=await p.locator(id+' .modal').boundingBox();
    assert.ok(rect.y>0);
    const y=Math.floor(rect.y-5);
    const hit=await p.evaluate(y=>document.elementFromPoint(125,y).id,y);
    assert.equal('#'+hit,id);
    await p.mouse.click(125,y);
  };
  const protect=async(id,field,value)=>{
    await p.locator(field).fill(value);
    await p.locator('#app-toast').evaluateAll(nodes=>nodes.forEach(el=>el.classList.remove('show')));
    await backdrop(id);
    await p.locator('#app-toast.show').waitFor();
    assert.ok(await p.locator(id).isVisible());
    assert.equal(await p.locator(field).inputValue(),value);
    await p.locator(id+' .mclose').tap();
    await p.locator(id).waitFor({state:'hidden'});
  };
  const fab=p.locator('#global-fab');
  assert.equal(await fab.isVisible(),false);
  const collect=p.locator('#ar-list .rp-group-head .settle-btn').nth(1);
  const rect=await collect.boundingBox();
  await p.touchscreen.tap(rect.x+rect.width/2,rect.y+rect.height/2);
  await p.locator('#m-settle').waitFor();
  assert.equal(await p.locator('#m-ar').isVisible(),false);
  await protect('#m-settle','#settle-amt','18.25');
  await collect.tap();
  await backdrop('#m-settle');
  await p.locator('#m-settle').waitFor({state:'hidden'}); // Prefilled values alone are clean.
  await p.locator('#add-ar-btn').tap();
  await protect('#m-ar','#ar-name','Unsaved draft');
  await p.locator('#split-bill-cta').tap();
  await protect('#m-group','#gb-total','123.78');

  const inspect=async filter=>{
    await p.locator('[data-ar-filter="'+filter+'"]').tap();
    const group=p.locator('#ar-list .rp-group').first();
    if(await group.locator('.rp-group-head').getAttribute('aria-expanded')==='false')await group.locator('.rp-group-head').tap();
    return group.locator('.rp-payment-row').first();
  };
  for(const privacy of [false,true,false]){
    await p.evaluate(privacy=>{if(S.privacy!==privacy)togglePrivacy();},privacy);
    for(const filter of ['pending','hidden','settled']){
      const row=await inspect(filter);
      const label=await row.innerText();
      if(privacy){
        assert.doesNotMatch(label,/47\.32/);
        assert.match(label,/••••/);
      }else assert.match(label,/47\.32/);
      const labels=await row.locator('button').evaluateAll(buttons=>buttons.map(b=>b.getAttribute('aria-label')));
      assert.deepEqual(labels,filter==='pending'?['更改收款','撤銷收款']:['更改還款','撤銷還款']);
      assert.ok(await row.locator('button').evaluateAll(buttons=>buttons.every(b=>b.offsetWidth>=44&&b.offsetHeight>=44)));
    }
  }
  assert.equal(await financial(),before,'drafts and visibility controls preserve the ledger');
  assert.deepEqual(errors,[]);
  console.log('R/P touch targets, settlement actions, draft protection and privacy passed.');
}finally{await browser.close();}
