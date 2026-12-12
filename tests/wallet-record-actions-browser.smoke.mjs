// Synthetic ledger only. All requests are intercepted and external requests blocked.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const {chromium}=await import(process.env.MYFIN_PLAYWRIGHT_PATH||'playwright');
const browser=await chromium.launch({headless:true,executablePath:process.env.MYFIN_BROWSER_EXECUTABLE});
const origin='http://127.0.0.1:41331';
const files=new Set(['index.html','cloud-ui.js','cloud-auth.js','browser-chrome.js','assets/vendor/xlsx-0.20.3.full.min.js']);
try{
  const ctx=await browser.newContext({timezoneId:'Asia/Hong_Kong',serviceWorkers:'block',isMobile:true,hasTouch:true,viewport:{width:393,height:852}});
  await ctx.route('**/*',route=>{
    const url=new URL(route.request().url()),name=url.pathname.slice(1)||'index.html';
    if(url.origin!==origin||!files.has(name))return route.abort();
    return route.fulfill({body:readFileSync(new URL('../'+name,import.meta.url)),contentType:name.endsWith('.js')?'text/javascript':'text/html'});
  });
  const page=await ctx.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(4500);
  await page.goto(origin);
  await page.waitForFunction(()=>!_refreshing);
  await page.evaluate(()=>{
    S=createAppState(); S.automationPaused=true; S.motionMode='quiet';
    S.accounts=[{id:'cash',label:'Cash',cur:'HKD',kind:'cash',opening:1000}];
    S.selAcct='cash';S.selCat='food';FX=S.fx={...DEFAULT_FX,updated:Date.now()};
    const base={date:today(),acctId:'cash',acctLabel:'測試現金',catId:'food',type:'expense',cur:'HKD',amount:325.75,amtHKD:325.75};
    S.txns=[
      {...base,id:'item-4',note:'測試午餐 11'},
      {...base,id:'item-3',note:'very-long-description'.repeat(8),amount:12345678.91,amtHKD:12345678.91},
      {...base,id:'item-2',type:'ar_move',note:'linked',direction:'in',rpPhase:'settle',fromRP:'rp'},
      {...base,id:'payment-out',type:'ar_move',note:'repayment',direction:'out',rpPhase:'settle',fromRP:'payable'},
      {...base,id:'item-1',type:'ar_move',note:'group',groupId:'bill',isGroupBill:true},
    ];
    saveS({skipCloud:true});goTabIndex(1);setWalletPane('txn');
  });
  const records=page.locator('#txn-list .txn-record'),first=records.first(),summary=first.locator('summary');
  const fab=page.locator('#global-fab');
  const ledger=()=>page.evaluate(()=>JSON.stringify(S.txns));
  const before=await ledger();
  for(const [width,height,lang] of [[320,568,'en'],[360,780,'zh'],[402,874,'zh']]){
    await page.setViewportSize({width,height});
    await page.evaluate(lang=>{S.lang=lang;applyI18n();refreshWallet();},lang);
    assert.equal(await first.locator('button:visible').count(),0);
    assert.equal(await records.count(),5);
    assert.equal(await records.filter({hasText:'linked'}).locator('button[onclick^="editRPSettlement("]').count(),1);
    assert.equal(await records.filter({hasText:'linked'}).locator('button[onclick^="deleteRPSettlement("]').count(),1);
    assert.equal(await records.filter({hasText:'linked'}).locator('button[onclick^="toggleTxnExclude("]').count(),0);
    assert.deepEqual(await records.filter({hasText:'repayment'}).locator('button').allTextContents(),
      lang==='en'?['Edit repayment','Undo repayment']:['更改還款','撤銷還款']);
    assert.equal(await records.filter({hasText:'group'}).count(),1);
    assert.equal(await records.filter({hasText:'group'}).locator('button, summary').count(),0);
    assert.ok(await fab.evaluate(el=>el.getBoundingClientRect().bottom<=document.querySelector('#wsub-txn').getBoundingClientRect().top));
    await summary.tap();
    assert.equal(await first.locator('button:visible').count(),3);
    assert.ok(await first.locator('button').evaluateAll(btns=>btns.every(btn=>btn.offsetWidth>=44&&btn.offsetHeight>=44&&btn.textContent.trim())));
    assert.ok(await records.evaluateAll(rows=>rows.every(r=>r.scrollWidth<=r.clientWidth+1)));
    assert.ok(await first.locator('.rtitle').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    if(process.env.MYFIN_RECORD_SCREENSHOTS)await page.screenshot({path:process.env.MYFIN_RECORD_SCREENSHOTS+'/records-'+width+'.png'});
    await summary.press('Enter');
    assert.equal(await first.locator('button:visible').count(),0);
    await summary.press('Space');
    assert.equal(await first.locator('button:visible').count(),3);
    assert.equal(await ledger(),before);
  }
  await first.locator('button[onclick^="editTxn("]').click();
  assert.equal(await page.locator('#t-note').inputValue(),'測試午餐 11');
  await page.locator('#m-txn .mclose').click();
  await fab.tap();
  await page.locator('#m-txn.open').waitFor();
  await page.locator('#m-txn .mclose').click();
  assert.equal(await fab.evaluate(el=>el.classList.contains('pinned')),false);
  assert.equal(await ledger(),before);
  await page.evaluate(()=>togglePrivacy());
  assert.doesNotMatch(await page.locator('#txn-list').innerText(),/325\.75|12,345,678/);
  const box=await fab.boundingBox();
  await page.mouse.move(box.x+22,box.y+22);
  await page.mouse.down();
  await page.mouse.move(220,340,{steps:4});
  await page.mouse.up();
  assert.ok(await fab.evaluate(el=>el.classList.contains('pinned')&&!!localStorage.getItem('myfin.fab.edge.v1')));
  assert.equal(await page.locator('#m-txn.open').count(),0);
  assert.deepEqual(errors,[]);
  console.log('Wallet disclosure, linked records, touch and keyboard access, privacy and draggable Add passed.');
}finally{await browser.close();}
