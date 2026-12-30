// Czytanie tekstu ulotki. Czyste funkcje bez dostępu do strony i sieci.
// Nagłówki według unijnego wzoru ulotki; bierzemy ostatnie wystąpienie, bo pierwsze to spis treści
const part=(s,a,b)=>{const L=r=>{let m,k=null;const g=new RegExp(r,'gim');while(m=g.exec(s))k=m;return k},x=L(a);if(!x)return'';const y=[...s.slice(x.index+x[0].length).matchAll(new RegExp(b,'gim'))][0];if(!y)return'';return s.slice(x.index,x.index+x[0].length+y.index).trim()};
export const flow=t=>t.replace(/\n(?=[a-ząćęłńóśźż(,;])/g,' ').replace(/\n{2,}/g,'\n').trim();
export function leaflet(s){
  s=s.replace(/\r\n?|[\u2028\u2029]/g,'\n').replace(/[ \t\u00a0]+/g,' ').replace(/ ?\n ?/g,'\n').replace(/([^\n])\s(?=[1-6]\.\s?(?:Co to jest|Informacje ważne|Jak (?:przyjmować|stosować|podawać|zażywać|używać|brać|przechowywać)|Możliwe działania|Zawartość opakowania))/g,'$1\n');
  const h=t=>{const f=flow(t);return f.split('\n').slice(1).join('\n').trim()||(f.length>80?f:'')}; // tekst bez podziału wierszy: zostaje razem z nagłówkiem
  return{use:h(part(s,'^1\\.\\s*Co to jest','^2\\.\\s*Informacje')),full:h(part(s,'^3\\.\\s*Jak (?:przyjmować|stosować|podawać|zażywać|używać|brać|lek)','^4\\.\\s*Możliwe')),store:h(part(s,'^5\\.\\s*Jak przechowywać','^6\\.\\s*Zawartość')),warn:flow(part(s,'^Kiedy nie (?:przyjmować|stosować|podawać|zażywać|używać|brać)','^Ostrzeżenia i środki'))};
}

// ---- Jeden dokument (np. z EMA) może zawierać kilka ulotek dla różnych mocy i postaci.
// Wybieramy tylko wtedy, gdy dokładnie jedna pasuje. Przy wątpliwości nic nie wpisujemy.
const low=t=>String(t||'').toLowerCase().replace(/ł/g,'l').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' ').trim();
const unit=u=>/^(µg|μg|mcg|mikrogram)/.test(u)?'ug':/^(j|iu)/.test(u)?'j':/^(milig|mg)/.test(u)?'mg':/^(milil|ml)/.test(u)?'ml':u[0]==='g'?'g':u;
export const doses=t=>[...low(t).replace(/(\d)\s(?=\d{3}\b)/g,'$1').matchAll(/(\d+(?:[.,]\d+)?)\s*(mikrogram\w*|miligram\w*|mililitr\w*|gram\w*|jednost\w*|j\.? ?m\.?|iu\b|mcg|mg|ml|µg|μg|g\b|j\b|%)/g)].map(m=>parseFloat(m[1].replace(',','.'))+unit(m[2]));
const stems=t=>[...new Set(low(t).split(/[^a-z]+/).filter(w=>w.length>3).map(w=>w.slice(0,6)))];
export function pick(s,m){
  const P=s.split(/^(?=[ \t]*Ulotka dołączona do opakowania)/im).slice(1).map(t=>{const e=t.search(/Należy (?:uważnie )?zapoznać|Spis treści ulotki|1\.\s*Co to jest/i);return{t,h:t.slice(0,e>0?Math.min(e,2500):700)}}).filter(x=>leaflet(x.t).full);
  if(!P.length)return{text:s};
  const n=low(m.name).split(/[\s,]+/)[0],d=doses(m.strength),f=stems(m.form);
  if(P.length===1){const a=doses(P[0].h);return{text:s,odd:a.length>0&&d.length>0&&!d.every(q=>a.includes(q))}}
  if(!d.length||!f.length)return{error:'Ten plik zawiera '+P.length+' ulotki dla różnych postaci lub mocy. Uzupełnij moc i postać leku, a potem spróbuj ponownie.'};
  // nagłówek dzielimy na wiersze: moc i postać muszą pasować razem, w tej samej pozycji nagłówka
  const ok=P.filter(x=>{const L=flow(x.h).split('\n').slice(1),J=L.map((l,i)=>l+' '+(L[i+1]||''));
    return low(x.h).includes(n)&&J.some(l=>{const a=doses(l),b=stems(l);return d.every(q=>a.includes(q))&&f.every(q=>b.includes(q))})});
  return ok.length===1?{text:ok[0].t}:{error:'Ten plik zawiera kilka ulotek i nie da się pewnie wybrać tej dla Twojej mocy i postaci. Nic nie wpisano. Sprawdź ulotkę z opakowania.'};
}

// ---- Suplementy: tekst z etykiety. Przepisujemy dosłownie, dzieląc go według stałych nagłówków.
const HEAD=[
  ['full',/(?:zalecana\s+(?:dzienna\s+)?(?:porcja|dawka)(?:\s+dzienna)?|zalecane\s+(?:dzienne\s+)?spożycie|(?:zalecany\s+)?sposób\s+(?:użycia|spożycia|stosowania|przygotowania)|porcja\s+(?:zalecana\s+)?do\s+spożycia|stosowanie|dawkowanie)(?=\s*(?:[:\-–(]|\d|w\s+ciągu|dla|na\s))/giu],
  ['sub',/składniki\s*:|skład\s*:/giu],
  ['store',/przechowywa[ćn]\p{L}*|warunki\s+przechowywania/giu],
  ['warn',/nie\s+(?:należy\s+)?przekracza[ćj]\p{L}*|przeciwwskazania|ostrzeżeni[ae]|uwaga\s*[:!]|nie\s+(?:należy\s+)?stosować|produkt(?:u)?\s+nie\s+(?:jest\s+przeznaczony|powin|może|należy)\p{L}*|(?:suplement\p{L}*\s+diety\s+)?nie\s+(?:może|mogą|powin\p{L}*)\s+być\s+stosowan\p{L}*/giu],
  ['',/zawartość\s+(?:składników|w\s+(?:zalecanej|dziennej|porcji|1|jednej))|wartość\s+odżywcza|(?:masa|ilość|zawartość)\s+netto|producent|dystrybutor|podmiot\s+odpowiedzialny|najlepiej\s+spożyć|należy\s+spożyć\s+przed|numer\s+partii|nr\s+partii|wyprodukowano/giu],
];
export function label(s){
  const t=s.replace(/-\n(?=\p{Ll})/gu,'').replace(/\s+/g,' ').trim(),H=[],o={full:'',sub:'',store:'',warn:''};
  for(const[k,r]of HEAD)for(const m of t.matchAll(r))H.push({i:m.index,k});
  H.sort((a,b)=>a.i-b.i);
  H.forEach((h,n)=>{if(!h.k)return;const x=t.slice(h.i,H[n+1]?.i??t.length).trim();if(x&&!o[h.k].includes(x))o[h.k]+=(o[h.k]?' ':'')+x});
  o.sub=o.sub.replace(/^skład(?:niki)?\s*:\s*/iu,'').replace(/[.,;]?\s*$/,'');return o;
}
// ---- Składniki, które często powtarzają się w suplementach i lekach (po polsku z etykiet i po łacinie z rejestru)
const NUT={'witamina A':/witamin\w* a\b|\bretinol/,'witamina B6':/\bb6\b|pirydoks|pyridox/,'witamina B12':/\bb12\b|kobalamin|cobalamin/,'kwas foliowy':/\bfoli(?:owy|an)|\bfolic|\bfolian/,'witamina C':/witamin\w* c\b|askorb|ascorbic/,'witamina D':/witamin\w* d\d?\b|\bd3\b|cholekalcyferol|c?holecalciferol|colecalciferol/,'witamina E':/witamin\w* e\b|tokofer|tocopher/,'witamina K':/witamin\w* k\d?\b|\bk2\b|menachinon|phytomenadion/,'magnez':/magnez|magnesi(?:i|um)\b/,'cynk':/\bcynk|\bzinc(?:i|um)\b/,'żelazo':/\bzelaz|\bferr(?:osi|um|i)\b/,'wapń':/\bwap(?:n|nia|niu|niem)\b|\bcalci(?:i|um)\b/,'selen':/\bselen/,'jod':/\bjod(?:ek|u|ku)?\b|iodidum/,'melatonina':/melaton/,'miłorząb':/milorz|ginkgo/,'dziurawiec':/dziuraw|hyperic/};
// sole i barwniki używane jako wypełniacze nie są dawką składnika
const FILL=/(?:sole?|stearynian\w*)\s+magnez\w*|tlenk\w*(?:\s+i\s+wodorotlenk\w*)?\s+zelaza|(?:fosforan\w*|stearynian\w*|weglan\w*)\s+wapnia/g;
export const nutrients=(...a)=>{const t=low(a.join(' ; ')).replace(/vitamin(?:um|a|e)?\b/g,'witamina').replace(FILL,' ');return Object.keys(NUT).filter(k=>NUT[k].test(t))};
