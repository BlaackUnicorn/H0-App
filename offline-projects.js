/* Offline project storage; optional one-way upload to explicitly paired HTTPS LAN PC.
   No project information is sent to GitHub. */
(()=>{
 if(window.H0_LOCAL_SERVER===true||location.hostname==="127.0.0.1"||location.hostname==="localhost")return;
 const original=window.fetch.bind(window);
 const root=new URL('.',document.baseURI);
 const database=new Promise((resolve,reject)=>{
  const request=indexedDB.open('h0-offline-projects',1);
  request.onupgradeneeded=()=>request.result.createObjectStore('documents',{keyPath:'key'});
  request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
 });
 const reply=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
 const id=()=>crypto.randomUUID();
 async function documentRequest(key,method,payload){
  const db=await database;
  return new Promise((resolve,reject)=>{
   const tx=db.transaction('documents',method==='GET'?'readonly':'readwrite'),store=tx.objectStore('documents');
   let result;
   tx.oncomplete=()=>resolve(result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
   const get=store.get(key);
   get.onsuccess=()=>{
    const old=get.result;
    if(method==='GET'){result=reply({ok:true,exists:!!old,revision:old?.revision??null,data:old?.data??null});return;}
    if((old?.revision??null)!==payload.baseRevision){result=reply({ok:false,error:'Versionskonflikt',revision:old?.revision??null},409);return;}
    if(!payload.data||typeof payload.data!=='object'){result=reply({ok:false,error:'Ungültige Daten'},400);return;}
    const revision=id();
    store.put({key,data:payload.data,revision,serverRevision:old?.serverRevision??null,dirty:true});
    result=reply({ok:true,revision});
   };
  });
 }
 window.fetch=async(input,opts={})=>{
  const u=new URL(typeof input==='string'?input:input.url||String(input),location.href);
  if(u.origin!==location.origin)return original(input,opts);
  const p=u.pathname.startsWith(root.pathname)?'/'+u.pathname.slice(root.pathname.length):u.pathname,method=(opts.method||input?.method||'GET').toUpperCase();
  if(p==='/api/cloud/data'){
   const kind=u.searchParams.get('kind'),ident=(u.searchParams.get('id')||'').trim().toLowerCase();
   const key=kind==='station'&&ident?'station:'+ident:['directory','fleet','freight'].includes(kind)?kind+':main':null;
   if(!key)return reply({ok:false,error:'Unbekannter Dokumenttyp'},400);
   if(!['GET','PUT'].includes(method))return reply({ok:false},405);
   try{return await documentRequest(key,method,method==='PUT'?JSON.parse(opts.body):null)}catch(e){return reply({ok:false,error:String(e)},500)}
  }
  if(p.startsWith('/api/')||p==='/bridge-config.js')return reply({ok:false,error:'Hardware und Server offline'},503);
  return original(input,opts);
 };
 window.H0_OFFLINE_APP=true;
 window.WebSocket=class {constructor(){throw new Error('Hardware in Offline-App gesperrt');}};
 window.H0Offline={database};
 const pairKey='h0.tablet-sync.pair.v1',metaKey='h0.tablet-sync.meta.v1',prefix='h0.betriebsfeld.wssb.station.';
 let syncBusy=false,lastCheck=0;
 function config(raw){const c=typeof raw==='string'?JSON.parse(raw):raw;if(!c||typeof c.url!=='string'||typeof c.token!=='string'||!/^[-_A-Za-z0-9]{43}$/.test(c.token))throw Error('Kopplungsschlüssel ungültig');const u=new URL(c.url),parts=u.hostname.split('.').map(Number);if(u.protocol!=='https:'||u.username||u.password||u.pathname!=='/'||u.search||u.hash||parts.length!==4||!parts.every(n=>Number.isInteger(n)&&n>=0&&n<=255)||!(parts[0]===10||parts[0]===172&&parts[1]>=16&&parts[1]<=31||parts[0]===192&&parts[1]===168))throw Error('Nur private HTTPS-WLAN-Adresse erlaubt');return {url:u.origin,token:c.token}}
 function readJSON(k,defaultValue){try{return JSON.parse(localStorage.getItem(k))??defaultValue}catch{return defaultValue}}
 function publish(state){localStorage.setItem(metaKey,JSON.stringify(state));window.dispatchEvent(new Event('h0-tablet-sync'))}
 function browserKey(k){return k==='directory:main'?'h0.fahrplan.v1':k==='fleet:main'?'h0.fahrzeugpark.v1':k==='freight:main'?'h0.frachtbriefe.v1':k.startsWith('station:')?prefix+k.slice(8):null}
 const allowed=k=>['h0.fahrplan.v1','h0.fahrzeugpark.v1','h0.frachtbriefe.v1','h0.estw.prototype.v1'].includes(k)||k.startsWith(prefix);
 async function snapshot(){
  const entries={},db=await database;
  const docs=await new Promise((resolve,reject)=>{const r=db.transaction('documents').objectStore('documents').getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
  for(const d of docs){const k=browserKey(d.key);if(k&&d.data&&typeof d.data==='object')entries[k]=d.data}
  for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(k&&allowed(k)&&k!=='h0.frachtbriefe.v1'){const v=readJSON(k,null);if(v&&typeof v==='object')entries[k]=v}}
  return entries
 }
 function canonical(v){return v&&typeof v==='object'?Array.isArray(v)?'['+v.map(canonical).join(',')+']':'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}':JSON.stringify(v)}
 async function hash(v){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical(v)))),b=>b.toString(16).padStart(2,'0')).join('')}
 async function doSync(force){
  if(syncBusy)return;const raw=localStorage.getItem(pairKey);if(!raw)return;
  syncBusy=true;let state=readJSON(metaKey,{});
  try{
   const c=config(raw),all=await snapshot(),entries={},hashes={},oldHashes=state.hashes||{};
   for(const [k,v] of Object.entries(all)){hashes[k]=await hash(v);if(force||oldHashes[k]!==hashes[k])entries[k]=v}
   if(!force&&!Object.keys(entries).length&&Date.now()-Number(state.checked||0)<60000)return;
   const body=JSON.stringify({entries});
   if(new TextEncoder().encode(body).length>30000000)throw Error('Sicherung zu groß; einzelne Projekte prüfen');
   const res=await original(c.url+'/api/tablet-sync',{method:'POST',credentials:'omit',redirect:'error',cache:'no-store',headers:{'Authorization':'Bearer '+c.token,'Content-Type':'application/json'},body,signal:AbortSignal.timeout(25000)});
   const d=await res.json();if(!res.ok||!d.ok)throw Error(d.error||'PC nicht erreichbar');
   if(localStorage.getItem(pairKey)!==raw)return;
   state={hashes:{...oldHashes,...Object.fromEntries(Object.keys(entries).map(k=>[k,hashes[k]]))},results:{...state.results,...d.results},checked:Date.now(),message:'PC erreicht · '+new Date().toLocaleTimeString('de-DE')};publish(state)
  }catch(e){if(localStorage.getItem(pairKey)===raw)publish({...state,message:'Nicht abgeglichen – Daten bleiben auf dem Tablet. '+e.message})}
  finally{syncBusy=false}
 }
 async function sync(force=false){if(!localStorage.getItem(pairKey))return;if(navigator.locks){return navigator.locks.request('h0-tablet-sync',{ifAvailable:true},async lock=>{if(lock)await doSync(force)})}if(location.pathname.endsWith('/sync.html'))return doSync(force)}
 window.H0TabletSync={pair(raw){const c=config(raw);localStorage.setItem(pairKey,JSON.stringify(c));localStorage.removeItem(metaKey);return sync(true)},unpair(){localStorage.removeItem(pairKey);localStorage.removeItem(metaKey);window.dispatchEvent(new Event('h0-tablet-sync'))},state(){return {paired:!!localStorage.getItem(pairKey),...readJSON(metaKey,{})}},sync,snapshot};
 setInterval(()=>{if(document.visibilityState==='visible')sync().catch(()=>{})},10000);
 window.addEventListener('focus',()=>sync().catch(()=>{}));window.addEventListener('online',()=>sync().catch(()=>{}));
 window.addEventListener('storage',e=>{if(e.key===pairKey||e.key===metaKey)window.dispatchEvent(new Event('h0-tablet-sync'))});
 window.addEventListener('DOMContentLoaded',()=>{if(localStorage.getItem(pairKey))sync().catch(()=>{})});

 if(navigator.storage?.persist)navigator.storage.persist().catch(()=>{});
 if('serviceWorker' in navigator)navigator.serviceWorker.register(new URL('sw.js',root)).catch(console.warn);
})();
