// Opis suplementu ze strony producenta (Polpharma): kod kreskowy, porcja, składniki, ostrzeżenia i przechowywanie jako zwykły tekst.
const ENT={amp:'&',lt:'<',gt:'>',quot:'"',nbsp:' ',apos:"'",ndash:'–',mdash:'—',reg:'®',deg:'°',micro:'µ',alpha:'α',beta:'β',bdquo:'„',rdquo:'”',ldquo:'“',bull:'•',oacute:'ó'};
const txt=h=>h.replace(/<sup>\s*o\s*<\/sup>/gi,'°').replace(/(\d)<sup>(\d{1,2})<\/sup>/g,'$1^$2').replace(/(\d) ?[oº]C\b/g,'$1°C').replace(/<\/(?:td|th)>\s*<t[dh][^>]*>/g,': ').replace(/<(?:br|\/?(?:p|li|ul|ol|tr|div|table|h\d))\b[^>]*>/g,'\n').replace(/<[^>]*>/g,'').replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]{2,8}));/gi,(m,d,x,n)=>{const c=d?+d:x?parseInt(x,16):0;return n?ENT[n.toLowerCase()]??' ':c>31&&c<0x110000?String.fromCodePoint(c):' '})
  .replace(/[\u0000-\u0009\u000b-\u001f\u007f\u00a0\u200b-\u200f\u202a-\u202e]+/g,' ').replace(/ +/g,' ').replace(/ ?\n\s*/g,'\n').replace(/ (®|™)/g,'$1').trim();
const cut=(s,n)=>s.length<=n?s:s.slice(0,Math.max(s.lastIndexOf('. ',n-1),s.lastIndexOf('\n',n-1),0)+1||n).trim(); // do końca zdania
const KIND=/^(suplement diety|dietetyczny środek spożywczy|środek spożywczy)/i;
export function supplement(h){
  h=h.replace(/<(script|style|svg)\b[\s\S]*?<\/\1>/g,'');
  const kind=/fs-list-field="category"[^>]*>([^<]{3,90})</.exec(h)?.[1].trim()||'',ean=[...new Set([...h.matchAll(/>\s*0?(59\d{11})\s*</g)].map(m=>m[1]))];
  if(!KIND.test(kind)||ean.length!==1)return null;
  const p=h.split(/<h2>/).slice(1).map(x=>{const i=x.indexOf('</h2>');return[txt(x.slice(0,i)).toLowerCase(),txt(x.slice(i+5).split(/<h2\b/)[0])]}),get=r=>p.find(x=>r.test(x[0]))?.[1]||'';
  const o={ean:ean[0],nazwa:txt(/<h1[^>]*>([\s\S]{1,400}?)<\/h1>/.exec(h)?.[1]||''),porcja:get(/^zalecane dzienne spożycie|^sposób użycia|^dawkowanie/).slice(0,4000),sklad:get(/^składniki/).replace(/^składniki:\s*/i,'').slice(0,1500),uwagi:get(/^dodatkowe informacje/).slice(0,4000),przechowywanie:cut(get(/^warunki przechowywania/).replace(/^przechowywanie:\s*/i,''),300)};
  return o.nazwa&&/\d|jedn|raz|łyż/i.test(o.porcja)?o:null;
}
