const CACHE='h0-offline-v20';
const FILES=['index.html','estw.html','stellwerk.html','fahrplan.html','fahrzeugpark.html','loksteuerung.html','steuerzentrale.html','offline-projects.js','z21-global.js','manifest.webmanifest','sync.html'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('h0-offline-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
 const u=new URL(e.request.url),scope=new URL(self.registration.scope);
 if(e.request.method!=='GET'||u.origin!==scope.origin||!u.pathname.startsWith(scope.pathname))return;
 const path=u.pathname.slice(scope.pathname.length);
 if(path.startsWith('api/')||path==='bridge-config.js'||path==='logout')return;
 const file=path||'index.html';
 if(!FILES.includes(file))return;
 e.respondWith(caches.open(CACHE).then(async c=>{
  const key=new URL(file,scope).href;
  try{const response=await fetch(key,{cache:'no-store'});if(response.ok){await c.put(key,response.clone());return response;}}catch{}
  return await c.match(key)||new Response('Offline-Datei fehlt',{status:503});
 }));
});
