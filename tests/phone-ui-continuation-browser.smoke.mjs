// Isolated comparison only. Optional MYFIN_BACKUP_PATH stays local; all external traffic is blocked.
import {fileURLToPath} from 'node:url';import fs from 'node:fs';import {createPreviewServer} from '../scripts/preview-myfin.mjs';import assert from 'node:assert/strict';
const {chromium}=await import(process.env.MYFIN_PLAYWRIGHT_PATH||'playwright');
const out=new URL('../reports/phone-ui-continuation/',import.meta.url);fs.mkdirSync(out,{recursive:true});
function equalData(a,b,label='Data mismatch'){if(JSON.stringify(a)===JSON.stringify(b))return;const paths=[];function walk(x,y,path){if(JSON.stringify(x)===JSON.stringify(y)||paths.length>=12)return;if(x&&y&&typeof x==='object'&&typeof y==='object'){for(const k of new Set([...Object.keys(x),...Object.keys(y)]))walk(x[k],y[k],path+'.'+k);}else paths.push(path);}walk(a,b,'root');throw new Error(label+'; differing paths only: '+paths.join(', '));}
const input=process.env.MYFIN_BACKUP_PATH?JSON.parse(fs.readFileSync(process.env.MYFIN_BACKUP_PATH,'utf8')).profiles[0].data:null;
const server=createPreviewServer();
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,executablePath:process.env.MYFIN_BROWSER_EXECUTABLE});const results=[],errors=[];
async function snapshot(page){return page.evaluate(()=>JSON.stringify(profileSnapshot()));}
try{
for(const width of [360,393,852,1280])for(const theme of ['light','dark']){
 const context=await browser.newContext({viewport:{width,height:width===852?393:852},serviceWorkers:'block',timezoneId:'Asia/Hong_Kong'});
 await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
 // A pre-inbox ledger should keep its records and acquire the four safe defaults.
 if(!input)await context.addInitScript(()=>localStorage.setItem('fos8',JSON.stringify({
   automationPaused:true,txns:[{id:'synthetic',date:'2026-09-26',type:'expense',amount:123.45,amtHKD:123.45,cur:'HKD',catId:'food',acctId:'cash',note:'示範生活開支'}]
 })));
 const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
 await page.clock.install({time:new Date('2026-09-27T14:30:00Z')});await page.clock.setFixedTime(new Date('2026-09-27T14:30:00Z'));await page.goto(origin);
 await page.waitForFunction(()=>typeof _refreshing!=='undefined'&&!_refreshing);
 await page.evaluate(({input,theme})=>{if(input)S=Object.assign(createAppState(),input);S.theme=theme;S.motionMode='quiet';S.automationPaused=true;S.cloud={};S.notify=notifyDefaults();S.ai={};S.fx={...DEFAULT_FX,...S.fx,updated:Date.parse('2026-09-27T14:30:00Z')};FX=S.fx;S.setCollapsed={};applyTheme();applyI18n();goTabIndex(0);renderHome();saveS({skipCloud:true});},{input,theme});
 const baseline=JSON.parse(await snapshot(page));
 if(!input){
   assert.equal(baseline.bankCaptureEnabled,false);
   for(const k of ['bankInbox','bankMerchantRules','bankCardLinks'])assert.deepEqual(baseline[k],[]);
   assert.deepEqual(baseline.txns.map(x=>[x.id,x.amtHKD]),[['synthetic',123.45]]);
 }
 const expected=await page.evaluate(()=>buildSafeTransfer());
 const money=()=>page.locator('#h-nw,#h-asset,#h-debt,#p-spend,#p-income,#home-quick-value,#home-rp-value').allTextContents();
 const balances=await money();
 for(const tab of [0,1,2,3]){
  await page.locator('.bottom-nav .tab-btn').nth(tab).click();
  equalData(JSON.parse(await snapshot(page)),baseline,'Persisted snapshot must match baseline after navigation');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.equal(await page.locator('.screen.active').getAttribute('id'),['s-home','s-wallet','s-gamble','s-settings'][tab]);
  if(tab===1){for(const pane of ['acct','ar','txn']){await page.locator('#wsub-'+pane).click();equalData(JSON.parse(await snapshot(page)),baseline);}}
  if(tab===3){
   const heading=page.locator('[data-i="databackup"]');await heading.click();const key=await heading.getAttribute('data-colkey');
   baseline.setCollapsed[key]=false;
   expected.profiles[0].data.setCollapsed[key]=false;
   assert.ok(await page.locator('button[onclick="exportBackup()"]').isVisible());
   assert.ok((await heading.boundingBox()).height>=44);
   assert.ok((await heading.boundingBox()).width>Math.min(width,720)*.7,'settings heading spans one readable row');
   const dl=page.waitForEvent('download');await page.locator('button[onclick="exportBackup()"]').click();const file=await dl;
   const exported=JSON.parse(fs.readFileSync(await file.path(),'utf8'));
   delete exported.createdAt;delete expected.createdAt;
   equalData(exported,expected,'Export must match baseline for every included field');
   if(!input&&width===393)await page.screenshot({path:fileURLToPath(new URL(theme+'-settings.png',out))});
  }
 }
 await page.locator('.bottom-nav .tab-btn').nth(0).click();
 assert.deepEqual(await money(),balances);
 await page.locator('#home-add-record').click();await page.locator('#m-txn.open').waitFor();
 const close=page.locator('#m-txn .mclose');assert.ok((await close.boundingBox()).height>=44);
 if(!input&&width===393)await page.screenshot({path:fileURLToPath(new URL(theme+'-entry.png',out))});
 await close.click();equalData(JSON.parse(await snapshot(page)),baseline,'Cancelling must preserve ledger');
 results.push({width,theme,allTabs:true,exportMatchesBaseline:true,moneyAndSnapshotMatch:true});await context.close();
}
assert.deepEqual(errors,[]);console.log(JSON.stringify({privateFixture:!!input,scenarios:results.length,passed:true,errors},null,2));fs.writeFileSync(new URL(input?'private-comparison-summary.json':'browser-results.json',out),JSON.stringify({privateFixture:!!input,results,errors},null,2));
}finally{await browser.close();await new Promise(r=>server.close(r));}
