// Cloudflare Worker: przekazuje aplikacji pojedyncze ulotki z Rejestru Produktów Leczniczych.
// Nie jest otwartym proxy: przyjmuje wyłącznie ścieżki ulotek i łączy się tylko z rejestrem.
const BASE='https://rejestrymedyczne.ezdrowie.gov.pl/api/rpl/medicinal-products/';
const APP='https://j67c4cccjw-rgb.github.io';
const PATH=/^\/ulotka\/(\d{1,9}\/(?:leaflet|package-leaflet-and-labelling|parallel-import-files\/(?:LEAFLET|LEAFLET_AND_LABELLING)\/public))$/;
const MAX=20e6,SAFE={'x-content-type-options':'nosniff','referrer-policy':'no-referrer',vary:'origin'};
const reply=(status,text,h={})=>new Response(text,{status,headers:{'content-type':'text/plain; charset=utf-8','cache-control':'no-store',...SAFE,...h}});

// Zwraca {pdf} albo {error}. Gdy rejestr odmawia, przekazujemy odmowę dalej i nie próbujemy inną drogą.
async function leaflet(path,ctx){
  const key=new Request(BASE+path),cache=caches.default,hit=await cache.match(key);if(hit)return{pdf:await hit.arrayBuffer()};
  let r;try{r=await fetch(BASE+path,{redirect:'manual',headers:{accept:'application/pdf','user-agent':'apteczka-worker/1.0'},signal:AbortSignal.timeout(20000)})}catch(e){return{error:'brak odpowiedzi rejestru'}}
  if(r.status!==200)return{error:'rejestr odpowiedział HTTP '+r.status};
  if(+r.headers.get('content-length')>MAX)return{error:'za duży plik'};
  const pdf=await r.arrayBuffer();if(pdf.byteLength>MAX)return{error:'za duży plik'};
  if(new TextDecoder().decode(pdf.slice(0,5))!=='%PDF-')return{error:'rejestr nie zwrócił pliku PDF'};
  ctx.waitUntil(cache.put(key,new Response(pdf.slice(0),{headers:{'content-type':'application/pdf','cache-control':'public, max-age=604800'}})));
  return{pdf};
}
export default{async fetch(req,env,ctx){
  const u=new URL(req.url),o=req.headers.get('origin'),cors=o===APP?{'access-control-allow-origin':APP}:{};
  if(o&&o!==APP)return reply(403,'Niedozwolona strona');
  if(req.method!=='GET')return reply(405,'Tylko GET',{allow:'GET',...cors});
  if(u.pathname==='/'){const x=await leaflet('649/leaflet',ctx);
    return reply(x.pdf?200:502,x.pdf?`DZIAŁA: rejestr wydał ulotkę testową (${Math.round(x.pdf.byteLength/1024)} kB).`:`NIE DZIAŁA: ${x.error}.`)}
  const m=PATH.exec(u.pathname);if(!m||u.search)return reply(404,'Nie ma takiej ulotki',cors);
  const x=await leaflet(m[1],ctx);
  return x.pdf?new Response(x.pdf,{headers:{'content-type':'application/pdf','cache-control':'public, max-age=86400',...SAFE,...cors}}):reply(502,x.error,cors);
}};
