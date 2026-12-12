// Disposable browser storage and a local-only app. All ledgers and quotes are synthetic.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const {chromium}=await import(process.env.MYFIN_PLAYWRIGHT_PATH||'playwright');
const root=new URL('../',import.meta.url), origin='http://127.0.0.1:41681';
const files=new Set(['index.html','cloud-auth.js','cloud-ui.js','browser-chrome.js','assets/vendor/xlsx-0.20.3.full.min.js']);
const browser=await chromium.launch({headless:true,executablePath:process.env.MYFIN_BROWSER_EXECUTABLE});
try{
  const ctx=await browser.newContext({serviceWorkers:'block',isMobile:true,hasTouch:true,timezoneId:'Asia/Hong_Kong',viewport:{width:393,height:852}});
  await ctx.route('**/*',route=>{
    const url=new URL(route.request().url()),file=url.pathname.slice(1)||'index.html';
    if(url.origin!==origin||!files.has(file))return route.abort();
    return route.fulfill({contentType:file.endsWith('js')?'text/javascript':'text/html',body:readFileSync(new URL(file,root))});
  });
  const errors=[],page=await ctx.newPage();
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin);
  await page.waitForFunction(()=>!_refreshing);
  const result=await page.evaluate(()=>{
    const el=id=>document.getElementById(id),val=(id,v)=>el(id).value=String(v);
    const fresh=()=>{
      S=createAppState();S.automationPaused=true;S.lang='en';
      FX=S.fx={...DEFAULT_FX,USD:7.8,updated:Date.now()};
      S.accounts=[{id:'a',opening:10000,label:'Broker A',kind:'invest',isInvest:true,cur:'HKD'},
        {id:'b',opening:1000,label:'Broker B',kind:'invest',isInvest:true,cur:'HKD'}];
      renderHome();goTabIndex(2);
    };
    const out={},cash=()=>[acctCash('a'),acctCash('b')];
    const session={id:'g',venue:'Test poker',acctId:'a',cur:'USD',date:today(),buyin:1000,cashout:1100,buyinHKD:8000,cashoutHKD:8800,open:false};
    fresh();
    S.customSections=[{id:'cs',name:'Broker B',base:'stock'}];
    openPortModal('stock',null,'cs');
    val('port-acct','a');val('port-name','TEST');val('port-qty',1);val('port-entry',100);
    savePortfolio();renderGamble();loadS();
    out.broker=[S.portfolio[0].acctId,...cash()];
    setAcctKind('a','bank');openPortModal('stock',S.portfolio[0].id);val('port-notes','Only a note');savePortfolio();
    out.editBroker=[S.portfolio[0].acctId,...cash()];
    fresh();
    S.portfolio=[{id:101,name:'Income',imported:'mp',acctId:'',type:'stock',cur:'USD',qty:0,entryPrice:0,currentPrice:0,exitPrice:1,exitDate:today(),costHKD:0,valueHKD:80}];
    openPortModal('stock',101);val('port-notes','Corrected label');savePortfolio();
    out.legacy=[S.portfolio[0].notes,S.portfolio[0].acctId,S.portfolio[0].valueHKD,...cash()];
    fresh();
    S.gamble=[{...session}];
    openGambleModal('g');val('g-notes','Only a note');saveGamble();
    out.pokerFX=[S.gamble[0].buyinHKD,S.gamble[0].cashoutHKD,...cash()];
    S.gamble=[{...session,imported:'mp',acctId:'',cur:'HKD',buyin:0,buyinHKD:0,cashout:100,cashoutHKD:100}];
    openGambleModal('g');val('g-notes','Only a note');saveGamble();
    out.imported=[S.gamble[0].acctId,...cash()];
    S.gamble=[{...session,date:'2099-01-01'}];renderGamble();
    out.scheduled=[...cash(),pnlBoardTotals(['poker']).pnl,pnlBoardTotals([]).cost,el('g-sessions').textContent.includes('Test poker')];
    S.gamble=[{...session,margin:true,open:true,cashout:null,cashoutHKD:null}];S.pnlPieFilters=['poker'];renderGamble();
    out.marginPoker=[pnlBoardTotals(['poker']).worth,el('pnl-allocation-map')._allocationData.length];
    S.customSections=[{id:'cs',name:'Other games',base:'poker'}];S.gamble=[{...session,secId:'cs'}];
    S.pnlPieFilters=['cs'];S.pnlCalendarFilters=['cs'];renderGamble();window.confirm=()=>true;delCustomSection('cs');
    out.section=[S.gamble[0].secId,pnlBoardTotals(['poker']).pnl,el('g-sessions').textContent.includes('Test poker'),S.pnlPieFilters,S.pnlCalendarFilters];
    fresh();
    for(const margin of [false,true]){
      openPortModal('stock');val('port-name','TEST');val('port-qty',margin?2:1);
      val('port-entry',100);val('port-current',110);
      el('port-margin-toggle').classList.toggle('on',margin);savePortfolio();
    }
    out.rows=el('stock-list').querySelectorAll('[onclick^="openSell("]').length;
    S.privacy=true;applyPrivacy();renderGamble();out.masked=el('stock-list').innerText;
    fresh();
    openPhysicalAssetModal();val('fa-name','Computer');val('fa-acct','a');val('fa-cost',100);val('fa-market',140);savePhysicalAsset();
    const id=S.physicalAssets[0].id;
    openPhysicalAssetModal(id);val('fa-cost',125);savePhysicalAsset();
    out.history=[physicalAssetsStats().pnl,pnlCalendarEvents().reduce((n,x)=>n+x.value,0)];
    openPhysicalSale(id);val('fa-sell-value',260);val('fa-sell-date','2099-01-01');confirmPhysicalSale();
    out.saleButtons=el('physical-list').querySelectorAll('[onclick^="openPhysicalSale("],[onclick^="cancelPhysicalSale("]').length;
    openPhysicalSale(id);val('fa-sell-value',270);confirmPhysicalSale();
    out.rescheduled=[S.physicalAssets[0].valuationHistory.filter(v=>v.source==='sale').length,S.physicalAssets[0].saleValue];
    cancelPhysicalSale(id);loadS();
    out.cancelled=[!!S.physicalAssets[0].soldAt,physicalAssetsStats().pnl,S.physicalAssets[0].valuationHistory.map(v=>v.value),...cash()];
    return out;
  });
  assert.deepEqual(result.broker,['a',9900,1000]);
  assert.deepEqual(result.editBroker,result.broker);
  assert.deepEqual(result.legacy,['Corrected label','',80,10000,1000]);
  assert.deepEqual(result.pokerFX,[8000,8800,10800,1000]);
  assert.deepEqual(result.imported,['',10000,1000]);
  assert.deepEqual(result.scheduled,[10000,1000,0,0,true]);
  assert.deepEqual(result.marginPoker,[0,0]);
  assert.deepEqual(result.section,['',800,true,[],[]]);
  assert.equal(result.rows,2);
  assert.doesNotMatch(result.masked,/\d|%/);
  assert.deepEqual(result.history,[15,15]);
  assert.equal(result.saleButtons,2);
  assert.deepEqual(result.rescheduled,[1,270]);
  assert.deepEqual(result.cancelled,[false,15,[125,140],9875,1000]);
  assert.deepEqual(errors,[]);
  console.log('Investment funding, historical FX, scheduling, allocation, lots, privacy, physical history and sale reversal passed.');
}finally{await browser.close();}
