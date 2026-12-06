/* Offline project storage. All project API calls stay on this device.
   No project information is sent to the static hosting provider. */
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
 if(navigator.storage?.persist)navigator.storage.persist().catch(()=>{});
 if('serviceWorker' in navigator)navigator.serviceWorker.register(new URL('sw.js',root)).catch(console.warn);
})();
