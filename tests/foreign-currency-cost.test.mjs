import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
const html=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
function declaration(name){
  const start=html.indexOf('function '+name+'(');
  assert.notEqual(start,-1);
  for(let end=html.indexOf('\n',start);end>=0;end=html.indexOf('\n',end+1)){
    const code=html.slice(start,end);try{new vm.Script(code);return code;}catch{}
  }
  throw Error(name);
}
function fixture(patch={}){
  const elements={};
  const c=vm.createContext({S:{portfolio:[{id:'p',name:'FX test',type:'stock',qty:10,entryPrice:100,currentPrice:100,cur:'USD',costHKD:8000,valueHKD:7800,acctId:'a',...patch}],gamble:[],physicalAssets:[]},
    document:{getElementById:id=>elements[id]||(elements[id]={value:'',classList:{contains:()=>false}})},
    rate:7.8,toHKD:(a,cur)=>cur==='HKD'?a:a*c.rate,t:s=>s,today:()=> '2026-09-07',
    tt:s=>s,showToast:(s)=>c.toast=s,getAcct:()=>({id:'a'}),acctLabel:()=> 'Test',acctAvailableCash:()=>1e9,
    logChange:()=>{},recordPriceSnapshot:()=>{},saveS:()=>true,closeM:()=>{},refreshAllViews:()=>{},renderGamble:()=>{},renderHome:()=>{},refreshWallet:()=>{}});
  vm.runInContext(['combineHoldingUnits','validIconImage','confirmSell','savePortfolio','acctPositionsCash'].map(declaration).join('\n'),c);
  c.S._sellId='p';
  const fill=(id,value)=>c.document.getElementById(id).value=String(value);
  const sell=(qty,px=100)=>{fill('sell-qty',qty);fill('sell-price',px);c.confirmSell();};
  const edit=()=>{
    const p=c.S.portfolio.find(p=>p.id==='p');
    for(const [field,value] of Object.entries({type:p.type,name:p.name,qty:p.qty,entry:p.entryPrice,current:p.currentPrice,exit:p.exitPrice||'',cur:p.cur,acct:p.acctId,'edit-id':p.id,notes:'Changed note'}))fill('port-'+field,value);
    c.savePortfolio();
  };
  return {c,sell,edit,fill};
}
test('partial USD sale preserves total acquisition cost and actual cash proceeds',()=>{
  const {c,sell}=fixture();sell(5);
  assert.equal(c.S.portfolio.reduce((sum,p)=>sum+p.costHKD,0),8000);
  assert.equal(c.S.portfolio.find(p=>p.exitPrice).costHKD,4000);
  assert.equal(10000+c.acctPositionsCash('a'),5900);
  assert.equal(c.S.portfolio.find(p=>p.exitPrice).valueHKD-4000,-100);
});
test('successive fractional sales conserve every cent of historical basis',()=>{
  const {c,sell}=fixture({qty:3,costHKD:100.01});
  sell(1);c.rate=9;sell(1);c.rate=6;sell(1);
  assert.equal(Math.round(c.S.portfolio.reduce((sum,p)=>sum+p.costHKD,0)*100),10001);
  assert.equal(c.S.portfolio.every(p=>!!p.exitPrice),true);
});
test('ordinary open-position editing does not change historical cost after FX moves',()=>{
  const {c,edit}=fixture();edit();
  assert.equal(c.S.portfolio[0].costHKD,8000);
  assert.equal(c.S.portfolio[0].valueHKD,7800);
  assert.equal(c.S.portfolio[0].notes,'Changed note');
});
test('ordinary closed-position editing preserves settled proceeds as well as cost',()=>{
  const {c,edit}=fixture({exitPrice:110,exitDate:'2026-09-01',valueHKD:8800});edit();
  assert.equal(c.S.portfolio[0].costHKD,8000);
  assert.equal(c.S.portfolio[0].valueHKD,8800);
});
test('new buys still convert at purchase FX and merge by adding historical costs',()=>{
  const {c,edit,fill}=fixture();edit();
  fill('port-edit-id','');fill('port-qty',5);c.savePortfolio();
  assert.equal(c.S.portfolio.length,1);assert.equal(c.S.portfolio[0].costHKD,11900);
  assert.equal(c.S.portfolio[0].qty,15);
});
test('partial sale with missing historical basis is rejected without inventing a cost',()=>{
  const {c,sell}=fixture({costHKD:undefined});const before=JSON.stringify(c.S.portfolio);sell(5);
  assert.equal(JSON.stringify(c.S.portfolio),before);assert.ok(c.toast);
});
test('margin cash receives only proceeds minus allocated historical borrowing',()=>{
  const {c,sell}=fixture({margin:true});sell(5);
  assert.equal(c.acctPositionsCash('a'),-100);
});
test('crypto and zero-cost positions retain their stored cost on partial sale',()=>{
  for(const cost of [8000,0]){
    const {c,sell}=fixture({type:'crypto',costHKD:cost});sell(5);
    assert.equal(c.S.portfolio.reduce((sum,p)=>sum+p.costHKD,0),cost);
  }
});
test('closed positions cannot be sold twice',()=>{
  const {c,sell}=fixture({exitPrice:100});const before=JSON.stringify(c.S.portfolio);sell(5);
  assert.equal(JSON.stringify(c.S.portfolio),before);
});
test('invalid sale inputs and missing basis on ordinary edit do not mutate holdings',()=>{
  for(const value of [NaN,Infinity,-1]){
    const {c,sell}=fixture();const before=JSON.stringify(c.S.portfolio);sell(value);
    assert.equal(JSON.stringify(c.S.portfolio),before);
  }
  const {c,edit}=fixture({costHKD:null});const before=JSON.stringify(c.S.portfolio);edit();
  assert.equal(JSON.stringify(c.S.portfolio),before);assert.ok(c.toast);
});
test('micro lots preserve sale proceeds, exact remainders and basis through final sale',()=>{
  const {c,sell}=fixture({type:'crypto',cur:'HKD',qty:0.000001,entryPrice:1e6,currentPrice:1e6,costHKD:1,valueHKD:1});
  sell(0.0000006,1e6);
  const remaining=c.S.portfolio.find(p=>!p.exitPrice);
  assert.equal(remaining.qty,4e-7);
  assert.equal(remaining.costHKD,.40);
  assert.equal(remaining.valueHKD,.40);
  sell(4e-7,1e6);
  assert.equal(c.S.portfolio.filter(p=>!p.exitPrice).length,0);
  assert.equal(c.acctPositionsCash('a'),0);
  assert.equal(c.combineHoldingUnits(.3,-.1),.2);
  assert.equal(c.combineHoldingUnits(1e-9,-9e-10),1e-10);
  assert.equal(c.combineHoldingUnits(.2,.1),.3);
});
test('rejected sale is not persisted by the next unrelated save',()=>{
  for(const qty of [1,10]){
    const {c,sell}=fixture(),before=JSON.stringify(c.S.portfolio);
    c.S.changelog=[];c.S.priceHist=[];
    c.logChange=()=>c.S.changelog.push('sell');
    c.recordPriceSnapshot=()=>c.S.priceHist.push('snapshot');
    c.saveS=()=>false;
    c.closeM=()=>assert.fail('failed sale must leave the form open');
    sell(qty,105);
    assert.equal(JSON.stringify(c.S.portfolio),before);
    assert.equal(c.S.changelog.length,0);
    assert.equal(c.S.priceHist.length,0);
  }
});
test('invalid signed trade inputs are rejected, a zero mark is preserved',()=>{
  const {c,edit,fill}=fixture();
  edit();
  const before=JSON.stringify(c.S.portfolio);
  for(const [field,amount] of [['qty',-1],['qty',0],['entry',-100],['current',-5],['exit',-2],['exit',0],['qty',Infinity]]){
    edit();c.toast='';fill('port-'+field,amount);c.savePortfolio();
    assert.ok(c.toast,field);
    assert.equal(JSON.stringify(c.S.portfolio),before);
  }
  edit();fill('port-current',0);c.savePortfolio();
  assert.equal(c.S.portfolio[0].currentPrice,0);
  assert.equal(c.S.portfolio[0].valueHKD,0);
  assert.equal(c.S.portfolio[0].costHKD,8000);
});
