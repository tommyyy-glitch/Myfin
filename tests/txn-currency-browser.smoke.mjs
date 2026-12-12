import assert from 'node:assert/strict';
import {createPreviewServer} from '../scripts/preview-myfin.mjs';
const {chromium}=await import(process.env.MYFIN_PLAYWRIGHT_PATH||'playwright');

// Isolated mobile profile, synthetic money, no requests beyond localhost.
const server=createPreviewServer();
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,executablePath:process.env.MYFIN_BROWSER_EXECUTABLE});
try{
  const page=await browser.newPage({viewport:{width:402,height:874},isMobile:true,hasTouch:true,serviceWorkers:'block'});
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin);
  await page.waitForFunction(()=>!_refreshing);
  await page.evaluate(()=>{
    S=createAppState();S.automationPaused=true;S.motionMode='quiet';S.theme='dark';
    S.fx={...DEFAULT_FX,USD:7.78,updated:Date.now()};FX=S.fx;
    S.accounts=[{id:'cash',label:'Cash',kind:'cash',icon:'💵'},
      {id:'usd',label:'US Bank',kind:'bank',icon:'🏦',cur:'USD'},
      {id:'yen',label:'JPY Card',kind:'credit',icon:'💳',cur:'JPY'}];
    S.selAcct='usd';S.dispCur='HKD';saveS({skipCloud:true});applyTheme();applyI18n();renderHome();
  });
  const add=()=>page.locator('#home-add-record').click();
  const close=()=>page.locator('#m-txn .mclose').click();
  const cur=page.locator('#t-cur'),selected=page.locator('#acct-chips .sel');
  const save=page.locator('#m-txn .sbtn');
  const tapFive=()=>page.locator('#m-txn .np').filter({hasText:/^5$/}).click();
  for(const repeat of [false,true]){
    await add();
    assert.equal(await cur.inputValue(),'USD');
    assert.match(await selected.innerText(),/US Bank/);
    await tapFive();
    if(repeat)await selected.click();
    await save.click();
    assert.deepEqual(await page.evaluate(()=>S.txns.map(tx=>[tx.acctId,tx.amount,tx.cur,tx.amtHKD])),
      Array(repeat?2:1).fill(['usd',5,'USD',38.9]));
  }
  await add();
  await cur.selectOption('RMB');
  await selected.click();
  await page.locator('#tt-inc').click();
  assert.equal(await cur.inputValue(),'RMB','reselect and type switch keep manual currency');
  await page.locator('#acct-chips .cat-chip').filter({hasText:'JPY Card'}).click();
  assert.equal(await cur.inputValue(),'JPY');
  await page.locator('#tt-xfer').click();
  await page.locator('#acct-to-chips .cat-chip').filter({hasText:'US Bank'}).click();
  assert.equal(await cur.inputValue(),'JPY','destination never overrides source currency');
  await cur.selectOption('HKD');
  await tapFive();
  await save.click();
  await page.evaluate(()=>{FX.USD=8;editTxn(S.txns[0].id);});
  assert.equal(await cur.inputValue(),'HKD','editing preserves explicit transfer currency');
  await selected.click();
  await save.click();
  assert.deepEqual(await page.evaluate(()=>[S.txns[0].cur,S.txns[0].amtHKD,S.txns[0].toAcctId]),['HKD',5,'usd']);
  await page.evaluate(()=>editTxn(S.txns[1].id));
  await page.locator('#t-note').fill('note');
  await save.click();
  assert.equal(await page.evaluate(()=>S.txns[1].amtHKD),38.9,'edit keeps historical conversion');
  await page.evaluate(()=>{S.selAcct='missing';S.acctMRU=['yen'];S.dispCur='USD';});
  await add();
  assert.equal(await cur.inputValue(),'JPY','use actual first account after MRU fallback');
  await page.locator('#acct-chips .cat-chip').filter({hasText:'Cash'}).click();
  assert.equal(await cur.inputValue(),'HKD','legacy account denominated in HKD');
  await close();

  for(const [width,height,top] of [[320,568,20],[375,667,20],[360,780,47],[402,874,62]]){
    await page.setViewportSize({width,height});
    await page.addStyleTag({content:':root{--st:'+top+'px!important;--sb:34px!important}'});
    for(const lang of ['zh','en']){
      await page.evaluate(l=>{S.lang=l;openTxnModal();},lang);
      assert.equal(await page.getByRole('combobox',{name:await page.evaluate(()=>t('currency'))}).count(),1);
      for(const transfer of [false,true]){
        if(transfer)await page.locator('#tt-xfer').click();
        const layout=await page.evaluate(()=>{
          const rect=sel=>document.querySelector(sel).getBoundingClientRect();
          const sheet=document.querySelector('#m-txn .modal');
          const amount=rect('#amt-disp'),currency=rect('#t-cur'),key=rect('#m-txn .np:last-child'),save=rect('#m-txn .sbtn');
          return sheet.scrollTop===0&&sheet.scrollWidth<=sheet.clientWidth&&
            currency.right<=amount.left&&currency.bottom>=amount.top&&currency.height>=44&&
            key.height>=44&&key.bottom<=save.top&&save.height>=44&&save.bottom<=innerHeight&&
            document.elementFromPoint(save.x+save.width/2,save.y+save.height/2)?.closest('.sbtn')!=null;
        });
        assert.ok(layout,[width,height,lang,transfer?'transfer':'expense'].join(' '));
      }
      await page.locator('#t-note').fill('still scrollable');
      await page.locator('#t-date').fill('2026-12-10');
      await page.evaluate(()=>closeM('m-txn'));
    }
  }
  assert.deepEqual(errors,[]);
  console.log('Mobile transaction currency, manual selection, edit, transfer and compact layouts passed.');
}finally{await browser.close();server.close();}
