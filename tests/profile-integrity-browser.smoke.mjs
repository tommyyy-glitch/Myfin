// All data, files and provider responses are local synthetic fixtures.
import assert from 'node:assert/strict';
import {createPreviewServer} from '../scripts/preview-myfin.mjs';
const {chromium}=await import(process.env.MYFIN_PLAYWRIGHT_PATH||'playwright');
const server=createPreviewServer();
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,executablePath:process.env.MYFIN_BROWSER_EXECUTABLE});
try{
  const ctx=await browser.newContext({serviceWorkers:'block',timezoneId:'Asia/Hong_Kong'});
  await ctx.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  const errors=[];
  const open=async()=>{
    const page=await ctx.newPage();
    page.on('pageerror',e=>errors.push(e.message));
    page.on('dialog',d=>d.accept());
    page.setDefaultTimeout(6000);
    await page.goto(origin);await page.waitForFunction(()=>!_refreshing);
    return page;
  };
  const a=await open();
  await a.evaluate(()=>{
    const ids=['default','b'];
    saveProfilesMeta({active:ids[0],list:ids.map(id=>({id,name:id,emoji:'T'}))});
    for(const id of ids){
      const state=createAppState();state.automationPaused=true;
      state.fx={...DEFAULT_FX,updated:Date.now()};
      state.accounts=[{id:'cash',kind:'cash',opening:1000,label:'Cash',cur:'HKD'}];
      state.txns=[{id,date:today(),type:'income',acctId:'cash',cur:'HKD',amount:1,amtHKD:1}];
      localStorage.setItem(profileKey(id),JSON.stringify(state));
    }
    reloadActiveProfile();
  });
  const b=await open();
  const read=page=>page.evaluate(()=>({
    active:activeProfileId(),
    disk:['default','b'].map(id=>JSON.parse(localStorage.getItem(profileKey(id))).txns.map(x=>x.id)),
    backup:buildSafeTransfer().profiles.map(p=>p.data.txns.map(x=>x.id))
  }));
  await b.evaluate(()=>switchProfile('b'));
  await a.evaluate(()=>setPeriod('year'));
  const both=[['default'],['b']];
  assert.deepEqual(await read(a),{active:'default',disk:both,backup:both});
  assert.deepEqual(await read(b),{active:'b',disk:both,backup:both});
  await a.reload();
  await b.evaluate(()=>{S.txns.push({...S.txns[0],id:'new'});saveS();});
  await a.evaluate(()=>togglePrivacy());
  const updated=[['default'],['b','new']];
  assert.deepEqual(await read(a),{active:'b',disk:updated,backup:updated});
  assert.equal(await a.evaluate(()=>window._storageReadOnly),true);
  await a.reload();await b.close();
  assert.deepEqual(await a.evaluate(()=>{
    openTxnModal();S.amtStr='100';S.selAcct='cash';S.curType='expense';
    const key=profileKey(),original=Storage.prototype.setItem;
    const result=()=>[S.txns.length,JSON.parse(localStorage.getItem(key)).txns.length,acctCash('cash'),document.getElementById('m-txn').classList.contains('open')];
    let failed;
    try{
      Storage.prototype.setItem=function(k,v){if(k===key)throw new DOMException('Full','QuotaExceededError');return original.call(this,k,v);};
      saveTxn();failed=result();switchProfile('default');
    }finally{Storage.prototype.setItem=original;}
    const id=activeProfileId();saveTxn();return [failed,id,result()];
  }),[[2,2,1002,true],'b',[3,3,902,false]]);
  assert.deepEqual(await a.evaluate(()=>{
    const item=buildSafeTransfer().profiles[0];
    const plan=planBackupImport({__myfin_transfer:1,profiles:['one','two'].map(id=>({...item,sourceId:id,name:id}))});
    const added=commitBackupImport(plan);
    return added.map(id=>profilesMeta().list.find(p=>p.id===id).sourceId);
  }),['one','two']);
  assert.deepEqual(await a.evaluate(()=>{
    checkpointProfile(profileKey());
    const before=localStorage.getItem('myfin.recovery.v1.'+profileKey());
    S.accounts.push({id:'empty',kind:'cash',opening:0,label:'Empty',cur:'HKD'});
    saveS();deleteAcct('empty');
    return [before===localStorage.getItem('myfin.recovery.v1.'+profileKey()),JSON.parse(localStorage.getItem('myfin.account-recovery.v1.'+profileKey())).profile.accounts.length];
  }),[true,2]);
  assert.deepEqual(await a.evaluate(()=>{
    const row=['2026-04-02','Food','10','expense','','cash','','Tea'];
    const rows=[['Date'],row,row];
    const n=()=>S.txns.filter(t=>t.note==='Tea').length;
    const original=Storage.prototype.setItem;
    try{
      Storage.prototype.setItem=function(){throw new DOMException('Full','QuotaExceededError');};
      processMpRows(rows);
    }finally{Storage.prototype.setItem=original;}
    const failed=n(),message=document.getElementById('mp-status').textContent;
    processMpRows(rows);const imported=n();processMpRows(rows);
    return [failed,message.includes('✅'),imported,n()];
  }),[0,false,2,2]);
  assert.deepEqual(await a.evaluate(async()=>{
    const real=window.FileReader;
    let finish;
    try{
      window.FileReader=class{readAsArrayBuffer(){finish=()=>this.onload({target:{result:new ArrayBuffer(1)}});}};
      importMoneyPlus({files:[{}]});switchProfile('default');finish();
    }finally{window.FileReader=real;}
    return [activeProfileId(),S.txns.map(t=>t.id)];
  }),['default',['default']]);
  assert.deepEqual(await a.evaluate(async()=>{
    openAI();const prompt=document.getElementById('ai-prompt');
    prompt.value='draft';setAiAttachment(new File(['fake'],'test.png',{type:'image/png'}));
    const reader=aiReader;switchProfile('b');openAI();
    const state=[prompt.value,AI_ATTACHMENT,reader.readyState===FileReader.DONE];
    S.ai.key='mock';
    const original=callAI,requests=[];
    try{
      callAI=async(ai,convo,sys,att)=>{requests.push(att?.name||'');return 'ok';};
      setAiAttachment(new File(['only once'],'once.png',{type:'image/png'}));
      await new Promise(done=>aiReader.addEventListener('loadend',done));
      prompt.value='first';await askAI();prompt.value='second';await askAI();
      let send;callAI=()=>new Promise(resolve=>send=resolve);
      prompt.value='delayed';const pending=askAI();switchProfile('default');
      send('[[TXN]]'+JSON.stringify({amount:18,type:'expense',note:'wrong profile'}));await pending;
      tryApplyAiTxn(JSON.stringify({amount:-50,type:'expense'}));
      return [...state,requests,S.txns.map(t=>t.id)];
    }finally{callAI=original;}
  }),['',null,true,['once.png',''],['default']]);
  assert.deepEqual(errors,[]);
  console.log('Profile pinning, stale saves and exports, storage rollback, recovery, transfer, Money+ and AI isolation passed.');
}finally{await browser.close();server.close();}
