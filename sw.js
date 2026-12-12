// Myfin offline cache — pure client-side, no server involved.
// Network-first for the app shell (so updates land immediately when online),
// cache fallback when offline. The local spreadsheet library is precached; CDN icon fonts are cache-first.
const CACHE='myfin-v69';
const SHELL=[
  './','./index.html','./cloud-auth.js','./cloud-ui.js','./browser-chrome.js',
  './assets/vendor/xlsx-0.20.3.full.min.js'
];
const ARTWORK=[
  './assets/wallet-icons/mox-card-front.png','./assets/wallet-icons/sim-world.jpg','./assets/wallet-icons/ibkr.jpg',
  './assets/wallet-icons/payme.jpg','./assets/wallet-icons/alipay-hk.jpg','./assets/wallet-icons/alipay.jpg',
  './assets/wallet-icons/wechat.jpg','./assets/wallet-icons/mexc.jpg','./assets/wallet-icons/futu.jpg',
  './assets/wallet-icons/octopus.jpg','./assets/wallet-icons/metamask.jpg','./assets/wallet-icons/app-store.png',
  './assets/wallet-icons/mpfa.svg','./assets/wallet-icons/lisboa.png','./assets/wallet-icons/polymarket.png',
  './assets/wallet-icons/hkd.jpg','./assets/wallet-icons/hsbc-red.png','./assets/wallet-icons/hang-seng-cityu.jpg',
  './assets/wallet-icons/hsbc-logo.svg','./assets/wallet-icons/longbridge.png','./assets/wallet-icons/natural8.jpg',
  './assets/wallet-icons/forthright.jpg','./assets/wallet-icons/jpy.svg','./assets/wallet-icons/cny-card.svg',
  './assets/wallet-icons/coin-jar.svg','./assets/wallet-icons/government.svg','./assets/wallet-icons/poker.svg',
  './assets/wallet-icons/hair.svg','./assets/wallet-icons/project.svg','./assets/wallet-icons/bank-card.svg',
  './assets/wallet-icons/credit-card.svg','./assets/wallet-icons/cash.svg','./assets/wallet-icons/investment.svg',
  './assets/wallet-icons/digital-wallet.svg','./assets/wallet-icons/wallet.svg',
  './assets/holding-icons/google.png','./assets/holding-icons/amazon.png','./assets/holding-icons/nvidia.svg',
  './assets/holding-icons/vanguard.png','./assets/holding-icons/invesco.png','./assets/holding-icons/bitcoin.svg',
  './assets/holding-icons/ethereum.png','./assets/holding-icons/bnb.png',
  './assets/category-icons/food.svg','./assets/category-icons/transport.svg','./assets/category-icons/daily.svg',
  './assets/category-icons/entertainment.svg','./assets/category-icons/travel.svg','./assets/category-icons/health.svg',
  './assets/category-icons/fitness.svg','./assets/category-icons/clothing.svg','./assets/category-icons/housing.svg',
  './assets/category-icons/beauty.svg','./assets/category-icons/education.svg','./assets/category-icons/telecom.svg',
  './assets/category-icons/social.svg','./assets/category-icons/bigitem.svg','./assets/category-icons/shopping.svg',
  './assets/category-icons/gambling.svg','./assets/category-icons/loss.svg','./assets/category-icons/longdebt.svg',
  './assets/category-icons/invest.svg','./assets/category-icons/income.svg','./assets/category-icons/freelance.svg',
  './assets/category-icons/cashback.svg','./assets/category-icons/other_inc.svg','./assets/category-icons/other.svg',
  './assets/pnl-icons/desktop.svg','./assets/pnl-icons/laptop.svg','./assets/pnl-icons/earbuds.svg',
  './assets/pnl-icons/speaker.svg','./assets/pnl-icons/phone.svg','./assets/pnl-icons/jade.svg',
  './assets/pnl-icons/jewelry.svg','./assets/pnl-icons/tools.svg',
];

self.addEventListener('install',event=>{
  event.waitUntil((async()=>{
    const cache=await caches.open(CACHE);
    // Reject installation on a missing core file, keeping the working worker active.
    await cache.addAll(SHELL);
    // A missing icon must not abort the rest of the install.
    await Promise.allSettled(ARTWORK.map(path=>cache.addAll([path])));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    const keys=await caches.keys();
    await Promise.all(keys.filter(k=>k.startsWith('myfin-')&&k!==CACHE).map(k=>caches.delete(k)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return;
  const url=new URL(e.request.url);
  if(url.origin===location.origin){
    // Avoid GitHub Pages/browser HTTP cache serving a stale app shell inside the PWA.
    const appShell=/\/$|\/index\.html$/i.test(url.pathname);
    const req=appShell?new Request(e.request,{cache:'no-store'}):e.request;
    e.respondWith(
      fetch(req).then(r=>{
        if(r&&r.ok){const cp=r.clone();caches.open(CACHE).then(c=>c.put(e.request,cp));}
        return r;
      }).catch(()=>caches.match(e.request,{ignoreSearch:true}).then(m=>m||(appShell?caches.match('./index.html',{ignoreSearch:true}):Response.error())))
    );
  }else if(/cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com|unpkg\.com/.test(url.host)){
    e.respondWith(
      caches.match(e.request).then(m=>m||fetch(e.request).then(r=>{const cp=r.clone();caches.open(CACHE).then(c=>c.put(e.request,cp));return r;}))
    );
  }
});

self.addEventListener('notificationclick',e=>{
  e.notification.close();
  e.waitUntil(clients.matchAll({type:'window',includeUncontrolled:true}).then(list=>{
    for(const c of list){if('focus' in c)return c.focus();}
    if(clients.openWindow)return clients.openWindow('./');
  }));
});
