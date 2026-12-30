// Buduje site/data/leki.json z otwartego Rejestru Produktów Leczniczych (dane.gov.pl, CC BY 4.0).
// Użycie: node build/data.mjs [plik.csv]
import {readFile,writeFile} from 'node:fs/promises';
const URL_='https://api.dane.gov.pl/resources/65520,wykaz-produktow-leczniczych-plik-w-formacie-csv/file';
let csv;
if(process.argv[2])csv=await readFile(process.argv[2],'utf8');
else{const r=await fetch(URL_,{signal:AbortSignal.timeout(180000)});if(!r.ok)throw Error('Pobieranie rejestru: HTTP '+r.status);csv=await r.text()}
csv=csv.replace(/^\ufeff/,'');
const rows=[];{let f='',r=[],q=false;for(let i=0;i<csv.length;i++){const c=csv[i];
  if(q){if(c==='"'){if(csv[i+1]==='"'){f+='"';i++}else q=false}else f+=c}
  else if(c==='"')q=true;else if(c===';'){r.push(f);f=''}else if(c==='\n'){r.push(f.replace(/\r$/,''));rows.push(r);r=[];f=''}else f+=c}
  if(f||r.length){r.push(f);rows.push(r)}}
const H=rows.shift(),ix=n=>{const i=H.indexOf(n);if(i<0)throw Error('Brak kolumny: '+n);return i};
const C=Object.fromEntries(Object.entries({n:'Nazwa Produktu Leczniczego',k:'Rodzaj preparatu',s:'Moc',f:'Postać farmaceutyczna',inn:'Nazwa powszechnie stosowana',t:'Typ procedury',a:'Kod ATC',sub:'Substancja czynna',p:'Opakowanie',h:'Podmiot odpowiedzialny',u1:'Ulotka',u2:'Etykieto-ulotka',u3:'Ulotka importu równoległego',u4:'Etykieto-ulotka importu równoległego'}).map(([k,n])=>[k,ix(n)]));
// Leki dopuszczone centralnie nie mają w rejestrze linku do ulotki. Ma je Europejska Agencja Leków (oficjalny plik danych).
const EMAU='https://www.ema.europa.eu/en/documents/report/documents-output-epar_documents_json-report_en.json',EMAF=new URL('./ema.json',import.meta.url);
const key=n=>n.toLowerCase().replace(/\s+/g,' ').trim();
let ema={};try{ema=JSON.parse(await readFile(EMAF,'utf8'))}catch{}
try{
  const j=process.argv[3]?JSON.parse(await readFile(process.argv[3],'utf8')):await fetch(EMAU,{signal:AbortSignal.timeout(120000)}).then(r=>{if(!r.ok)throw Error('HTTP '+r.status);return r.json()}),n={};
  for(const x of j.data){if(x.type!=='product-information')continue;const m=/^https:\/\/www\.ema\.europa\.eu\/pl\/documents\/product-information\/([a-z0-9-]+)-epar-product-information_pl\.pdf$/.exec(x.translations?.pl||'');if(m)n[key(x.medicine_name)]=m[1]}
  if(Object.keys(n).length<1500)throw Error('podejrzanie mało pozycji');ema=n;await writeFile(EMAF,JSON.stringify(Object.fromEntries(Object.entries(n).sort()),null,0));
}catch(e){console.log('::warning::EMA: '+e.message+', używam zapisanej listy.')}
const emaOf=n=>ema[key(n)]||ema[key(n.replace(/\s*\(.*?\)/g,''))]||'';
// Polpharma: adresy stron własnych leków z jej mapy witryny (jedno zapytanie dziennie). Tu tylko typujemy strony po nazwie,
// o zgodności decyduje potem kod kreskowy podany na stronie leku.
const POLF=new URL('./polpharma.json',import.meta.url);let pol=[];try{pol=JSON.parse(await readFile(POLF,'utf8'))}catch{}
try{
  const t=process.argv[4]?await readFile(process.argv[4],'utf8'):await fetch('https://polpharma.pl/sitemap.xml',{headers:{'user-agent':'apteczka-build/1.0'},signal:AbortSignal.timeout(60000)}).then(r=>{if(!r.ok)throw Error('HTTP '+r.status);return r.text()});
  const n=[...new Set([...t.matchAll(/<loc>https:\/\/polpharma\.pl\/produkty\/([a-z0-9]+(?:-[a-z0-9]+)*)<\/loc>/g)].map(m=>m[1]))].filter(x=>x.length<=160).sort();
  if(n.length<200)throw Error('podejrzanie mało pozycji');pol=n;await writeFile(POLF,JSON.stringify(n));
}catch(e){console.log('::warning::Polpharma: '+e.message+', używam zapisanej listy.')}
const slug=t=>t.toLowerCase().replace(/ł/g,'l').replace(/µ|μ/g,'u').replace(/(\d)[.,](?=\d)/g,'$1').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
function polOf(n,s,f){
  const a=slug(n),nums=(s.replace(/(\d)[.,](?=\d)/g,'$1').match(/\d+/g)||[]),w=slug(f).split('-')[0].slice(0,4);
  return pol.filter(x=>x.startsWith(a+'-')).map(x=>{const r='-'+x.slice(a.length+1).replace(/(\d)(?=[a-z])/g,'$1-')+'-';return[x,(nums.every(k=>r.includes('-'+k+'-'))?2:0)+(r.includes('-'+w)?1:0)]}).sort((p,q)=>q[1]-p[1]||p[0].length-q[0].length).slice(0,3).map(x=>x[0]);
}
// Nazwy suplementów zgłoszonych do Głównego Inspektora Sanitarnego (dane.gov.pl, zbiór 3472, CC0). Bez wykazu firm, bo może zawierać dane osób.
const SUPF=new URL('../site/data/suplementy.txt',import.meta.url);
try{
  let t;if(process.argv[5])t=await readFile(process.argv[5],'utf8');
  else{const J=u=>fetch(u,{signal:AbortSignal.timeout(90000)}).then(r=>{if(!r.ok)throw Error('HTTP '+r.status);return r}),L=(await(await J('https://api.dane.gov.pl/1.4/datasets/3472/resources?per_page=20&sort=-created')).json()).data;
    const x=L.map(r=>r.attributes).find(a=>/nazwa produktu/i.test(a.title)&&/^https:\/\/api\.dane\.gov\.pl\//.test(a.csv_file_url||''));if(!x)throw Error('brak pliku');t=await(await J(x.csv_file_url)).text()}
  const seen=new Map();for(const l of t.replace(/^\ufeff/,'').split(/\r?\n/).slice(1)){const m=/^(?:"((?:[^"]|"")*)"|([^,]*)),\s*"?suplement diety"?\s*$/i.exec(l);if(!m)continue;
    const n=(m[1]?.replace(/""/g,'"')??m[2]).replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').replace(/^["'„”\s]+(?=[^"'„”]*$)/,'').trim();if(n.length<4||n.length>110||/@|https?:|^test\b/i.test(n)||(n.match(/\p{L}/gu)||[]).length<3)continue;const k=n.toLowerCase();if(!seen.has(k))seen.set(k,n)}
  if(seen.size<100000)throw Error('podejrzanie mało pozycji ('+seen.size+')');
  await writeFile(SUPF,[...seen.values()].sort((a,b)=>a.length-b.length||(a<b?-1:1)).join('\n')+'\n');console.log(seen.size+' nazw suplementów');
}catch(e){console.log('::warning::Suplementy: '+e.message+', zostaje zapisana lista.')}
const BASE='https://rejestrymedyczne.ezdrowie.gov.pl/api/rpl/medicinal-products/';
const one=s=>s.replace(/\s+/g,' ').trim();
// "Paracetamolum 500 mg + Pseudoephedrini hydrochloridum 30 mg" -> same nazwy substancji
const subst=s=>[...new Set(one(s).split(/ \+ /).map(x=>x.replace(/(\s+(do |ok\. |min\. |<|\d)|\/\d).*$/,'').trim()).filter(x=>/^\p{L}{3}/u.test(x)))].slice(0,12).join(', ');
const out=[];let packs=0;
for(const r of rows){if(r[C.k]!=='Ludzki')continue;
  const p=[],L=r[C.p].split(/\r?\n/);for(let i=0;i<L.length;i++){const m=/^(\d{13,14}) ¦ ([^¦]*)/.exec(L[i]);if(!m)continue;const d=L[i+1]&&!L[i+1].includes('¦')?one(L[i+1]).slice(0,60):'';p.push([m[1].padStart(14,'0'),m[2].trim(),d])}
  packs+=p.length;
  const u=[C.u1,C.u2,C.u3,C.u4].map(i=>r[i].trim()).find(x=>x.startsWith(BASE))||'';
  out.push([one(r[C.n]),one(r[C.s]),one(r[C.f]),subst(r[C.sub])||one(r[C.inn]),r[C.a].trim(),u?u.slice(BASE.length):r[C.t]==='CEN'&&emaOf(one(r[C.n]))?'ema:'+emaOf(one(r[C.n])):'',one(r[C.h]),p]);
  if(/polpharma/i.test(r[C.h])){const x=polOf(one(r[C.n]),one(r[C.s]),one(r[C.f]));if(x.length)out.at(-1).push(x)}
}
if(out.length<15000||packs<50000)throw Error(`Podejrzanie mało danych (${out.length} leków, ${packs} opakowań), nie nadpisuję.`);
out.sort((a,b)=>a[0].localeCompare(b[0],'pl'));
await writeFile(new URL('../site/data/leki.json',import.meta.url),JSON.stringify({date:new Date().toISOString().slice(0,10),base:BASE,items:out}));
console.log(`${out.length} leków, ${packs} opakowań, ulotki EMA: ${out.filter(x=>x[5].startsWith('ema:')).length}, Polpharma: ${out.filter(x=>x[8]).length}`);
