// Synchronizacja między urządzeniami. Wszystko jest szyfrowane tutaj, a klucz (kod połączenia) nigdy nie trafia na serwer.
import {raw,swap,tidy,photo,putPhoto,emit,newId} from './store.js';
const E=new TextEncoder(),D=new TextDecoder(),hex=u=>[...u].map(x=>x.toString(16).padStart(2,'0')).join('');
const b64=u=>{let s='';for(let i=0;i<u.length;i+=32768)s+=String.fromCharCode(...u.subarray(i,i+32768));return btoa(s)},un=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));

// ---- Stan synchronizacji w osobnej bazie: cfg, b/<id> (ostatnio uzgodniona wersja wpisu), x/<id> (świadomie usunięte)
let con=null;
const open=()=>con??=new Promise((ok,no)=>{const r=indexedDB.open('apteczka-sync',1);r.onupgradeneeded=()=>r.result.createObjectStore('kv');r.onsuccess=()=>{const d=r.result;d.onclose=()=>{con=null};d.onversionchange=()=>{d.close();con=null};ok(d)};r.onerror=()=>no(r.error)}).catch(e=>{con=null;throw e});
const kv=async(mode,f)=>{for(let n=0;;n++)try{const d=await open();return await new Promise((ok,no)=>{const t=d.transaction('kv',mode),q=f(t.objectStore('kv'));t.oncomplete=()=>ok(q?.result);t.onerror=t.onabort=()=>no(t.error||new DOMException('Przerwano','AbortError'))})}catch(e){if(n>=3||e?.name==='QuotaExceededError')throw e;con=null;await new Promise(r=>setTimeout(r,150*(n+1)))}};
const get=k=>kv('readonly',s=>s.get(k)),put=a=>kv('readwrite',s=>{for(const[k,v]of a)v===null?s.delete(k):s.put(v,k)});
const tree=async()=>{const r={b:new Map(),x:new Set()},d=await open();await new Promise((ok,no)=>{const t=d.transaction('kv'),q=t.objectStore('kv').openCursor();q.onsuccess=()=>{const c=q.result;if(!c)return;const k=String(c.key);if(k.startsWith('b/'))r.b.set(k.slice(2),c.value);else if(k.startsWith('x/'))r.x.add(k.slice(2));c.continue()};t.oncomplete=ok;t.onerror=t.onabort=()=>no(t.error)});return r};

// ---- Kod połączenia: 128 losowych bitów i suma kontrolna, zapisane 28 znakami bez mylących liter
const AB='0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const sum=async s=>{const h=new Uint8Array(await crypto.subtle.digest('SHA-256',E.encode('apteczka '+s)));return AB[h[0]&31]+AB[h[1]&31]};
async function newCode(){let n=0n;for(const x of crypto.getRandomValues(new Uint8Array(16)))n=n<<8n|BigInt(x);let s='';for(let i=0;i<26;i++){s=AB[Number(n&31n)]+s;n>>=5n}return s+await sum(s)}
export const show=c=>c.match(/.{4}/g).join('-');
export async function readCode(t){const s=String(t).toUpperCase().replace(/^\s*APTECZKA:/,'').replace(/[\s-]/g,'').replace(/O/g,'0').replace(/[IL]/g,'1');return/^[0-9A-HJKMNP-TV-Z]{28}$/.test(s)&&await sum(s.slice(0,26))===s.slice(26)?s:''}
let kc=null;
async function keys(code){if(kc?.code===code)return kc;
  let n=0n;for(const c of code.slice(0,26))n=n<<5n|BigInt(AB.indexOf(c));const u=new Uint8Array(16);for(let i=15;i>=0;i--){u[i]=Number(n&255n);n>>=8n}
  const k=await crypto.subtle.importKey('raw',u,'HKDF',false,['deriveBits','deriveKey']),h=i=>({name:'HKDF',hash:'SHA-256',salt:E.encode('domowa-apteczka/v1'),info:E.encode(i)});
  const bits=async i=>new Uint8Array(await crypto.subtle.deriveBits(h(i),k,256));
  return kc={code,room:hex(await bits('skrytka')),auth:b64(await bits('dostep')).replace(/\+/g,'-').replace(/\//g,'_').replace(/=/g,''),key:await crypto.subtle.deriveKey(h('szyfr'),k,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])}}
// Każdy zapis ma własny losowy początek i jest związany ze swoim identyfikatorem, więc serwer nie podmieni jednego wpisu drugim
const seal=async(K,id,u)=>{const iv=crypto.getRandomValues(new Uint8Array(12)),c=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:E.encode(id)},K.key,u)),r=new Uint8Array(12+c.length);r.set(iv);r.set(c,12);return r};
const unseal=async(K,id,u)=>new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:u.subarray(0,12),additionalData:E.encode(id)},K.key,u.subarray(12)));
const pack=(K,id,m)=>{let s=JSON.stringify(m);s=s.padEnd(Math.ceil(E.encode(s).length/512)*512-(E.encode(s).length-s.length));return seal(K,'wpis/'+id,E.encode(s)).then(b64)}; // wyrównana długość nie zdradza rozmiaru wpisu

async function call(K,path,o={}){
  let r;try{r=await fetch('sync/'+K.room+path,{...o,cache:'no-store',credentials:'omit',headers:{'x-apteczka':'1',authorization:'Bearer '+K.auth,...(o.body?{'content-type':'application/octet-stream'}:{})},signal:AbortSignal.timeout(40000)})}catch{throw{t:'Brak połączenia. Zmiany wyślą się później.',net:1}}
  if(r.ok||o.soft?.includes(r.status))return r;
  if(r.status===410)throw{gone:1,t:'Tej skrytki już nie ma na serwerze.'};
  if(r.status===507)throw{t:'Skrytka jest pełna. Usuń część wpisów lub zdjęć.'};
  throw{t:r.status===503?'Serwer nie przyjmuje teraz nowych skrytek. Spróbuj jutro.':'Serwer nie odpowiedział poprawnie. Spróbuję później. [kod: '+r.status+']'};
}

// ---- Łączenie zmian
const canon=m=>m?JSON.stringify(Object.keys(m).sort().map(k=>[k,m[k]])):'';
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export function merge(base,mine,their){
  const B=base||{},late=String(mine.updated||'')>String(their.updated||''),r={};
  for(const k of new Set([...Object.keys(their),...Object.keys(mine)])){const a=mine[k],b=their[k],o=B[k];
    if(eq(a,b)||eq(b,o))r[k]=a;else if(eq(a,o))r[k]=b;
    else if(k==='qty'&&[a,b,o].every(x=>typeof x==='number'))r[k]=Math.max(0,Math.round((b+a-o)*100)/100); // dawki odjęte na obu telefonach
    else r[k]=late?a:b}
  return r;
}
let busy=()=>false,note=()=>{},timer=0,running=null,again=false;const miss=new Set();
export const state={on:false,at:0,msg:'',bad:false,work:false};
const tell=o=>{Object.assign(state,o);note(state)};

async function round(cfg,K){
  // 1. Pobierz nowsze wersje
  const got=new Map();let od=cfg.since;
  for(let more=true;more;){const j=await(await call(K,'?od='+od)).json();if(!Array.isArray(j.items)||!Number.isInteger(j.rev))throw{t:'Serwer odpowiedział niezrozumiale.'};
    for(const[id,rev,d]of j.items){if(!/^[A-Za-z0-9_-]{8,64}$/.test(id))continue;let m=null,del=false;try{const o=JSON.parse(D.decode(await unseal(K,'wpis/'+id,un(d))));del=o?.del===1;m=del?null:tidy(o)}catch{}got.set(id,{r:rev,m,bad:!m&&!del})}
    more=!!j.more&&j.rev>od;od=j.rev}
  // Najpierw wpisy, potem znaczniki usunięcia: znacznik powstaje przed usunięciem, więc brak wpisu bez znacznika to na pewno awaria
  let loc=new Map(await raw()),{b,x}=await tree(),late=false,moved=false;
  for(const[id,n]of got){
    const old=b.get(id),cur=loc.get(id),mine=cur&&tidy(cur),was=old?.m;let to=mine;
    if(n.bad){await put([['b/'+id,{r:n.r,m:null}]]);continue}
    if(!n.m){if(mine&&was&&canon(mine)===canon(was))to=null}
    else if(!mine){if(!(x.has(id)&&was&&canon(was)===canon(n.m)))to=n.m}
    else to=merge(was,mine,n.m);
    if(canon(to)!==canon(mine)){if(!await swap(id,cur,to)){late=true;continue}moved=true}
    await put([['b/'+id,{r:n.r,m:n.m}],...(to&&!mine?[['x/'+id,null]]:[])]);
  }
  if(late)return true; // ktoś właśnie zmienił wpis na tym urządzeniu: powtórz od tego samego miejsca
  if(od!==cfg.since){cfg.since=od;await save(cfg)}
  if(moved)await emit();
  // 2. Zdjęcia, zanim pójdą wpisy, które na nie wskazują
  loc=new Map(await raw());({b,x}=await tree());let full='';
  const want=new Set([...loc.values()].map(m=>m.photo).filter(Boolean)),up=new Set(cfg.up);let news=false;
  for(const id of want){const p=await photo(id);
    if(p&&!up.has(id)&&!full){const r=await call(K,'/zdjecie/'+id,{method:'PUT',body:await seal(K,'zdjecie/'+id,new Uint8Array(p)),soft:[413,507]});if(r.ok){up.add(id);cfg.up=[...up];await save(cfg)}else if(r.status===507)full='Wpisy są zsynchronizowane, ale na zdjęcia brakuje miejsca.'}
    else if(!p&&!miss.has(id)){const r=await call(K,'/zdjecie/'+id,{soft:[404]});if(!r.ok){miss.add(id);continue}
      try{const u=await unseal(K,'zdjecie/'+id,new Uint8Array(await r.arrayBuffer()));if(u[0]!==0xff||u[1]!==0xd8)throw 0;await putPhoto(id,u);up.add(id);cfg.up=[...up];await save(cfg);news=true}catch(e){if(e?.name==='QuotaExceededError')throw{t:'Na tym urządzeniu brakuje miejsca na zdjęcia.'};miss.add(id)}}}
  if(news)await emit();
  // 3. Wyślij własne zmiany
  const out=[];
  for(const[id,m]of loc){const t=tidy(m);if(canon(t)!==canon(b.get(id)?.m))out.push([id,b.get(id)?.r||0,t])}
  for(const id of x)if(!loc.has(id)&&b.get(id)?.m)out.push([id,b.get(id).r,null]);
  const clear=[...x].filter(id=>!loc.has(id)&&!b.get(id)?.m).map(id=>['x/'+id,null]);if(clear.length)await put(clear);
  let stale=false;
  // Wpis zniknął bez usuwania w aplikacji (np. uszkodzona pamięć): przywróć go z ostatniej uzgodnionej wersji
  let back=false;for(const[id,o]of b)if(o.m&&!loc.has(id)&&!x.has(id)&&await swap(id,undefined,o.m))back=true;if(back)await emit();
  for(let i=0;i<out.length;){const part=[];let n=0;for(;i<out.length&&part.length<100;i++){const[id,r,m]=out[i],d=await pack(K,id,m||{del:1});if(part.length&&n+d.length>1e6)break;n+=d.length;part.push([id,r,d,m])}
    const j=await(await call(K,'',{method:'POST',body:E.encode(JSON.stringify({items:part.map(p=>p.slice(0,3))}))})).json(),ok=new Map(j.ok);
    await put(part.filter(p=>ok.has(p[0])).flatMap(p=>[['b/'+p[0],{r:ok.get(p[0]),m:p[3]}],...(p[3]?[]:[['x/'+p[0],null]])]));if(j.stare?.length)stale=true}
  if(stale)return true;
  // 4. Posprzątaj zdjęcia, których nie używa już żaden wpis
  const use=new Set((await raw()).map(([,m])=>m.photo));for(const id of[...up])if(!use.has(id)&&!want.has(id)){await call(K,'/zdjecie/'+id,{method:'DELETE'});up.delete(id);cfg.up=[...up];await save(cfg)}
  if(full)throw{t:full};
  return false;
}
// Zapis ustawień tylko wtedy, gdy synchronizacji w międzyczasie nie wyłączono
const save=cfg=>kv('readwrite',s=>{const q=s.get('cfg');q.onsuccess=()=>{if(q.result?.code===cfg.code)s.put(cfg,'cfg')}});
const lock=f=>navigator.locks?navigator.locks.request('apt-sync',f):f();
export async function sync(){
  if(running){again=true;return running}
  return running=(async()=>{try{do{again=false;
    await lock(async()=>{const cfg=await get('cfg');if(!cfg)return tell({on:false,work:false});
      if(busy())return kick(4000); // otwarty formularz: nie zmieniaj wpisu pod ręką
      tell({on:true,work:true});
      try{const K=await keys(cfg.code);let n=0;while(await round(cfg,K))if(++n>6)throw{t:'Dane zmieniają się zbyt szybko. Spróbuję za chwilę.'};
        cfg.at=Date.now();await save(cfg);tell({work:false,at:cfg.at,msg:'',bad:false})}
      catch(e){if(e?.gone){await clear();return tell({on:false,work:false,bad:true,msg:'Synchronizację wyłączono na innym urządzeniu albo skrytka wygasła. Leki na tym urządzeniu zostały.'})}
        console.warn('Synchronizacja:',e);tell({work:false,bad:!e?.net,msg:typeof e?.t==='string'?e.t:'Synchronizacja się nie udała. Spróbuję później. [kod: '+(e?.name||'?')+']'})}})}while(again)}
    catch(e){tell({work:false,bad:true,msg:'Pamięć urządzenia odmówiła dostępu. [kod: '+(e?.name||'?')+']'})}finally{running=null}})();
}
export const kick=(ms=1500)=>{clearTimeout(timer);timer=setTimeout(()=>{if(state.on)sync()},ms)};
const clear=()=>kv('readwrite',s=>s.clear());
export async function start(isBusy,onState){busy=isBusy;note=onState;const c=await get('cfg');tell({on:!!c,at:c?.at||0});
  if(c)kick(100);setInterval(()=>{if(state.on&&document.visibilityState==='visible')kick(0)},60000);
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')kick(200)});addEventListener('online',()=>kick(200))}
export async function gone(id){if(state.on)await put([['x/'+id,1]])}
export async function back(id){if(state.on)await put([['x/'+id,null]])}
const begin=async code=>{await running;await clear();miss.clear();await put([['cfg',{code,since:0,up:[],at:0}]]);tell({on:true,msg:'',bad:false,at:0});await sync()};
export async function enable(){const code=await newCode();await call(await keys(code),'',{method:'PUT'});await begin(code)}
export async function join(t){const code=await readCode(t);if(!code)throw{t:'Ten kod jest niepełny albo ma literówkę.'};await call(await keys(code),'?od=0');await begin(code)}
export const code=async()=>(await get('cfg'))?.code||'';
export async function off(everywhere){const c=await get('cfg');if(c&&everywhere)try{await call(await keys(c.code),'',{method:'DELETE'})}catch(e){if(!e?.gone)throw e}
  await lock(clear);kc=null;tell({on:false,msg:'',bad:false,at:0,work:false})}
