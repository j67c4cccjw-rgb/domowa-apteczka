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
}
if(out.length<15000||packs<50000)throw Error(`Podejrzanie mało danych (${out.length} leków, ${packs} opakowań), nie nadpisuję.`);
out.sort((a,b)=>a[0].localeCompare(b[0],'pl'));
await writeFile(new URL('../site/data/leki.json',import.meta.url),JSON.stringify({date:new Date().toISOString().slice(0,10),base:BASE,items:out}));
console.log(`${out.length} leków, ${packs} opakowań, ulotki EMA: ${out.filter(x=>x[5].startsWith('ema:')).length}`);
