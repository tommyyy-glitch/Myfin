// Synthetic local server and fresh browser profile, no live application or data.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import {createPreviewServer} from '../scripts/preview-myfin.mjs';
const {chromium}=await import(process.env.MYFIN_PLAYWRIGHT_PATH||'playwright');
const sw=fs.readFileSync(new URL('../sw.js',import.meta.url),'utf8');
const cache=/const CACHE='([^']+)'/.exec(sw)[1];
const files=[...sw.matchAll(/'(\.\/[^']*)'/g)].map(m=>m[1]);
const preview=createPreviewServer();
const listen=async server=>{
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  return 'http://127.0.0.1:'+server.address().port+'/';
};
const previewOrigin=await listen(preview);
try{
  assert.ok(files.length>=80);
  for(const file of new Set(files)){
    const r=await fetch(new URL(file,previewOrigin));
    assert.equal(r.status,200,file);
    if(file.endsWith('.js'))assert.match(r.headers.get('Content-Type'),/javascript/);
    await r.arrayBuffer();
  }
  for(const file of ['backups/test.json','README.md','scripts/preview-myfin.mjs','assets/wallet-icons/unknown.png']){
    assert.equal((await fetch(new URL(file,previewOrigin))).status,404);
  }
}finally{preview.close();}

let phase='initial',missing='';
const server=http.createServer((req,res)=>{
  res.setHeader('Cache-Control','no-store');
  if(req.url==='/sw.js'){
    res.setHeader('Content-Type','text/javascript');
    return res.end(sw.replace(cache,'myfin-'+phase));
  }
  if(req.url===missing){res.writeHead(503);return res.end('unavailable');}
  res.setHeader('Content-Type','text/html');
  res.end('<title>'+phase+'</title><link rel="icon" href="data:,">');
});
const origin=await listen(server);
const browser=await chromium.launch({headless:true,executablePath:process.env.MYFIN_BROWSER_EXECUTABLE});
try{
  const context=await browser.newContext();
  const page=await context.newPage();
  page.setDefaultTimeout(8000);
  await page.goto(origin);
  await page.evaluate(async()=>{await navigator.serviceWorker.register('/sw.js');await navigator.serviceWorker.ready;});
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
  for(const [next,file,expected] of [
    ['incomplete','/cloud-ui.js','initial'],
    ['optional','/assets/wallet-icons/sim-world.jpg','optional']
  ]){
    phase=next;missing=file;
    const state=await page.evaluate(async()=>{
      const reg=await navigator.serviceWorker.ready;
      const done=new Promise(resolve=>reg.addEventListener('updatefound',()=>{
        const installing=reg.installing;
        installing.addEventListener('statechange',()=>{
          if(['activated','redundant'].includes(installing.state))resolve(installing.state);
        });
      },{once:true}));
      await reg.update();
      return done;
    });
    assert.equal(state,next==='incomplete'?'redundant':'activated');
    await context.setOffline(true);
    const title=await page.evaluate(async()=>await (await fetch('/index.html')).text());
    assert.ok(title.includes('<title>'+expected+'</title>'),title);
    await context.setOffline(false);
  }
  console.log('Public preview allow-list, failed core update, independent artwork and offline fallback passed.');
}finally{await browser.close();server.close();}
