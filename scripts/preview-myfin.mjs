// Only public application files can be served. No filesystem-wide static mounts.
import http from 'node:http';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
const root=new URL('../',import.meta.url);
const worker=fs.readFileSync(new URL('sw.js',root),'utf8');
// Read the exact icon and spreadsheet names listed for offline use, restricted
// to these folders and file types even if the worker acquires other URLs.
const assets=[...worker.matchAll(/['"]\.\/(assets\/(?:(?:wallet|holding|category|pnl)-icons\/[\w-]+\.(?:png|jpg|svg)|vendor\/xlsx-[\d.]+\.full\.min\.js))['"]/g)].map(m=>m[1]);
const allowed=new Set([...assets,'index.html','cloud-auth.js','cloud-ui.js','browser-chrome.js','sw.js','manifest.webmanifest','icon-180.png','icon-512.png']);
const mime={js:'text/javascript',webmanifest:'application/manifest+json',jpg:'image/jpeg',svg:'image/svg+xml',png:'image/png',html:'text/html; charset=utf-8'};

export function createPreviewServer(){
  return http.createServer((req,res)=>{
    const name=new URL(req.url,'http://127.0.0.1').pathname.slice(1)||'index.html';
    if(name==='favicon.ico'){res.writeHead(204);return res.end();}
    if(!['GET','HEAD'].includes(req.method)||!allowed.has(name)){res.writeHead(404);return res.end();}
    try{
      const data=fs.readFileSync(new URL(name,root));
      res.setHeader('Cache-Control','no-store');
      res.setHeader('Content-Type',mime[name.split('.').pop()]);
      res.end(req.method==='HEAD'?undefined:data);
    }catch(_){res.writeHead(404);res.end();}
  });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  createPreviewServer().listen(8768,'127.0.0.1',()=>console.log('Myfin local login: http://127.0.0.1:8768/?cloud=login'));
}
