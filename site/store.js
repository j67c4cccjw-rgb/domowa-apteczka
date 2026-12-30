// Dane użytkownika w IndexedDB na tym urządzeniu. Ten plik niczego nie wysyła, robi to tylko sync.js po włączeniu synchronizacji.
// iPhone potrafi zerwać połączenie z bazą, gdy aplikacja jest w tle (aparat, inna karta). Wtedy otwieramy ją od nowa.
let con=null;
const open=()=>con??=new Promise((ok,no)=>{const r=indexedDB.open('apteczka',1);
  r.onupgradeneeded=()=>{r.result.createObjectStore('meds');r.result.createObjectStore('photos')};
  r.onsuccess=()=>{const d=r.result;d.onclose=()=>{con=null};d.onversionchange=()=>{d.close();con=null};ok(d)};r.onerror=()=>no(r.error)}).catch(e=>{con=null;throw e});
// Ponawianie jest bezpieczne: każdy zapis ma z góry ustalony identyfikator, więc nie powstanie duplikat
const FINAL=['QuotaExceededError','DataCloneError','DataError','GoneError'];
const run=async f=>{for(let n=0;;n++){let d;try{d=await open();return await f(d)}catch(e){
  if(n>=3||FINAL.includes(e?.name))throw e;console.warn('Ponawiam dostęp do pamięci:',e?.name);
  if(d){try{d.close()}catch{}con=null}await new Promise(r=>setTimeout(r,150*(n+1)))}}};
const tx=(s,mode,f)=>run(d=>new Promise((ok,no)=>{const t=d.transaction(s,mode);t.oncomplete=()=>ok(q?.result);t.onerror=t.onabort=()=>no(t.error||new DOMException('Przerwano','AbortError'));const q=f(...[].concat(s).map(n=>t.objectStore(n)))}));
const subs=new Set(),chan='BroadcastChannel' in self?new BroadcastChannel('apteczka'):null;
const all=s=>run(d=>new Promise((ok,no)=>{const t=d.transaction(s),o=t.objectStore(s),k=o.getAllKeys(),v=o.getAll();t.oncomplete=()=>ok(k.result.map((id,i)=>[id,v.result[i]]));t.onerror=t.onabort=()=>no(t.error||new DOMException('Przerwano','AbortError'))}));
export const emit=async()=>{const a=await all('meds');for(const f of subs)f(a.map(([id,m])=>({...m,id})))};
let onChange=()=>{};export const watchChanges=f=>{onChange=f};
const changed=()=>{chan?.postMessage(1);onChange();return emit().catch(e=>console.error(e))}; // dane są już zapisane, nie zgłaszaj błędu zapisu
if(chan)chan.onmessage=()=>emit().catch(()=>{});
export const newId=()=>[...crypto.getRandomValues(new Uint8Array(12))].map(x=>x.toString(16).padStart(2,'0')).join('');
const doc=(p='meds/'+newId())=>{const id=p.split('/')[1];return{
  set:async d=>{await tx('meds','readwrite',s=>s.put(d,id));await changed()},
  update:async d=>{await run(x=>new Promise((ok,no)=>{let gone=false;const t=x.transaction('meds','readwrite'),s=t.objectStore('meds'),g=s.get(id);g.onsuccess=()=>{if(g.result)s.put({...g.result,...d},id);else{gone=true;t.abort()}};t.oncomplete=ok;t.onerror=t.onabort=()=>no(gone?new DOMException('Brak wpisu','GoneError'):t.error||new DOMException('Przerwano','AbortError'))}));await changed()},
  delete:async()=>{await tx('meds','readwrite',s=>s.delete(id));await changed()}}};
export const db={doc,collection:()=>({doc}),watch:async f=>{subs.add(f);await emit()}};
const urls=new Map();
export const as={
  upload:async b=>{const id=newId(),a=await b.arrayBuffer();await tx('photos','readwrite',s=>s.put({a},id));return{id}},
  delete:async id=>{await tx('photos','readwrite',s=>s.delete(id));if(urls.has(id)){URL.revokeObjectURL(urls.get(id));urls.delete(id)}}};
export async function blobUrl(id){if(urls.has(id))return urls.get(id);const p=await tx('photos','readonly',s=>s.get(id));if(!p)return'';const u=URL.createObjectURL(new Blob([p.a],{type:'image/jpeg'}));urls.set(id,u);return u}
// Dla synchronizacji: surowe wpisy, zdjęcia i zamiana wpisu tylko wtedy, gdy nikt go w międzyczasie nie zmienił
export const raw=()=>all('meds');
export const swap=(id,was,to)=>run(d=>new Promise((ok,no)=>{let r=false;const t=d.transaction('meds','readwrite'),s=t.objectStore('meds'),g=s.get(id);
  g.onsuccess=()=>{if(JSON.stringify(g.result)!==JSON.stringify(was))return;r=true;to?s.put({...was,...to},id):s.delete(id)};t.oncomplete=()=>ok(r);t.onerror=t.onabort=()=>no(t.error||new DOMException('Przerwano','AbortError'))}));
export const photo=async id=>(await tx('photos','readonly',s=>s.get(id)))?.a||null;
export const putPhoto=(id,u)=>tx('photos','readwrite',s=>s.put({a:u.buffer},id));
export async function wipe(){await tx(['meds','photos'],'readwrite',(m,p)=>{m.clear();p.clear()});await changed()}
const b64=u=>{let s='';for(let i=0;i<u.length;i+=32768)s+=String.fromCharCode(...u.subarray(i,i+32768));return btoa(s)},un=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const key=async(pw,salt)=>crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:600000},await crypto.subtle.importKey('raw',new TextEncoder().encode(pw.normalize('NFC')),'PBKDF2',false,['deriveKey']),{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
export async function dump(pw){
  const data={app:'apteczka',v:1,meds:await all('meds'),photos:(await all('photos')).map(([id,p])=>[id,b64(new Uint8Array(p.a))])};
  if(!pw)return JSON.stringify(data);
  const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));
  return JSON.stringify({app:'apteczka',v:1,enc:'PBKDF2-SHA256-600000/AES-256-GCM',salt:b64(salt),iv:b64(iv),data:b64(new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},await key(pw,salt),new TextEncoder().encode(JSON.stringify(data)))))});
}
const KEYS=['name','strength','form','substance','cat','use','own','warn','store','opened','openDays','unit','place','full','expiry','photo','atc','rp','leaf','gtin','updated','adult','child'],ID=/^[A-Za-z0-9_-]{8,64}$/;
// Wpis z zewnątrz (kopia, inne urządzenie): przepuszczamy tylko znane pola i typy
export function tidy(m){
  if(!m||typeof m.name!=='string')return null;
  const c={kind:m.kind==='sup'?'sup':''};for(const k of KEYS)c[k]=typeof m[k]==='string'?m[k].slice(0,20000):'';
  c.qty=typeof m.qty==='number'&&isFinite(m.qty)?m.qty:'';if(c.photo&&!ID.test(c.photo))c.photo='';
  c.dos=(Array.isArray(m.dos)?m.dos:[]).slice(0,12).map(d=>Object.fromEntries(['who','dose','freq','max','days','note'].map(k=>[k,typeof d?.[k]==='string'?d[k].slice(0,1500):''])));c.src=(Array.isArray(m.src)?m.src:[]).filter(x=>typeof x?.url==='string'&&/^https?:\/\//.test(x.url)&&URL.canParse(x.url)).slice(0,5).map(x=>({url:x.url.slice(0,500),title:String(x.title||'').slice(0,120)}));return c;
}
export async function restore(text,pw){
  let o;try{o=JSON.parse(text)}catch{throw'To nie jest plik kopii apteczki.'}
  if(o?.app!=='apteczka')throw'To nie jest plik kopii apteczki.';
  if(o.enc){if(!pw)throw'Ta kopia jest zaszyfrowana. Wpisz hasło i wybierz plik ponownie.';
    try{o=JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:un(o.iv)},await key(pw,un(o.salt)),un(o.data))))}catch{throw'Hasło jest nieprawidłowe albo plik jest uszkodzony.'}}
  if(!Array.isArray(o.meds)||!Array.isArray(o.photos))throw'Plik kopii jest uszkodzony.';
  const photos=[];for(const[id,s]of o.photos)if(ID.test(id)&&typeof s==='string'){let a;try{a=un(s)}catch{continue}if(a[0]===0xff&&a[1]===0xd8)photos.push([id,{a:a.buffer}])}
  const have=new Set(photos.map(p=>p[0]));
  const meds=o.meds.filter(x=>ID.test(x?.[0])&&tidy(x[1])).map(([id,m])=>{const c=tidy(m);if(!have.has(c.photo))c.photo='';return[id,c]});
  await tx(['meds','photos'],'readwrite',(m,p)=>{for(const[id,x]of photos)p.put(x,id);for(const[id,x]of meds)m.put(x,id)});await changed();return meds.length;
}
