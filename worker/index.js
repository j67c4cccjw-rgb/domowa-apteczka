// Cloudflare Worker: przekazuje aplikacji pojedyncze ulotki z Europejskiej Agencji Leków i z Rejestru Produktów Leczniczych.
// Nie jest otwartym proxy: przyjmuje wyłącznie ścieżki ulotek i łączy się tylko z tymi dwoma serwerami.
const BASE='https://rejestrymedyczne.ezdrowie.gov.pl/api/rpl/medicinal-products/';
const APP='https://j67c4cccjw-rgb.github.io';
const PATH=/^\/ulotka\/(\d{1,9}\/(?:leaflet|package-leaflet-and-labelling|parallel-import-files\/(?:LEAFLET|LEAFLET_AND_LABELLING)\/public))$/;
const MAX=20e6,SAFE={'x-content-type-options':'nosniff','referrer-policy':'no-referrer',vary:'origin'};
const reply=(status,text,h={})=>new Response(text,{status,headers:{'content-type':'text/plain; charset=utf-8','cache-control':'no-store',...SAFE,...h}});

const EMA=/^\/ema\/([a-z0-9]+(?:-[a-z0-9]+){0,15})$/;
const target=p=>{let m=PATH.exec(p);if(m)return{who:'rejestr',url:BASE+m[1]};m=EMA.exec(p);return m&&m[1].length<=120?{who:'EMA',url:`https://www.ema.europa.eu/pl/documents/product-information/${m[1]}-epar-product-information_pl.pdf`}:null};

// Plik przechodzi strumieniem i nie jest nigdzie zapisywany na stałe. Pamięć podręczna Cloudflare trzyma go 24 h,
// żeby nie obciążać źródła. Gdy źródło odmawia, przekazujemy odmowę i nie próbujemy inną drogą.
async function get(t){
  let r;try{r=await fetch(t.url,{redirect:'manual',headers:{accept:'application/pdf','user-agent':'apteczka-worker/1.0'},cf:{cacheEverything:true,cacheTtlByStatus:{'200':86400,'201-599':0}},signal:AbortSignal.timeout(20000)})}catch{return{error:t.who+': brak odpowiedzi'}}
  const stop=e=>{r.body?.cancel().catch(()=>{});return{error:t.who+': '+e}};
  if(r.status!==200)return stop('HTTP '+r.status);
  if(!/^application\/pdf\b/i.test(r.headers.get('content-type')||''))return stop('odpowiedź nie jest plikiem PDF');
  if(+r.headers.get('content-length')>MAX)return stop('za duży plik');
  return{r};
}
export default{async fetch(req){
  const u=new URL(req.url),o=req.headers.get('origin'),cors=o===APP?{'access-control-allow-origin':APP}:{};
  if(o&&o!==APP)return reply(403,'Niedozwolona strona');
  if(req.method!=='GET')return reply(405,'Tylko GET',{allow:'GET',...cors});
  if(u.pathname==='/'){const out=[];for(const p of['/ema/nexium-control','/ulotka/649/leaflet']){const x=await get(target(p));out.push(x.r?(p[1]==='e'?'EMA':'rejestr')+': DZIAŁA':x.error);x.r?.body?.cancel().catch(()=>{})}return reply(200,out.join('\n'))}
  const t=u.search?null:target(u.pathname);if(!t)return reply(404,'Nie ma takiej ulotki',cors);
  if(o!==APP)return reply(403,'Ulotki są dostępne tylko z aplikacji');
  const x=await get(t);
  return x.r?new Response(x.r.body,{headers:{'content-type':'application/pdf','cache-control':'public, max-age=86400',...SAFE,...cors}}):reply(502,x.error,cors);
}};
