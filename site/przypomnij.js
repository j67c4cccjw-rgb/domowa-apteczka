// Przypomnienia o terminach. Poza telefon trafiają tylko daty i adres powiadomień przeglądarki, nigdy nazwy leków.
const KEY='apt-przyp',load=()=>{try{return JSON.parse(localStorage.getItem(KEY))||null}catch{return null}},store=o=>{try{o?localStorage.setItem(KEY,JSON.stringify(o)):localStorage.removeItem(KEY)}catch{}};
const ios=()=>window.webkit?.messageHandlers?.przypomnienia,rnd=n=>[...crypto.getRandomValues(new Uint8Array(n))];
export const on=()=>!!load(),days=()=>load()?.dni||30;
// Dwa przypomnienia na lek, o 9:00: wcześniej (tyle dni, ile wybrano) i w ostatnim dniu ważności
export function dates(terms,dni,now=Date.now()){const r=new Set();for(const t of terms)for(const d of[dni,0]){const x=new Date(t.getFullYear(),t.getMonth(),t.getDate()-d,9).getTime();if(x>now)r.add(x)}return[...r].sort((a,b)=>a-b).slice(0,60)}
export function can(){if(ios())return'';if(!('serviceWorker' in navigator&&'Notification' in window&&'PushManager' in window))return/iP(hone|ad|od)/.test(navigator.userAgent)?'Na iPhonie przypomnienia działają po dodaniu apteczki do ekranu początkowego (Udostępnij → Do ekranu początkowego). Otwórz ją stamtąd i włącz je tutaj.':'Ta przeglądarka nie obsługuje powiadomień.';return''}
const call=(p,o)=>fetch('przypomnienia/'+p,{...o,cache:'no-store',credentials:'omit',headers:{'x-apteczka':'1',...o?.headers},signal:AbortSignal.timeout(20000)});
async function send(o,daty,sub){
  const s=JSON.stringify(daty)+sub.endpoint;if(o.ost===s&&Date.now()-o.kiedy<30*864e5)return;
  const r=await call(o.id,{method:'PUT',headers:{authorization:'Bearer '+o.klucz},body:JSON.stringify({adres:sub.endpoint,daty})});
  if(!r.ok)throw r.status===400?'Serwer powiadomień tej przeglądarki nie jest obsługiwany.':r.status===503?'Serwer nie przyjmuje teraz nowych przypomnień. Spróbuj jutro.':'Serwer nie zapisał przypomnień. Spróbuj później. [kod: '+r.status+']';
  store({...o,ost:s,kiedy:Date.now()})}
const REF='Telefon nie zgodził się na powiadomienia. Włącz je dla apteczki w ustawieniach telefonu i spróbuj ponownie.';
export async function enable(terms,dni){
  const o=load()||{id:rnd(16).map(x=>x.toString(16).padStart(2,'0')).join(''),klucz:btoa(String.fromCharCode(...rnd(32))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=/g,'')};o.dni=dni;
  if(ios()){if(await ios().postMessage({daty:dates(terms,dni),pytaj:true})!=='ok')throw REF;return store(o)}
  if(await Notification.requestPermission()!=='granted')throw REF;
  let sub;try{const w=await navigator.serviceWorker.ready;sub=await w.pushManager.getSubscription();
    if(!sub){const r=await call('klucz');if(!r.ok)throw 0;const k=await r.text();sub=await w.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:Uint8Array.from(atob(k.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0))})}}
  catch(e){throw navigator.brave?'Brave blokuje powiadomienia. Włącz w nim: Ustawienia → Prywatność i bezpieczeństwo → „Używaj usług Google do obsługi wiadomości push”, uruchom Brave ponownie i spróbuj jeszcze raz.':'Nie udało się włączyć powiadomień. Sprawdź internet i spróbuj ponownie. [kod: '+(e?.name||'?')+']'}
  await send(o,dates(terms,dni),sub);store({...load(),...o})}
let busy=false;
export async function refresh(terms){const o=load();if(!o||busy)return;busy=true;try{const d=dates(terms,o.dni);
  if(ios()){await ios().postMessage({daty:d,pytaj:false});return}
  const sub=await(await navigator.serviceWorker.ready).pushManager.getSubscription();if(!sub)return store(null); // zgoda wycofana w ustawieniach telefonu
  await send(o,d,sub)}catch(e){console.warn('Przypomnienia:',e)}finally{busy=false}}
export async function disable(){const o=load();store(null);if(!o)return;if(ios())return void await ios().postMessage({daty:[],pytaj:false});
  try{await call(o.id,{method:'DELETE',headers:{authorization:'Bearer '+o.klucz}})}catch{}try{await(await(await navigator.serviceWorker.ready).pushManager.getSubscription())?.unsubscribe()}catch{}}
