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
