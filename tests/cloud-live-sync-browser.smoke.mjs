// Real browser/crypto, synthetic authenticated vault, no external requests.
import {createPreviewServer} from '../scripts/preview-myfin.mjs';
import assert from 'node:assert/strict';
const {chromium}=await import(process.env.MYFIN_PLAYWRIGHT_PATH||'playwright');
const server=createPreviewServer();
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
const project='https://synthetic-test.supabase.co';
const userId='00000000-0000-4000-8000-000000000001';
const browser=await chromium.launch({headless:true,executablePath:process.env.MYFIN_BROWSER_EXECUTABLE});
let remote=null;
const errors=[],requests=[];
async function device(width,name){
  const context=await browser.newContext({viewport:{width,height:850},serviceWorkers:'block'});
  await context.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin===origin)return route.continue();
    if(url.origin!==project)return route.abort();
    if(url.pathname==='/auth/v1/token')return route.fulfill({json:{
      access_token:'synthetic-access',refresh_token:'synthetic-refresh',
      expires_at:Math.floor(Date.now()/1000)+3600,user:{id:userId,email:'synthetic@example.test'}
    }});
    assert.equal(req.headers().authorization,'Bearer synthetic-access');
    requests.push({device:name,method:req.method(),select:url.searchParams.get('select')});
    if(req.method()==='GET'){
      const data=url.searchParams.get('select')==='ver'&&remote?{ver:remote.ver}:remote;
      return route.fulfill({json:data?[data]:[]});
    }
    if(req.method()==='POST'){
      if(remote)return route.fulfill({status:409,json:{}});
      remote=req.postDataJSON();return route.fulfill({status:201,json:[{ver:remote.ver}]});
    }
    if(req.method()==='PATCH'){
      if(url.searchParams.get('ver')!=='eq.'+remote.ver)return route.fulfill({json:[]});
      remote=req.postDataJSON();return route.fulfill({json:[{ver:remote.ver}]});
    }
    throw Error('Unexpected synthetic request');
  });
  const page=await context.newPage();
  page.on('pageerror',e=>errors.push(e.message));
  page.on('dialog',d=>d.accept());
  // Shorten the foreground interval for this test only. Keep write and retry
  // timers intact, so a missing scheduler cannot pass by manual refresh.
  await page.addInitScript(()=>{
    const original=window.setTimeout;
    window.setTimeout=(fn,ms,...args)=>original(fn,ms===15000?600:ms,...args);
  });
  await page.goto(origin);
  await page.waitForFunction(()=>!_refreshing);
  await page.evaluate(async({project,userId,ver})=>{
    S=createAppState();S.automationPaused=true;S.motionMode='quiet';
    S.fx={...DEFAULT_FX,updated:Date.now()};
    S.cloud={authVersion:2,linked:true,on:false,userId,vaultId:'synthetic',url:project,
      key:'sb_publishable_test',pass:'synthetic only',ver,pending:false};
    cloudAuthClient().configure(project,S.cloud.key);
    await cloudAuthClient().signIn('synthetic@example.test','synthetic password');
    saveS({skipCloud:true});renderHome();
  },{project,userId,ver:remote?.ver||0});
  assert.equal(await page.evaluate(()=>cloudReady()),false,'sign-in alone cannot enable sync');
  await page.evaluate(()=>cloudResumeSession());
  await page.waitForFunction(()=>cloudReady()&&!S.cloud.pending&&S.cloud.ver>=1);
  return {page,context};
}
const add=async(page,id)=>page.evaluate(id=>{
  S.txns.push({id,date:today(),type:'expense',amount:12,amtHKD:12,cur:'HKD',catId:'food',acctId:'cash'});
  saveS();refreshAllViews();
},id);
const received=(page,id)=>page.waitForFunction(id=>cloudReady()&&S.txns.some(t=>t.id===id)&&!S.cloud.pending,id,{timeout:15000});
try{
  const phone=await device(393,'phone');
  const computer=await device(1280,'computer');
  await computer.page.evaluate(()=>goTabIndex(2));
  // Nothing on the receiving device is clicked or manually refreshed.
  await add(phone.page,'phone-one');await received(computer.page,'phone-one');
  assert.equal(await computer.page.evaluate(()=>S.activeTab),'gamble');
  await add(phone.page,'phone-two');await received(computer.page,'phone-two');
  await add(computer.page,'computer-one');await received(phone.page,'computer-one');
  assert.ok(!JSON.stringify(remote).includes('computer-one'),'remote stores encrypted content');
  // While a form is open, an incoming update waits rather than dropping a draft.
  await computer.page.evaluate(()=>openLoanModal());
  await computer.page.locator('#loan-borrower').fill('Unsaved draft');
  await add(phone.page,'after-draft');
  await computer.page.waitForFunction(()=>document.querySelector('#cloud-status').textContent.includes('編輯完成'));
  assert.equal(await computer.page.locator('#loan-borrower').inputValue(),'Unsaved draft');
  assert.equal(await computer.page.evaluate(()=>S.txns.some(t=>t.id==='after-draft')),false);
  await computer.page.evaluate(()=>closeM('m-loan'));await received(computer.page,'after-draft');
  // Offline edits remain durable and synchronize when the connection returns.
  await phone.context.setOffline(true);
  await phone.page.waitForFunction(()=>!navigator.onLine);
  await add(phone.page,'offline-edit');
  assert.ok(await phone.page.evaluate(()=>JSON.parse(localStorage.getItem(profileKey())).cloud.pending));
  await phone.context.setOffline(false);await received(computer.page,'offline-edit');
  // Simultaneous offline/online writes stop with both copies preserved.
  await computer.context.setOffline(true);
  await computer.page.waitForFunction(()=>!navigator.onLine);
  await add(computer.page,'computer-conflict');await add(phone.page,'phone-conflict');
  await received(phone.page,'phone-conflict');
  await computer.context.setOffline(false);
  await computer.page.waitForFunction(()=>S.cloud.lastError==='remote-newer');
  assert.ok(await computer.page.evaluate(()=>S.txns.some(t=>t.id==='computer-conflict')));
  assert.equal(await computer.page.evaluate(()=>S.txns.some(t=>t.id==='phone-conflict')),false);
  assert.equal(await computer.page.evaluate(()=>S.cloud.pending),true);
  assert.equal(await computer.page.evaluate(()=>window._cloudT),null,'conflicts block automatic retry');
  // A hidden linked page makes no requests and starts polling on return.
  await phone.page.evaluate(()=>{
    Object.defineProperty(document,'hidden',{value:true,configurable:true});
    document.dispatchEvent(new Event('visibilitychange'));
  });
  const count=()=>requests.filter(r=>r.device==='phone').length;
  const hidden=count();
  await new Promise(r=>setTimeout(r,1000));
  assert.equal(count(),hidden);
  await phone.page.evaluate(()=>{
    delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await phone.page.waitForFunction(()=>!window._cloudOperation&&!!window._cloudT);
  for(let i=0;i<50&&count()===hidden;i++)await new Promise(r=>setTimeout(r,100));
  assert.ok(count()>hidden,'visibility resumes polling');
  // Explicit pause prevents further automatic requests.
  await phone.page.evaluate(()=>cloudResumeSession());
  const reads=requests.filter(r=>r.device==='phone').length;
  await new Promise(r=>setTimeout(r,1200));
  assert.equal(requests.filter(r=>r.device==='phone').length,reads);
  await phone.page.evaluate(()=>cloudResumeSession());
  await phone.page.waitForFunction(()=>cloudReady()&&!window._cloudOperation);
  await phone.page.reload();
  assert.equal(await phone.page.evaluate(()=>cloudReady()),false);
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({phoneToComputer:true,repeatedReceive:true,computerToPhone:true,
    encrypted:true,draftProtected:true,offlineRecovery:true,conflictPreserved:true,pause:true,pageErrors:errors},null,2));
}finally{await browser.close();await new Promise(r=>server.close(r));}
