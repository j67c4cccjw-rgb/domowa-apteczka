// Cloudflare Worker: wydaje pliki aplikacji (site/) i przekazuje jej pojedyncze ulotki z Europejskiej Agencji Leków, ze strony Polpharmy i z Rejestru Produktów Leczniczych.
// Nie jest otwartym proxy: przyjmuje wyłącznie ścieżki ulotek i łączy się tylko z tymi serwerami.
import {supplement} from './suplement.js';
import {dane as prywatne} from './skrytka.js';
export {Skrytka,Przypomnienie,Centrala} from './skrytka.js';
const BASE='https://rejestrymedyczne.ezdrowie.gov.pl/api/rpl/medicinal-products/';
const APP='https://j67c4cccjw-rgb.github.io';
const PATH=/^\/ulotka\/(\d{1,9}\/(?:leaflet|package-leaflet-and-labelling|parallel-import-files\/(?:LEAFLET|LEAFLET_AND_LABELLING)\/public))$/;
const MAX=20e6,SAFE={'x-content-type-options':'nosniff','referrer-policy':'no-referrer',vary:'origin'};
const reply=(status,text,h={})=>new Response(text,{status,headers:{'content-type':'text/plain; charset=utf-8','cache-control':'no-store',...SAFE,...h}});

const EMA=/^\/ema\/([a-z0-9]+(?:-[a-z0-9]+){0,15})$/;
const target=p=>{let m=PATH.exec(p);if(m)return{who:'rejestr',url:BASE+m[1]};m=EMA.exec(p);return m&&m[1].length<=120?{who:'EMA',url:`https://www.ema.europa.eu/pl/documents/product-information/${m[1]}-epar-product-information_pl.pdf`}:null};

// Plik przechodzi strumieniem i nie jest nigdzie zapisywany na stałe. Pamięć podręczna Cloudflare trzyma go 24 h,
// żeby nie obciążać źródła. Gdy źródło odmawia, przekazujemy odmowę i nie próbujemy inną drogą.
const CF={cacheEverything:true,cacheTtlByStatus:{'200':86400,'201-599':0}},UA='apteczka-worker/1.0';
async function get(t){
  let r;try{r=await fetch(t.url,{redirect:'manual',headers:{accept:'application/pdf','user-agent':UA},cf:CF,signal:AbortSignal.timeout(20000)})}catch{return{error:t.who+': brak odpowiedzi'}}
  const stop=e=>{r.body?.cancel().catch(()=>{});return{error:t.who+': '+e}};
  if(r.status!==200)return stop('HTTP '+r.status);
  if(!/^application\/pdf\b/i.test(r.headers.get('content-type')||''))return stop('odpowiedź nie jest plikiem PDF');
  if(+r.headers.get('content-length')>MAX)return stop('za duży plik');
  return{r};
}
// Strona leku na polpharma.pl podaje kod kreskowy i link do ulotki oznaczonej "PIL". Kod oddajemy aplikacji, która sprawdza, czy to ten lek.
const POL=/^\/polpharma\/([a-z0-9]+(?:-[a-z0-9]+){0,40})$/;
async function strona(slug){
  try{const r=await fetch('https://polpharma.pl/produkty/'+slug,{redirect:'manual',headers:{accept:'text/html','user-agent':UA},cf:CF,signal:AbortSignal.timeout(15000)});
    if(r.status!==200||+r.headers.get('content-length')>3e6){r.body?.cancel().catch(()=>{});return{error:'Polpharma: HTTP '+r.status}}return{h:await r.text()}}catch{return{error:'Polpharma: brak odpowiedzi'}}
}
// Suplement: porcja, składniki i ostrzeżenia ze strony producenta jako zwykły tekst
const SUP=/^\/polpharma\/suplement\/([a-z0-9]+(?:-[a-z0-9]+){0,40})$/;
async function suplement(slug,cors){
  const{h,error}=await strona(slug);if(error)return reply(502,error,cors);
  const o=supplement(h);return o?new Response(JSON.stringify(o),{headers:{'content-type':'application/json; charset=utf-8','cache-control':'public, max-age=86400',...SAFE,...cors}}):reply(502,'Polpharma: brak opisu porcji',cors);
}
async function polpharma(slug){
  const{h,error}=await strona(slug);if(error)return{error};
  const ean=[...new Set([...h.matchAll(/\b0?(59\d{11})\b/g)].map(m=>m[1]))],pdf=[...new Set([...h.matchAll(/aria-label="PIL [^"]{0,200}"[^>]{0,300}>\s{0,20}<a[^>]{0,200}href="(https:\/\/cdn\.prod\.website-files\.com\/6afad67cdbe21d24b672e3ba\/[\w.%-]{1,200}\.pdf)"/g)].map(m=>m[1]))];
  if(ean.length!==1||pdf.length!==1)return{error:'Polpharma: brak jednoznacznej ulotki'};
  const x=await get({who:'Polpharma',url:pdf[0]});return x.r?{...x,ean:ean[0]}:x;
}
// Świeże listy leków i suplementów z GitHub Pages (odświeżana tam codziennie). Gdy jest niedostępna, wersja z ostatniego wdrożenia.
const DATA={'/data/leki.json':'application/json','/data/suplementy.txt':'text/plain'};
async function dane(req,env,path){
  try{const r=await fetch(APP+'/domowa-apteczka'+path,{redirect:'manual',cf:{cacheEverything:true,cacheTtlByStatus:{'200':3600,'201-599':0}},signal:AbortSignal.timeout(10000)});
    if(r.status===200&&(r.headers.get('content-type')||'').startsWith(DATA[path]))return new Response(r.body,{headers:{'content-type':DATA[path]+'; charset=utf-8','cache-control':'public, max-age=3600',...SAFE}});
    r.body?.cancel().catch(()=>{});
  }catch{}
  return env.ASSETS.fetch(req);
}
async function status(){
  const out=[];for(const[n,f]of[['EMA',()=>get(target('/ema/nexium-control'))],['rejestr',()=>get(target('/ulotka/649/leaflet'))],['Polpharma',()=>polpharma('laremid-2-mg-x-20-tabl')]]){const x=await f();out.push(x.r?n+': DZIAŁA':x.error);x.r?.body?.cancel().catch(()=>{})}
  return reply(200,out.join('\n'));
}
export default{async fetch(req,env){
  const u=new URL(req.url),o=req.headers.get('origin'),cors=o===APP?{'access-control-allow-origin':APP}:{};
  if(o&&o!==APP&&o!==u.origin)return reply(403,'Niedozwolona strona');
  const pr=await prywatne(req,env,u);if(pr)return pr;
  if(req.method!=='GET'&&req.method!=='HEAD')return reply(405,'Tylko GET',{allow:'GET, HEAD',...cors});
  if(u.pathname==='/')return env.ASSETS.fetch(new Request(new URL('/index.html',u),req));
  if(Object.hasOwn(DATA,u.pathname))return dane(req,env,u.pathname);
  if(req.method!=='GET')return reply(405,'Tylko GET',{allow:'GET',...cors});
  if(u.pathname==='/status')return status();
  const t=u.search?null:target(u.pathname),ok=!u.search&&u.pathname.length<=200,pp=ok?POL.exec(u.pathname)?.[1]:'',sp=ok?SUP.exec(u.pathname)?.[1]:'';if(!t&&!pp&&!sp)return reply(404,'Nie ma takiej strony',cors);
  // Z własnego adresu przeglądarka nie wysyła Origin, więc aplikacja dodaje nagłówek, którego obca strona nie może tu wysłać
  if(o!==APP&&req.headers.get('x-apteczka')!=='1')return reply(403,'Ulotki są dostępne tylko z aplikacji');
  if(sp)return suplement(sp,cors);
  const x=pp?await polpharma(pp):await get(t);
  return x.r?new Response(x.r.body,{headers:{'content-type':'application/pdf','cache-control':'public, max-age=86400',...SAFE,...cors,...(x.ean?{'x-ean':x.ean,'access-control-expose-headers':'x-ean'}:{})}}):reply(502,x.error,cors);
}};
