import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import test from 'node:test';
import {fileURLToPath} from 'node:url';

const here=path.dirname(fileURLToPath(import.meta.url));
const html=fs.readFileSync(path.join(here,'..','index.html'),'utf8');

function declaration(name){
  const start=html.indexOf(`function ${name}(`);
  assert.notEqual(start,-1,`missing function ${name}`);
  const next=html.indexOf('\nfunction ',start+10);
  return html.slice(start,next<0?html.length:next);
}

const code=[
  declaration('recordEffective'),
  declaration('ymd'),
  declaration('physicalAssetStatus'),
  declaration('physicalAssetMovements'),
  declaration('physicalHistoryThrough'),
  declaration('physicalMetalValueRaw'),
  declaration('physicalAssetDeductsCash'),
  declaration('ensurePhysicalAssetHistory'),
  declaration('recordPhysicalValuation'),
  declaration('physicalLatestMarketRaw'),
  declaration('physicalMarketValueRaw'),
  declaration('physicalAssetValueRaw'),
  declaration('physicalAssetValue'),
  declaration('physicalAssetsStats'),
  declaration('physicalReviewDue'),
  declaration('markPhysicalReviewed'),
  declaration('metalQuoteToAssetPerGram'),
  declaration('acctCashTxns'),
  declaration('acctPositionsCash'),
  declaration('acctAvailableCash'),
  declaration('acctFlows'),
  declaration('acctLiquidAssetValue'),
  declaration('acctInvestmentAssetValue'),
  `
  function today(){return '2027-01-01';}
  function parseDateOnly(s){const p=String(s).split('-').map(Number);return new Date(p[0],p[1]-1,p[2]);}
  function dateOnly(d){return new Date(d.getFullYear(),d.getMonth(),d.getDate());}
  const FX={USD:7.8,RMB:1.08,JPY:0.052};
  function toHKD(v,c){return (Number(v)||0)*(c&&c!=='HKD'?(FX[c]||1):1);}
  function portCountsInNet(){return true;}
  function gambleCountsInNet(){return true;}
  const laptop={id:'fa_laptop',name:'Laptop',category:'equipment',purchaseDate:'2026-01-01',cost:12000,costHKD:12000,cur:'HKD'};
  const gold={id:'fa_gold',name:'Gold',category:'metal',purchaseDate:'2026-01-01',cost:6000,costHKD:6000,cur:'HKD',weight:10,weightUnit:'g',purityPct:99.9,spotPricePerGram:700,priceTracking:'twelvedata'};
  const watch={id:'fa_watch',name:'Watch',category:'jewelry',purchaseDate:'2026-01-01',cost:8000,costHKD:8000,cur:'HKD',marketValue:7200,valuationDate:'2026-06-01'};
  const legacyDevice={id:'fa_legacy',name:'Old device',category:'equipment',fundingMode:'existing',costBasis:'opening',purchaseDate:'',cost:3000,costHKD:3000,cur:'HKD',marketValue:3000,valuationDate:'2027-01-01'};
  const S={portfolio:[],gamble:[],physicalAssets:[laptop,gold,watch,legacyDevice],fixedAssetReviewedYear:0};
  globalThis.reviewBefore=physicalReviewDue(new Date(2027,0,1));
  markPhysicalReviewed(new Date(2027,0,1));
  globalThis.reviewAfter=physicalReviewDue(new Date(2027,0,1));
  recordPhysicalValuation(watch,7600,'2026-12-01','manual');
  globalThis.results={
    goldMarket:physicalMetalValueRaw(gold),
    laptopMarket:physicalAssetValueRaw(laptop),
    watchMarket:physicalAssetValueRaw(watch),
    watchHistory:ensurePhysicalAssetHistory(watch).map(v=>v.value),
    stats:physicalAssetsStats(),
    legacyDeducts:physicalAssetDeductsCash(legacyDevice),
    oldRecordDeducts:physicalAssetDeductsCash(laptop),
    cashImpact:acctPositionsCash('cash'),
    goldUsdOzToHkdGram:metalQuoteToAssetPerGram(2400,'USD','oz','HKD')
  };
  S.physicalAssets.forEach(a=>a.acctId='cash');
  globalThis.cashAfterLink=acctPositionsCash('cash');
  watch.soldAt='2026-12-20';watch.saleValue=7000;watch.saleCur='HKD';watch.saleValueHKD=7000;watch.saleAcctId='cash';recordPhysicalValuation(watch,7000,watch.soldAt,'sale');
  globalThis.afterSale={value:physicalAssetValue(watch),stats:physicalAssetsStats(),cash:acctPositionsCash('cash'),history:ensurePhysicalAssetHistory(watch).map(v=>v.value)};
  S.portfolio=[{acctId:'cash',type:'stock',valueHKD:1000},{acctId:'cash',type:'pe',valueHKD:2000}];
  S.gamble=[{acctId:'cash',open:true,buyinHKD:500}];
  globalThis.classified={liquid:acctLiquidAssetValue('cash'),investment:acctInvestmentAssetValue('cash')};
  `
].join('\n');

const context={};vm.createContext(context);vm.runInContext(code,context);
assert.ok(Math.abs(context.results.goldMarket-6993)<0.01);
assert.equal(context.reviewBefore,true);
assert.equal(context.reviewAfter,false);
assert.equal(context.results.laptopMarket,12000);
assert.equal(context.results.watchMarket,7600);
assert.deepEqual([...context.results.watchHistory],[8000,7200,7600]);
assert.equal(context.results.stats.count,4);
assert.equal(context.results.legacyDeducts,false);
assert.equal(context.results.oldRecordDeducts,true);
assert.equal(context.results.cashImpact,0);
assert.equal(context.cashAfterLink,-26000);
assert.equal(context.afterSale.value,0);
assert.equal(context.afterSale.stats.count,3);
assert.equal(context.afterSale.stats.soldCount,1);
assert.equal(context.afterSale.stats.realizedCash,7000);
assert.equal(context.afterSale.stats.realizedPnl,-1000);
assert.equal(context.afterSale.cash,-19000);
assert.deepEqual([...context.afterSale.history],[8000,7200,7600,7000]);
assert.deepEqual({...context.classified},{liquid:1500,investment:2000});
assert.ok(Math.abs(context.results.goldUsdOzToHkdGram-601.86)<0.1);

assert.match(html,/id="h-invest"/);
assert.match(html,/const investmentAsset=/);
assert.match(html,/quickAsset\+investmentAsset\+fixedAsset\+receivable/);
assert.ok(html.indexOf('id="h-fixed"')<html.indexOf('id="h-recv"'));
assert.ok(html.indexOf('id="h-recv"')<html.indexOf('id="h-invest"'));
assert.ok(html.indexOf('id="h-invest"')<html.indexOf('id="h-quick"'));
assert.doesNotMatch(html,/id="h-liquid"/);
assert.match(html,/physicalFixedAssets:/);
assert.match(html,/Current market value \(HKD\)/);
assert.match(html,/Confirm sale/);
assert.match(html,/XAU\/USD/);
assert.match(html,/AI valuation research \(never auto-fills\)/);
assert.match(html,/id="fa-funding-mode"/);
assert.match(html,/Existing asset \(link only, no deduction\)/);
assert.match(declaration('savePhysicalAsset'),/fundingMode/);
assert.match(declaration('savePhysicalAsset'),/if\(deducts\)/);
assert.match(declaration('savePhysicalAsset'),/markPhysicalReviewed\(\)/);
assert.match(html,/id="physical-review-badge"/);

console.log('Physical fixed-asset valuation, cash movement, and classification tests passed.');

test('asset purchases, valuations and proceeds post once on their own dates',()=>{
  const scenario=vm.createContext({});
  vm.runInContext(code,scenario);
  vm.runInContext(`
    S.accounts=[{id:'card',opening:0},{id:'bank',opening:500}];
    S.txns=[];S.portfolio=[];S.gamble=[];
    const asset={id:'dated',name:'Camera',acctId:'card',cur:'HKD',purchaseDate:'2027-01-02',cost:100,costHKD:100,
      soldAt:'2027-01-04',saleAcctId:'bank',saleValueHKD:150,saleValue:150,
      marketValue:150,valuationDate:'2027-01-04',valuationHistory:[
        {date:'2027-01-02',value:100,ts:1,source:'purchase'},
        {date:'2027-01-04',value:150,ts:2,source:'sale'},
        {date:'2027-01-03',value:120,ts:3,source:'manual'}]};
    S.physicalAssets=[asset];
    globalThis.snapshot=through=>{
      const stats=physicalAssetsStats(through);
      return [stats.count,stats.soldCount,stats.value,stats.totalCost,stats.pnl,stats.realizedCash,
        acctAvailableCash('card',null,through),acctFlows('card',through).out,
        acctAvailableCash('bank',null,through),acctFlows('bank',through).inn];
    };
    globalThis.raw=()=>JSON.stringify([asset,S.txns]);
  `,scenario);
  const before=scenario.raw();
  for(const [date,expected] of [
    ['2027-01-01',[0,0,0,0,0,0,0,0,500,0]],
    ['2027-01-02',[1,0,100,100,0,0,-100,100,500,0]],
    ['2027-01-03',[1,0,120,100,20,0,-100,100,500,0]],
    ['2027-01-04',[0,1,0,100,50,150,-100,100,650,150]],
    ['2027-01-05',[0,1,0,100,50,150,-100,100,650,150]],
  ])assert.deepEqual([...scenario.snapshot(date)],expected,date);
  assert.equal(scenario.acctAvailableCash('card','dated','2027-01-04'),0);
  assert.equal(scenario.raw(),before,'reading the ledger never posts extra transactions');
});

test('legacy undated purchases post, link-only assets wait for actual sale receipts',()=>{
  const purchase={id:'old',acctId:'a',costHKD:80,cost:10,cur:'USD'};
  const linked={...purchase,fundingMode:'existing',soldAt:'2027-02-01',saleValueHKD:90,saleAcctId:'b'};
  assert.equal(context.physicalAssetMovements(purchase)[0].amtHKD,80);
  assert.equal(context.physicalAssetMovements(linked).length,0);
  const rows=context.physicalAssetMovements(linked,'2027-02-01');
  assert.equal(rows.length,1);
  assert.deepEqual([rows[0].acctId,rows[0].direction,rows[0].amtHKD],['b','in',90]);
});
