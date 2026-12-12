import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';
const html=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
function declaration(name){const start=html.indexOf('function '+name+'(');assert.notEqual(start,-1,name);const end=html.indexOf('\nfunction ',start+10);return html.slice(start,end<0?html.length:end);}
const names=['recordEffective','dateOnly','parseDateOnly','loanPayments','loanPaymentsThrough','loanBasisRate','loanPaymentBasis','loanInterestSettled','loanPrincipalFx','loanPrincipalReturned','loanInterestReceived','loanOutstandingPrincipal','loanInterestMode','loanEstimateTerms','loanExpectedInterest','loanAccruedTotal','loanInterestWaived','loanAccruedOutstanding','privateLoanStats','privateLoanCompleted','privateLoanBoardStats','pnlBoardTotals','loanYieldDay','loanYieldState','loanYieldPerformance','privateLoanYieldStats','loanHistoryFieldsMatch','loanEstimateChanges','loanStatusChanges','saveLoanForecast','savePrivateLoan'];
const usdLoan=()=>({id:'loan',borrower:'Synthetic',principal:1000,principalHKD:8000,fixedInterest:100,fixedInterestHKD:800,interestMode:'fixed',annualRate:0,cur:'USD',acctId:'bank',startDate:'2026-09-01',dueDate:'2026-10-01',notes:'Original',payments:[{id:'p1',date:'2026-09-11',principal:200,principalHKD:1560,interest:25,interestHKD:195}]});
function fixture(loan=usdLoan()){
 const elements={},c=vm.createContext({S:{privateLoans:[loan],txns:[{id:'open',loanId:loan.id,type:'loan_move',loanPhase:'open',date:loan.startDate,amtHKD:loan.principalHKD},{id:'paid',loanId:loan.id,loanPaymentId:'p1',type:'loan_move',loanPhase:'payment',amtHKD:1755}],accounts:[],portfolio:[],gamble:[],friends:[]},today:()=> '2026-10-01',tt:(_zh,en)=>en,t:k=>k,physicalAssetsStats:()=>({pnl:0,totalCost:0,cost:0,value:0}),acctCountsInNet:()=>true,pnlNetExcluded:()=>false});
 c.document={getElementById:id=>elements[id]||(elements[id]={value:''})};c.errors=[];c.showToast=s=>c.errors.push(s);c.saveOK=true;c.saved=0;c.closed=0;
 c.saveS=()=>{c.saved++;return c.saveOK;};c.closeM=()=>c.closed++;c.renderGamble=()=>{};c.renderHome=()=>{};c.refreshWallet=()=>{};
 c.syncLoanOpenTxn=()=>{throw Error('Forecast edits must not rebuild any cash transaction');};c.toHKD=()=>{throw Error('Forecast edits must not use current FX');};
 vm.runInContext(names.map(declaration).join('\n'),c);
 const set=(id,v)=>c.document.getElementById(id).value=String(v??'');const terms=c.loanEstimateTerms(loan),state=c.loanYieldState(loan);
 for(const [id,v] of Object.entries({'loan-edit-id':loan.id,'loan-borrower':loan.borrower,'loan-principal-in':loan.principal,'loan-interest-mode':c.loanInterestMode(loan),'loan-rate':terms.annualRate,'loan-fixed-interest':terms.amount,'loan-cur':loan.cur||'HKD','loan-start':loan.startDate,'loan-due':loan.dueDate,'loan-acct':loan.acctId,'loan-notes':loan.notes,'loan-yield-state':state.state,'loan-yield-date':state.date}))set(id,v);
 return {c,l:loan,set};
}
const closeTo=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-8,`${actual} != ${expected}`);
const financial=c=>JSON.stringify({txns:c.S.txns,loans:c.S.privateLoans.map(({interestEstimate,yieldStatus,notes,borrower,...l})=>l)});
test('first and subsequent repayments do not lock an estimate or reprice historical FX',()=>{
 for(const count of [1,2]){
  const l=usdLoan();if(count===2)l.payments.push({id:'p2',date:'2026-09-21',principal:100,principalHKD:790,interest:5,interestHKD:39});
  const {c,set}=fixture(l),before=financial(c),paid=l.payments,board=c.pnlBoardTotals(['loan']),yieldBefore=c.loanYieldPerformance(l);
  set('loan-fixed-interest',200);c.savePrivateLoan();
  assert.equal(c.errors.length,0);assert.equal(c.loanExpectedInterest(l),1600);assert.equal(c.loanAccruedTotal(l),800);assert.equal(l.fixedInterest,100);assert.equal(l.fixedInterestHKD,800);assert.equal(l.principalHKD,8000);
  assert.equal(l.payments,paid);assert.equal(financial(c),before);assert.equal(c.closed,1);
  assert.equal(JSON.stringify(c.loanYieldPerformance(l)),JSON.stringify(yieldBefore),'forecasts never enter received yield');
  assert.equal(JSON.stringify(c.pnlBoardTotals(['loan'])),JSON.stringify(board),'P&L overview still excludes unpaid interest');
  const terms=c.loanEstimateTerms(l);assert.equal(terms.amount,200);assert.equal(terms.currency,'USD');assert.equal(terms.basisRate,8);
 }
});
test('lowering to below receipts or to zero never nets excess interest against unpaid principal',()=>{
 for(const estimate of [10,0]){
  const {c,l,set}=fixture(),before=financial(c);set('loan-fixed-interest',estimate);c.savePrivateLoan();
  assert.equal(c.loanExpectedInterest(l),estimate*8);assert.equal(c.loanAccruedOutstanding(l),600);assert.equal(c.loanOutstandingPrincipal(l),6400);assert.equal(c.privateLoanCompleted(l),false);assert.equal(financial(c),before);
 }
});
test('a forecast cannot reopen a paid or waived loan, close an unpaid loan, or alter net assets',()=>{
 for(const [interest,waiver,closed] of [[100,0,true],[25,600,true],[25,0,false]]){
  const l={...usdLoan(),payments:[{date:'2026-10-01',principal:1000,principalHKD:7800,interest,interestHKD:interest*8}]};
  if(waiver)l.interestWaiver={date:'2026-10-01',amountHKD:waiver};
  const {c,set}=fixture(l);c.today=()=> '2026-10-15';
  const before=financial(c),stats=JSON.stringify(c.privateLoanStats());
  assert.equal(c.privateLoanCompleted(l),closed);assert.equal(c.privateLoanStats().count,closed?0:1);
  assert.equal(c.privateLoanStats().asset,closed?0:600);
  for(const estimate of [200,0]){
   set('loan-fixed-interest',estimate);c.savePrivateLoan();
   assert.equal(c.loanExpectedInterest(l),estimate*8);
   assert.equal(c.privateLoanCompleted(l),closed);assert.equal(JSON.stringify(c.privateLoanStats()),stats);
   assert.equal(financial(c),before);
  }
 }
});
test('rate estimates use remaining principal while the original annual-rate record is preserved',()=>{
 const l={...usdLoan(),interestMode:'rate',annualRate:36.5};const {c,set}=fixture(l),before=financial(c);
 set('loan-rate',18.25);c.savePrivateLoan();closeTo(c.loanExpectedInterest(l),104);closeTo(c.loanAccruedTotal(l),208);assert.equal(l.annualRate,36.5);assert.equal(financial(c),before);
});
test('legacy HKD-only, missing-native and missing-date records need no reconstruction or migration',()=>{
 for(const dates of [{startDate:'2026-09-01',dueDate:'2026-10-01'},{}]){
  const l={id:'legacy',principalHKD:10000,fixedInterestHKD:300,interestMode:'fixed',...dates,payments:[{date:'2026-09-11',principalHKD:1000,interestHKD:100}]};
  const {c,set}=fixture(l),before=financial(c);assert.equal(c.loanEstimateTerms(l).currency,'HKD');set('loan-fixed-interest',350);c.savePrivateLoan();
  assert.equal(c.errors.length,0);assert.equal(c.loanExpectedInterest(l),350);assert.equal(financial(c),before);assert.equal(l.fixedInterestHKD,300);assert.equal(l.principal,undefined);
  if(!dates.startDate){assert.equal(c.loanYieldPerformance(l).counted,false);assert.equal(c.loanAccruedTotal(l),0);}
 }
});
test('invalid estimates and historical-field edits are rejected without mutating the record',()=>{
 for(const bad of ['-1','Infinity','NaN','']){const {c,set}=fixture(),before=JSON.stringify(c.S);set('loan-fixed-interest',bad);c.savePrivateLoan();assert.equal(JSON.stringify(c.S),before);assert.ok(c.errors.length);}
 for(const [id,value] of [['loan-principal-in',900],['loan-cur','HKD'],['loan-start','2026-09-02'],['loan-due','2026-11-01'],['loan-acct','other']]){
  const {c,set}=fixture(),before=JSON.stringify(c.S);set(id,value);c.savePrivateLoan();assert.equal(JSON.stringify(c.S),before);assert.ok(c.errors.length);
 }
});
test('save failure rolls back forecast and statistics metadata exactly',()=>{
 const {c,set}=fixture(),before=JSON.stringify(c.S);c.saveOK=false;set('loan-fixed-interest',200);set('loan-yield-state','bad_debt');set('loan-yield-date','2026-09-21');c.savePrivateLoan();
 assert.equal(JSON.stringify(c.S),before);assert.equal(c.closed,0);
});
test('a saved optional forecast round-trips while legacy fields and receipts remain intact',()=>{
 const {c,l,set}=fixture(),before=financial(c);set('loan-fixed-interest',200);c.savePrivateLoan();
 const restored=JSON.parse(JSON.stringify(l)),next=fixture(restored);assert.equal(next.c.loanEstimateTerms(restored).amount,200);assert.equal(next.c.loanExpectedInterest(restored),1600);assert.equal(next.c.loanAccruedTotal(restored),800);assert.equal(financial(c),before);
});
test('foreign loans missing original principal or repayment amounts are omitted only from yield',()=>{
 const {c}=fixture(),good=usdLoan();
 const payment={date:'2026-09-11',principalHKD:7800,interestHKD:100};
 const incomplete=[undefined,null,'',0,-1,'invalid'].map(principal=>({...usdLoan(),payments:[{...payment,principal}]}));
 incomplete.push({...usdLoan(),principal:undefined,payments:[{...payment,principal:1000}]});
 c.S.privateLoans=[good,...incomplete];
 const before=JSON.stringify(c.S);
 for(const loan of incomplete){
  const result=c.loanYieldPerformance(loan);
  assert.equal(result.counted,false);assert.equal(result.reason,'fx_basis');assert.equal(result.rate,null);
 }
 assert.equal(c.loanOutstandingPrincipal(incomplete[0]),200,'legacy cash fallback remains unchanged');
 const stats=c.privateLoanYieldStats(),valid=c.loanYieldPerformance(good);
 assert.equal(stats.omitted,incomplete.length);assert.equal(stats.count,1);
 for(const key of ['capitalDays','interest','fx','gain','rate'])assert.equal(stats[key],valid[key]);
 assert.equal(JSON.stringify(c.S),before);
});
test('interest-only receipts, future foreign receipts and legacy HKD loans keep their valid yield',()=>{
 const {c}=fixture();
 const interestOnly={...usdLoan(),payments:[{date:'2026-09-11',interestHKD:30},{date:'2099-01-01',principalHKD:7800}]};
 const result=c.loanYieldPerformance(interestOnly);
 assert.equal(result.counted,true);assert.equal(result.interest,30);assert.equal(result.capitalDays,240000);
 assert.equal(c.loanYieldPerformance({cur:'HKD',principalHKD:500,startDate:'2026-09-01',payments:[{date:'2026-09-11',principalHKD:500}]}).capitalDays,5000);
});
test('capital-days weight partial and completed loans instead of averaging percentages',()=>{
 const {c}=fixture();c.S.privateLoans=[
  {principalHKD:1000,startDate:'2026-09-01',payments:[{date:'2026-09-11',principalHKD:500,interestHKD:50}]},
  {principalHKD:2000,startDate:'2026-09-01',payments:[{date:'2026-10-01',principalHKD:2000,interestHKD:100}]},
 ];const before=JSON.stringify(c.S),st=c.privateLoanYieldStats();
 assert.equal(st.count,2);assert.equal(st.capitalDays,80000);assert.equal(st.gain,150);closeTo(st.rate,68.4375);assert.equal(JSON.stringify(c.S),before);
});
test('future payments, same-day returns and incomplete dates are not assigned invented holding periods',()=>{
 const {c}=fixture();const base={principalHKD:1000,startDate:'2026-09-01'};
 const future={...base,payments:[{date:'2026-11-01',principalHKD:1000,interestHKD:500}]};assert.equal(c.loanYieldPerformance(future).gain,0);assert.equal(c.loanYieldPerformance(future).capitalDays,30000);
 assert.equal(c.loanYieldPerformance({...base,startDate:'2026-11-01'}).reason,'scheduled');
 assert.equal(c.loanYieldPerformance({...base,payments:[{date:'2026-09-01',principalHKD:1000,interestHKD:10}]}).reason,'zero_days');
 assert.equal(c.loanYieldPerformance({principalHKD:1000,payments:[]}).reason,'dates');
 assert.equal(c.loanYieldPerformance({...base,payments:[{principalHKD:100}]}).reason,'dates');
 assert.equal(c.loanYieldPerformance({...base,payments:[{date:'2026-02-30',principalHKD:100}]}).reason,'dates');
 assert.equal(c.loanYieldPerformance({...base,payments:[{date:'2026-09-11',principalHKD:1001}]}).reason,'overpaid');
 assert.equal(c.loanYieldPerformance({...usdLoan(),payments:[{date:'2026-09-11',interest:25}]}).reason,'cash');
});
test('cancellation does not invent loss; explicit bad debt stops capital-days and later recovery reduces loss',()=>{
 const {c}=fixture();const l={principalHKD:1000,startDate:'2026-09-01',payments:[],yieldStatus:{state:'bad_debt',date:'2026-09-11'}};
 let st=c.loanYieldPerformance(l);assert.equal(st.capitalDays,10000);assert.equal(st.loss,1000);assert.equal(st.gain,-1000);assert.equal(st.rate,-3650);
 l.payments.push({date:'2026-09-21',principalHKD:400,interestHKD:10});st=c.loanYieldPerformance(l);assert.equal(st.capitalDays,10000);assert.equal(st.loss,600);assert.equal(st.gain,-590);
 l.yieldStatus={state:'cancelled'};assert.equal(c.loanYieldPerformance(l).reason,'cancelled');c.S.privateLoans=[l];assert.equal(c.privateLoanYieldStats().loss,0);assert.equal(c.privateLoanYieldStats().rate,null);
 l.yieldStatus={state:'included'};st=c.loanYieldPerformance(l);assert.equal(st.loss,0);assert.equal(st.gain,10);assert.equal(st.capitalDays,26000);
});
test('legacy explicit statuses work without rewriting them; unknown dates show coverage limits',()=>{
 const {c}=fixture();const dead={principalHKD:1000,startDate:'2026-09-01',dead:true,deadDate:'2026-09-11',payments:[]},cancel={principalHKD:2000,startDate:'2026-09-01',cancelled:true,payments:[]},missing={principalHKD:500,dead:true,payments:[]};
 c.S.privateLoans=[dead,cancel,missing];const before=JSON.stringify(c.S),st=c.privateLoanYieldStats();assert.equal(st.count,1);assert.equal(st.cancelled,1);assert.equal(st.omitted,1);assert.equal(st.loss,1000);assert.equal(JSON.stringify(c.S),before);
});
test('foreign received yield uses historical principal-days and actual HKD receipts and FX',()=>{
 const {c,l}=fixture(),st=c.loanYieldPerformance(l);assert.equal(st.capitalDays,208000);assert.equal(st.interest,195);assert.equal(st.fx,-40);assert.equal(st.gain,155);closeTo(st.rate,155*36500/208000);
});
test('same-day cash gains and bad-debt losses remain in portfolio cash return without inventing a holding day',()=>{
 const {c}=fixture(),sameDay={principalHKD:1000,startDate:'2026-09-01',payments:[],yieldStatus:{state:'bad_debt',date:'2026-09-01'}};
 c.S.privateLoans=[sameDay];let st=c.privateLoanYieldStats();assert.equal(st.capitalDays,0);assert.equal(st.gain,-1000);assert.equal(st.rate,null);
 c.S.privateLoans.push({principalHKD:1000,startDate:'2026-09-01',payments:[{date:'2026-10-01',principalHKD:1000,interestHKD:50}]});
 st=c.privateLoanYieldStats();assert.equal(st.capitalDays,30000);assert.equal(st.gain,-950);closeTo(st.rate,-950*36500/30000);
});

test('malformed optional estimates consistently fall back to original terms without rewriting history',()=>{
 for(const interestMode of ['fixed','rate'])for(const bad of [{version:9},{basisRate:0},{currency:'unknown'},{annualRate:Infinity}]){
  const l={...usdLoan(),interestMode,annualRate:36.5}, {c}=fixture(l),original=c.loanAccruedTotal(l);
  l.interestEstimate={version:1,mode:interestMode,amount:9999,amountHKD:79992,basisRate:8,currency:'USD',annualRate:99,...bad};
  const before=JSON.stringify(l);assert.equal(c.loanAccruedTotal(l),original);assert.equal(c.loanEstimateTerms(l).annualRate,36.5);assert.equal(JSON.stringify(l),before);
 }
});

test('editing the due date and yield status together preserves the frozen foreign estimate',()=>{
 const l={...usdLoan(),payments:[]}, {c,set}=fixture(l);
 set('loan-fixed-interest',150);c.savePrivateLoan();
 const estimate=JSON.stringify(l.interestEstimate);
 c.toHKD=n=>n*10;c.acctCash=()=>20000;c.friendNameKey=s=>s;c.newFriendId=()=>'friend';
 c.syncLoanOpenTxn=()=>{};c.getAcct=()=>null;
 set('loan-due','2026-10-15');set('loan-yield-state','cancelled');
 const before=JSON.stringify(c.S);c.saveOK=false;c.savePrivateLoan();assert.equal(JSON.stringify(c.S),before);
 c.saveOK=true;c.savePrivateLoan();
 const saved=c.S.privateLoans[0];
 assert.equal(saved.yieldStatus?.state,'cancelled');assert.equal(saved.fixedInterestHKD,800);
 assert.equal(JSON.stringify(saved.interestEstimate),estimate);assert.equal(c.loanExpectedInterest(saved),1200);
});
test('a failed repayment reversal retains the payment, wallet entry and displayed yield',()=>{
 const {c,l}=fixture(),before=JSON.stringify(c.S),rate=c.loanYieldPerformance(l).rate;
 vm.runInContext(declaration('deleteLoanPayment'),c);c.confirm=()=>true;c.saveOK=false;
 c.deleteLoanPayment(l.id,'p1');assert.equal(JSON.stringify(c.S),before);assert.equal(c.loanYieldPerformance(l).rate,rate);
});

test('failed loan removal restores the complete ledger',()=>{
 const {c,l}=fixture(),before=JSON.stringify(c.S);
 vm.runInContext(declaration('deletePrivateLoan'),c);c.confirm=()=>true;c.saveOK=false;
 c.deletePrivateLoan(l.id);assert.equal(JSON.stringify(c.S),before);
});
test('changing borrower updates the linked friend and rolls back on storage failure',()=>{
 const {c,l,set}=fixture();c.friendNameKey=s=>s.toLowerCase();c.newFriendId=()=>'new';
 l.friendId='original';c.S.friends=[{id:'original',name:l.borrower}];
 const before=JSON.stringify(c.S);set('loan-borrower','New name');c.saveOK=false;c.savePrivateLoan();
 assert.equal(JSON.stringify(c.S),before);c.saveOK=true;c.savePrivateLoan();
 assert.equal(l.friendId,'new');assert.equal(c.S.friends.find(f=>f.id===l.friendId).name,l.borrower);
});
