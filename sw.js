// Decrypts the site in the browser and keeps the encrypted files for offline use.
const CACHE='trip-v1',BASE=new URL('./',self.location).href,PUBLIC=/^(sw\.js|manifest\.webmanifest|icon-\d+\.png|404\.html|robots\.txt|m\.bin|d\/.*)$/;
let key,site,running;
const idb=(mode,fn)=>new Promise((ok,no)=>{const o=indexedDB.open('trip',1);o.onupgradeneeded=()=>o.result.createObjectStore('k');o.onerror=()=>no(o.error);o.onsuccess=()=>{const d=o.result,r=fn(d.transaction('k',mode).objectStore('k'));r.onsuccess=()=>{ok(r.result);d.close()};r.onerror=()=>{no(r.error);d.close()}}});
const same=(a,b)=>a.length===b.length&&a.every((x,i)=>x===b[i]);
const head=u=>new TextDecoder().decode(u.slice(0,4))==='TRP1';
const open_=(u,aad)=>crypto.subtle.decrypt({name:'AES-GCM',iv:u.slice(0,12),additionalData:new TextEncoder().encode(aad)},key.k,u.slice(12));
const unzip=b=>new Uint8Array(b)[0]===0x1f?new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).text():new TextDecoder().decode(b);
const parse=async u=>JSON.parse(await unzip(await open_(u.slice(20),'site')));
const tell=async m=>(await clients.matchAll({includeUncontrolled:true})).forEach(c=>c.postMessage(m));
async function load(){
 if(!key)key=await idb('readonly',s=>s.get('key'));
 if(key&&!site){const r=await(await caches.open(CACHE)).match(BASE+'m.bin');if(r)try{site=await parse(new Uint8Array(await r.arrayBuffer()))}catch{}}
 return key&&site;
}
async function lock(){key=site=null;await idb('readwrite',s=>s.delete('key'));await caches.delete(CACHE);await tell({t:'locked'})}
const blobs=()=>Object.values(site.files).filter(f=>f.b);
async function sync(){
 await load();if(!key)return;
 const c=await caches.open(CACHE);let ok=false;
 try{
  const r=await fetch(BASE+'m.bin',{cache:'no-cache'});
  if(r.ok){const u=new Uint8Array(await r.clone().arrayBuffer());
   if(head(u)){
    if(!same(u.slice(4,20),key.salt))return lock();
    let next;try{next=await parse(u)}catch{}
    if(next&&next.v!==site?.v){await c.put(BASE+'m.bin',r);site=next}
    ok=!!next;
   }}
  const s=await fetch(BASE+'index.html?shell',{cache:'no-cache'});if(s.ok&&(await s.clone().text()).includes('trip-shell'))await c.put(BASE+'shell',s);
  for(const f of ['manifest.webmanifest','icon-180.png','icon-192.png'])if(!await c.match(BASE+f)){const r=await fetch(BASE+f);if(r.ok)await c.put(BASE+f,r)}
 }catch{}
 if(!site)return;
 await tell({t:'checked',ok,built:site.built});
 const all=blobs(),want=new Set(all.map(f=>BASE+'d/'+f.b)),have=new Set((await c.keys()).map(r=>r.url));
 for(const u of have)if(u.startsWith(BASE+'d/')&&!want.has(u))await c.delete(u);
 const todo=[...want].filter(u=>!have.has(u));let done=want.size-todo.length;await tell({t:'progress',done,total:want.size});
 await Promise.all([0,1,2,3].map(async()=>{for(let u;u=todo.shift();){try{const r=await fetch(u);if(r.ok){await c.put(u,r);done++;if(done%4===0||done===want.size)await tell({t:'progress',done,total:want.size})}}catch{return}}}));
}
const syncOnce=()=>running||=sync().finally(()=>running=null);
async function serve(req,path){
 const c=await caches.open(CACHE);
 if(!await load()){
  if(req.mode!=='navigate')return fetch(req);
  try{return await fetch(req)}catch{return(await c.match(BASE+'shell'))||Response.error()}
 }
 let p=path||'index.html',f=site.files[p];
 if(!f&&req.mode==='navigate')f=site.files[p='index.html'];
 if(!f)return fetch(req);
 const headers={'content-type':f.t,'cache-control':'no-store'};
 if(f.b===undefined)return new Response(f.s,{headers});
 const u=BASE+'d/'+f.b;let r=await c.match(u);
 if(!r){r=await fetch(u);if(!r.ok)return r;await c.put(u,r.clone())}
 return new Response(await open_(new Uint8Array(await r.arrayBuffer()),p),{headers});
}
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(clients.claim()));
self.addEventListener('fetch',e=>{
 const u=new URL(e.request.url);if(e.request.method!=='GET'||!(u.origin+u.pathname).startsWith(BASE))return;
 const p=(u.origin+u.pathname).slice(BASE.length);
 if(u.search==='?shell')return;
 if(PUBLIC.test(p)){if(/^(manifest|icon)/.test(p))e.respondWith(fetch(e.request).catch(async()=>(await(await caches.open(CACHE)).match(BASE+p))||Response.error()));return}
 e.respondWith(serve(e.request,p));
});
self.addEventListener('message',e=>{
 const m=e.data||{};
 if(m.t==='sync')e.waitUntil(syncOnce());
 if(m.t==='lock')e.waitUntil(lock());
 if(m.t==='unlock')e.waitUntil((async()=>{key=site=null;await load();const c=await caches.open(CACHE);await c.put(BASE+'m.bin',new Response(m.data));const ok=!!await load();e.ports[0].postMessage(ok);if(ok)await syncOnce()})());
});
