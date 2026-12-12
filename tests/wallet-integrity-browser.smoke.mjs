// Synthetic ledger only. All requests are intercepted and external requests blocked.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const {chromium}=await import(process.env.MYFIN_PLAYWRIGHT_PATH||'playwright');
const browser=await chromium.launch({headless:true,executablePath:process.env.MYFIN_BROWSER_EXECUTABLE});
const origin='http://127.0.0.1:41330';
const files=new Set(['index.html','cloud-ui.js','cloud-auth.js','browser-chrome.js','assets/vendor/xlsx-0.20.3.full.min.js']);
try{
  const ctx=await browser.newContext({timezoneId:'Asia/Hong_Kong',serviceWorkers:'block',viewport:{width:393,height:852}});
  await ctx.route('**/*',route=>{
    const url=new URL(route.request().url()),name=url.pathname.slice(1)||'index.html';
    if(url.origin!==origin||!files.has(name))return route.abort();
    return route.fulfill({body:readFileSync(new URL('../'+name,import.meta.url)),contentType:name.endsWith('.js')?'text/javascript':'text/html'});
  });
  const page=await ctx.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const day=ymd=>page.clock.setFixedTime(new Date(ymd+'T12:00:00+08:00'));
  await day('2026-12-13');
  await page.goto(origin);
  await page.waitForFunction(()=>!_refreshing);
  await page.evaluate(()=>{
    window.fresh=()=>{
      S=createAppState();S.automationPaused=true;
      S.accounts=[{id:'cash',label:'Cash',cur:'HKD',kind:'cash',opening:1000}];
      S.selAcct='cash';S.selCat='food';FX=S.fx={...DEFAULT_FX,USD:7.8,updated:Date.now()};
      S.friends=[{id:'f1',name:'Alex'},{id:'f2',name:'Bob'}];saveS({skipCloud:true});
    };
    window.setField=(k,v)=>document.getElementById(k).value=v;
    window.openDebtRecord=(amt,date,cur='HKD',dir='r')=>{
      openARModal();setField('ar-name','Alex');setField('ar-date',date);setField('ar-amt',amt);
      setField('ar-cur',cur);setField('ar-acct','cash');setArDir(dir);saveAR();
    };
    window.recordPayment=(amt,date)=>{
      openSettleGroup(S.people[0].id);setField('settle-amt',amt);setField('settle-date',date);confirmSettle();
    };
  });
  const balances=()=>page.evaluate(()=>{
    filterAR('all');
    const bs=balanceSheetBreakdown();
    return [bs.netWorth,acctCash('cash'),bs.receivable,bs.payable,document.getElementById('ar-total').textContent===fmt(bs.receivable)];
  });
  await page.evaluate(()=>{fresh();openDebtRecord(100,'2026-12-14');});
  assert.deepEqual(await balances(),[1000,1000,0,0,true]);
  await day('2026-12-14');
  assert.deepEqual(await balances(),[1000,900,100,0,true]);
  await page.evaluate(()=>recordPayment(40,'2026-12-15'));
  assert.deepEqual(await balances(),[1000,900,100,0,true]);
  await page.evaluate(()=>recordPayment(60,'2026-12-16'));
  assert.deepEqual(await balances(),[1000,900,100,0,true]);
  await day('2026-12-15');
  assert.deepEqual(await balances(),[1000,940,60,0,true]);
  await day('2026-12-16');
  assert.deepEqual(await balances(),[1000,1000,0,0,true]);
  assert.equal(await page.evaluate(()=>{
    const before=JSON.stringify(S.txns);
    for(const tx of [...S.txns]){
      if(txnRow(tx).includes('toggleTxnExclude('))return false;
      toggleTxnExclude(tx.id);deleteTxn(tx.id);
    }
    return before===JSON.stringify(S.txns);
  }),true,'R/P payments can only be edited or undone with their counterpart');
  await page.evaluate(()=>{fresh();openDebtRecord(80,today(),'HKD','p');recordPayment(80,'2026-12-20');});
  assert.deepEqual(await balances(),[1000,1080,0,80,true]);
  assert.deepEqual(await page.evaluate(()=>{
    fresh();openDebtRecord(-100,today());
    const blocked=[S.txns.length,S.people.length];
    openDebtRecord(100,today(),'USD');FX.USD=8;
    editAR(S.people[0].id);setField('ar-desc','Changed');saveAR();
    return [...blocked,S.people[0].amtHKD,S.txns[0].amtHKD];
  }),[0,0,780,780]);
  const split=async(me,a,b)=>page.evaluate(({me,a,b})=>{
    fresh();openGroupModal();setField('gb-total',100);setField('gb-acct','cash');
    S._billInc=['f1','f2'];S._billMe=me;S._billAmt={f1:a,f2:b};
    updateSplitPreview();saveGroupBill();
    const debit=S.txns.find(t=>t.type==='ar_move');
    if(debit){deleteTxn(debit.id);toggleTxnExclude(debit.id);}
    return [acctCash('cash'),rpAssetTotal(),S.people.length,S.txns.length];
  },{me,a,b});
  for(const [me,a,b] of [[true,80,70],[false,130,10],[false,80,10],[true,-1,50],[true,50.009,20]]){
    assert.deepEqual(await split(me,a,b),[1000,0,0,0]);
  }
  assert.deepEqual(await split(false,60,40),[900,100,2,1]);
  assert.deepEqual(await split(true,null,null),[900,66.67,2,2]);
  assert.deepEqual(await page.evaluate(()=>{
    fresh();S.txns=[{id:'old',autoPayId:'ap',type:'expense',date:'2026-10-01',cur:'USD',amount:100,amtHKD:800,acctId:'cash',catId:'food',note:'Old'}];
    S.autopay=[{id:'ap',amount:150,day:5,active:true,cur:'HKD',acctId:'cash',catId:'food',name:'New rule'}];
    editTxn('old');setField('t-note','New note');saveTxn();toggleTxnExclude('old');S.automationPaused=false;checkAutopay();
    return [S.txns[1].amtHKD,S.autopay[0].amount,S.txns[0].amtHKD];
  }),[800,150,150]);
  await page.evaluate(()=>{
    fresh();S.automationPaused=false;openTxnModal();setField('t-date','2027-02-01');S.amtStr='100';
    document.getElementById('recur-toggle').classList.add('on');setField('recur-day',1);saveTxn();
  });
  const run=()=>page.evaluate(()=>{checkAutopay();checkAutopay();return [acctCash('cash'),S.txns.length];});
  assert.deepEqual(await run(),[1000,1]);
  await day('2027-02-01');assert.deepEqual(await run(),[900,1]);
  await day('2027-03-01');assert.deepEqual(await run(),[800,2]);
  assert.deepEqual(await page.evaluate(()=>{
    fresh();S.automationPaused=false;
    S.debts=[{id:'l',name:'Loan',cur:'HKD',acctId:'cash',compound:'simple',balance:600,principal0:1000,paidTotal:400,apr:12,monthly:0,day:1,lastYM:ymNum(new Date())-1,anchorYM:ymNum(new Date())-3}];
    openDebtModal('l');setField('debt-name','New');saveDebt();checkDebts();
    renderTaxSettings();setField('tax-allowance',0);saveTaxSettings();
    return [S.debts[0].principal0,S.debts[0].accInterest,taxCfg().allowance];
  }),[1000,10,0]);
  assert.deepEqual(await page.evaluate(()=>{
    fresh();S.lang='en';
    S.accounts.push({id:'card',kind:'credit',cur:'HKD',opening:-100},{id:'inv',kind:'invest',cur:'HKD',opening:-500});
    S.tuScores=[{date:today(),score:700}];S.creditLimit=1000;
    S.portfolio=[{id:'stock',name:'Stock',acctId:'inv',type:'stock',date:today(),margin:true,costHKD:600,valueHKD:600}];
    renderCredit();
    const util=document.getElementById('credit-box').innerText.includes('10% Card utilisation');
    S.bankCaptureEnabled=true;openBankInbox();setField('bank-amount',10);setField('bank-merchant','A');saveBankDraft();
    reviewBankDraft(S.bankInbox[0].id);setField('bank-raw','Purchase HKD 30');parseBankNotice();
    const merchant=bankField('merchant').value;setField('bank-merchant','B');saveBankDraft();
    return [util,merchant,S.bankInbox.map(d=>[d.merchant,d.amount])];
  }),[true,'',[['B',30],['A',10]]]);
  assert.deepEqual(errors,[]);
  console.log('Wallet date, linkage, split, historical FX, auto-pay, loan, card, bank draft and allowance checks passed.');
}finally{await browser.close();}
