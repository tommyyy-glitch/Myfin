import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';
const source=fs.readFileSync(new URL('../sw.js',import.meta.url),'utf8');
const current=/const CACHE='([^']+)'/.exec(source)[1],handlers={},deleted=[];
vm.runInNewContext(source,{self:{addEventListener:(k,v)=>handlers[k]=v,clients:{claim(){}}},caches:{keys:async()=>['another-app-cache','myfin-v16',current],delete:async k=>{deleted.push(k);}}});
let pending;handlers.activate({waitUntil(p){pending=p;}});await pending;
assert.deepEqual(deleted,['myfin-v16']);console.log('Service worker preserves unrelated app caches.');
const fetchHandlers={},cached=[];let fallback=null;
vm.runInNewContext(source,{URL,Request,Response,location:{origin:'https://myfin.test'},self:{addEventListener:(k,v)=>fetchHandlers[k]=v,skipWaiting(){}},fetch:async()=>{throw Error('offline');},caches:{open:async()=>({addAll:async files=>cached.push(...files)}),match:async key=>key==='./index.html'?new Response('<html>app</html>'):null}});
fetchHandlers.install({waitUntil(p){fallback=p;}});await fallback;assert.ok(cached.includes('./cloud-auth.js')&&cached.includes('./cloud-ui.js')&&cached.includes('./browser-chrome.js'));
fetchHandlers.fetch({request:new Request('https://myfin.test/cloud-auth.js?v=1'),respondWith(p){fallback=p;}});assert.equal((await fallback).type,'error','missing script must not receive HTML fallback');
let intercepted=false;fetchHandlers.fetch({request:new Request('https://one.supabase.co/rest/v1/myfin_sync_v2'),respondWith(){intercepted=true;}});assert.equal(intercepted,false,'authenticated cloud responses never enter app cache');
console.log('Offline login assets cached; cloud data is not cached; missing JS fails closed.');

for(const missing of ['./index.html','./assets/wallet-icons/sim-world.jpg']){
  const events={},writes=[];let ready=false,promise;
  vm.runInNewContext(source,{
    self:{addEventListener:(name,fn)=>events[name]=fn,skipWaiting(){ready=true;}},
    caches:{open:async()=>({addAll:async files=>{
      if(files.includes(missing))throw Error('simulated 503');
      writes.push(...files);
    }})}
  });
  events.install({waitUntil(p){promise=p;}});
  if(missing==='./index.html'){
    await assert.rejects(promise,/503/);
    assert.equal(ready,false,'missing shell must leave the old worker active');
  }else{
    await promise;
    assert.equal(ready,true);
    assert.ok(writes.includes('./index.html')&&writes.includes('./assets/wallet-icons/mox-card-front.png'));
    assert.equal(writes.includes(missing),false);
  }
}
console.log('Incomplete updates are rejected; a missing icon leaves the shell and other artwork available.');
