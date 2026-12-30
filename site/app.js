import {WERSJA,ZMIANY} from './wersja.js';
import {leaflet,pick,flow,label,nutrients} from './ulotka.js';
import * as AI from './claude.js';
import {db,as,blobUrl,wipe,dump,restore,watchChanges} from './store.js';
import * as SY from './sync.js';
import * as PR from './przypomnij.js';
const $=i=>document.getElementById(i),esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const CATS={'Ból i gorączka':'#e23b4c','Przeziębienie i gardło':'#2f6fed','Alergia':'#b05cd6','Żołądek i jelita':'#e07a10','Skóra i rany':'#12a08c','Serce i ciśnienie':'#a3123f','Antybiotyki':'#5b4fd0','Oczy i uszy':'#1597c4','Witaminy i suplementy':'#c79a00','Inne':'#6b7390'};
const MON='styczeń,luty,marzec,kwiecień,maj,czerwiec,lipiec,sierpień,wrzesień,październik,listopad,grudzień'.split(',');
const TXT=['name','strength','form','substance','cat','use','own','warn','store','opened','openDays','qty','full','unit','place'];
const F=$('form'),el=n=>F.elements[n],pad=n=>String(n).padStart(2,'0');
let meds=[],ready=false,filt='all',cur=null,view=null,tt;

const opt=(v,t)=>`<option value="${v}">${t}</option>`;
el('cat').innerHTML=Object.keys(CATS).map(c=>opt(c,c)).join('');
$('ed').innerHTML=opt('','dzień')+Array.from({length:31},(_,i)=>opt(pad(i+1),i+1)).join('');
$('em').innerHTML=opt('','miesiąc')+MON.map((m,i)=>opt(pad(i+1),m)).join('');
const Y=new Date().getFullYear();
$('ey').innerHTML=opt('','rok')+Array.from({length:21},(_,i)=>opt(Y-8+i,Y-8+i)).join('');

// Termin: sam miesiąc = ważny do ostatniego dnia; po otwarciu liczy się wcześniejsza z dat
const okExp=s=>{const m=/^(\d{4})-(\d\d)(?:-(\d\d))?$/.exec(s||'');if(!m||m[2]<1||m[2]>12)return'';if(m[3]&&(m[3]<1||m[3]>new Date(m[1],m[2],0).getDate()))return'';return s};
function due(m){
  const c=[];
  if(okExp(m.expiry)){const[y,o,d]=m.expiry.split('-').map(Number);c.push({t:d?new Date(y,o-1,d):new Date(y,o,0),s:(d?pad(d)+'.':'')+pad(o)+'.'+y})}
  if(okExp(m.opened)&&+m.openDays>0){const[y,o,d]=m.opened.split('-').map(Number),t=new Date(y,o-1,d+ +m.openDays);c.push({t,s:pad(t.getDate())+'.'+pad(t.getMonth()+1)+'.'+t.getFullYear(),o:1})}
  if(!c.length)return{k:'none',s:'bez terminu'};
  const x=c.sort((a,b)=>a.t-b.t)[0],n=new Date(),days=Math.round((x.t-new Date(n.getFullYear(),n.getMonth(),n.getDate()))/864e5);
  return{...x,k:days<0?'over':days<=60?'soon':'ok',s:(days<0?'minął ':'do ')+x.s+(x.o?' (po otwarciu)':'')}
}
const norm=s=>String(s||'').toLowerCase().replace(/ł/g,'l').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim();
const subs=m=>norm(m.substance).split(/\s*[,;+\/]\s*|\s+i\s+/).filter(x=>x.length>3);
const dups=m=>{const s=subs(m);return meds.filter(o=>o.id!==m.id&&(subs(o).some(x=>s.includes(x))||o.atc?.length===7&&o.atc===m.atc)).map(o=>o.name)};
// Ten sam składnik w suplemencie i w innym wpisie: porcje się sumują
const nutOf=m=>nutrients(m.substance,m.name),nuts=m=>{const mine=nutOf(m),r={};if(!mine.length)return r;for(const o of meds){if(o.id===m.id||m.kind!=='sup'&&o.kind!=='sup')continue;for(const k of nutOf(o))if(mine.includes(k))(r[k]??=new Set()).add(o.name)}return r};
const nutTxt=m=>{const e=Object.entries(nuts(m));return e.length?'Ten sam składnik jest też w innym produkcie: '+e.map(([k,v])=>k+' ('+[...v].join(', ')+')').join('; ')+'. Porcje się sumują, więc sprawdź łączną ilość z farmaceutą.':''};
const fnum=v=>{const n=parseFloat(String(v).replace(',','.'));return isFinite(n)&&n>=0?n:''},shown=n=>String(n).replace('.',',');

// Dawkowanie: lista grup. Starsze wpisy mają zwykły tekst, który dzielimy na zdania.
const DK=['who','dose','freq','max','days','note'];
const clean=t=>String(t??'').split(/(?<=[.!?])\s+/).filter(x=>!/\bnull\b/i.test(x)).join(' ').trim().slice(0,1500);
const rowsOf=a=>(Array.isArray(a)?a:[]).slice(0,12).map(o=>Object.fromEntries(DK.map(k=>[k,clean(o?.[k])]))).filter(o=>o.dose||o.freq||o.max||o.note);
const dosOf=m=>{const a=rowsOf(m.dos);return a.length?a:[['Dorośli',m.adult],['Dzieci',m.child]].map(([who,t])=>({who,dose:'',freq:'',max:'',days:'',note:clean(t)})).filter(o=>o.note)};
const loose=o=>!(o.dose||o.freq||o.max||o.days);
const dosTxt=m=>dosOf(m).map(o=>[o.who+':',o.dose,o.freq,o.max&&'maks. '+o.max,o.days&&'czas: '+o.days,o.note].filter(Boolean).join(' ')).join(' | ');
const BOX='<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M6 14l6-5h30l-6 5z" fill="currentColor" opacity=".45"/><path d="M36 14l6-5v26l-6 5z" fill="currentColor" opacity=".75"/><path d="M6 14h30v26H6z" fill="currentColor"/><path d="M18 19h6v5h5v6h-5v5h-6v-5h-5v-6h5z" fill="#fff"/></svg>';
const okId=x=>/^[A-Za-z0-9_-]{8,64}$/.test(x||'');
const pic=(m,alt)=>okId(m.photo)?`<img data-ph="${m.photo}" alt="${esc(alt)}" decoding="async">`:BOX;
document.addEventListener('error',e=>{if(e.target.matches?.('.ph img'))e.target.parentNode.innerHTML=BOX},true);

function draw(){
  if(!ready)return;
  $('msg').hidden=true;$('empty').hidden=meds.length>0;$('tools').hidden=$('foot').hidden=!meds.length;
  const q=norm($('q').value).split(/\s+/).filter(Boolean);
  const hit=meds.filter(m=>{const k=due(m).k;if(filt!=='all'&&k!==filt)return false;const h=norm([m.name,m.substance,m.use,m.cat,m.form,m.place,m.own].join(' '));return q.every(w=>h.includes(w))});
  const n=k=>meds.filter(m=>due(m).k===k).length;
  for(const b of document.querySelectorAll('[data-f]')){const f=b.dataset.f;b.setAttribute('aria-pressed',f===filt);b.textContent={all:'Wszystkie',soon:'Kończy się termin',over:'Po terminie'}[f]+' '+(f==='all'?meds.length:n(f))}
  const cat=m=>Object.hasOwn(CATS,m.cat)?m.cat:'Inne';
  $('list').innerHTML=Object.keys(CATS).map(c=>{const a=hit.filter(m=>cat(m)===c).sort((x,y)=>String(x.name).localeCompare(y.name,'pl'));
    return a.length?`<section class="sec" style="--c:${CATS[c]}"><h2><i></i>${c}</h2><div class="rows">${a.map(m=>{const d=due(m),A=dosOf(m),o=A.find(x=>x.dose&&/^doro/i.test(x.who))||A.find(x=>x.dose)||A[0],dz=o?[o.dose,o.freq].filter(Boolean).join(', '):'',l=dz&&o.who&&!/^doro/i.test(o.who)?o.who+': '+dz:dz;return`<button class="row" data-id="${esc(m.id)}"><span class="ph">${pic(m,'')}</span><span><b>${esc(m.name)}</b><small>${esc([m.kind==='sup'?'suplement':'',m.strength,m.form].filter(Boolean).join(', '))}</small><span class="ds">${esc(l||m.use)}</span></span><span class="tag ${d.k}">${esc(d.s)}</span></button>`}).join('')}</div></section>`:''}).join('')||(meds.length?'<p style="padding-top:20px">Brak leków pasujących do wyszukiwania.</p>':'');
  hyd($('list'));
  if(view&&$('d').open){const m=meds.find(x=>x.id===view);m?detail(m):$('d').close()}
}
function toast(t,label,fn){clearTimeout(tt);const b=$('toast');b.textContent=t;b.hidden=false;if(fn){const x=document.createElement('button');x.textContent=label;x.onclick=()=>{b.hidden=true;fn()};b.append(x)}tt=setTimeout(()=>b.hidden=true,fn?9000:4500)}
const dbErr=e=>e?.name==='QuotaExceededError'?'Brak miejsca na urządzeniu. Usuń część zdjęć.':e?.name==='GoneError'?'Tego leku nie ma już na liście. Usunięto go w innym oknie.':'Nie udało się zapisać. Spróbuj jeszcze raz. Jeśli to nie pomoże, zamknij aplikację całkowicie i otwórz ją ponownie. [kod: '+(e?.name||'?')+(e?.message?', '+String(e.message).slice(0,80):'')+']';

function detail(m){
  const d=due(m),du=dups(m),su=m.kind==='sup',nt=nutTxt(m),dz=dosOf(m),big=$('d').open&&$('d').querySelector('.hero.big');
  const sec=(h,t,c='')=>t?`<div><h3>${h}</h3><p class="${c}">${esc(t)}</p></div>`:'';
  $('d').innerHTML=`<div class="top"><h2 id="dh">${esc(m.name)}</h2><button class="quiet" data-x>Zamknij</button></div><div class="in">
  <div class="hero${big?' big':''}">${okId(m.photo)?`<button class="ph" data-zoom aria-label="Powiększ zdjęcie" style="--c:${Object.hasOwn(CATS,m.cat)?CATS[m.cat]:CATS.Inne}">${pic(m,'Opakowanie: '+m.name)}</button>`:`<div class="ph" style="--c:${Object.hasOwn(CATS,m.cat)?CATS[m.cat]:CATS.Inne}">${BOX}</div>`}<div><span class="tag ${d.k}">${esc(d.s)}</span><p>${m.strength||m.form?`<b>${esc([m.strength,m.form].filter(Boolean).join(', '))}</b><br>`:''}${esc(m.substance)}${m.place?'<br>Miejsce: '+esc(m.place):''}</p>
  ${m.qty!==''&&m.qty!=null?`<div class="step"><button data-q="-1" aria-label="Odejmij jeden">−</button><b>${esc(shown(m.qty))} ${esc(m.unit)}</b><button data-q="1" aria-label="Dodaj jeden">+</button></div>`:''}</div></div>
  ${d.k==='over'?`<p class="note bad">Termin minął. Nie używaj${su?'':', oddaj do apteki'}.</p>`:''}
  ${du.length?`<p class="note bad">Ta sama substancja czynna co: ${esc(du.join(', '))}. Nie łącz bez sprawdzenia dawki łącznej.</p>`:nt?`<p class="note bad">${esc(nt)}</p>`:''}
  ${su?'<p class="note plain">Suplement diety. To żywność, a nie lek, i nie zastępuje leczenia.</p>':''}
  ${m.own?`<div class="rx"><h3>Zalecenie lekarza lub własna notatka</h3><p><b>${esc(m.own)}</b></p></div>`:''}
  ${sec('Na co',clean(m.use))}
  ${dz.length?`<div><h3>Dawkowanie</h3><div class="doses">${dz.map(o=>`<div class="dose"><h4>${esc(o.who||'Dawkowanie')}</h4>${loose(o)&&/[.;] \S/.test(o.note)?`<ul>${o.note.split(/(?<=[.!?;])\s+(?=[A-ZŁŚŻŹĆ0-9])/).map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`:`${o.dose?`<p class="amt">${esc(o.dose)}</p>`:''}${o.freq?`<p class="fr">${esc(o.freq)}</p>`:''}${o.max||o.days?`<dl>${o.max?`<dt>Maksymalnie</dt><dd class="mx">${esc(o.max)}</dd>`:''}${o.days?`<dt>Jak długo</dt><dd>${esc(o.days)}</dd>`:''}</dl>`:''}${o.note?`<p class="nt">${esc(o.note)}</p>`:''}`}</div>`).join('')}</div></div>`:''}
  ${m.full?`<details${dz.length?'':' open'}><summary>${su?'Porcja i sposób użycia z etykiety':'Dawkowanie z ulotki, pełny tekst'}</summary><p class="full">${esc(m.full)}</p></details>`:''}
  ${sec('Ostrzeżenia i przeciwwskazania',clean(m.warn))}${sec('Przechowywanie',clean(m.store))}
  ${emaId(m.leaf)&&m.full?`<p style="font-size:14px">Źródło ulotki: <a href="${esc(leaf(m.leaf))}" target="_blank" rel="noopener noreferrer">Europejska Agencja Leków (EMA)</a>. To kopia z dnia zapisania, aktualna wersja jest pod linkiem.</p>`:''}
  ${isPol(m.src)?`<p style="font-size:14px">Źródło ${m.kind==='sup'?'opisu':'ulotki'}: <a href="${esc(m.src[0].url)}" target="_blank" rel="noopener noreferrer">strona producenta (Polpharma)</a>. To kopia z dnia zapisania, aktualna wersja jest pod linkiem.</p>`:srcs(m.src).length?`<p style="font-size:14px">Opis zebrał Claude. Porównaj go z ulotką. Źródła: ${srcs(m.src).map(x=>`<a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">${esc(new URL(x.url).hostname.replace(/^www\./,''))}</a>`).join(', ')}</p>`:''}
  ${leaf(m.leaf)?`<a class="btn" href="${esc(leaf(m.leaf))}" target="_blank" rel="noopener noreferrer">Otwórz oficjalną ulotkę</a>`:''}
  </div><div class="acts"><button class="main" data-ed>Edytuj</button><button data-del>Usuń</button></div>`;hyd($('d'));
}
$('list').onclick=e=>{const b=e.target.closest('[data-id]');if(!b)return;view=b.dataset.id;detail(meds.find(m=>m.id===view));$('d').showModal();$('d').scrollTop=0};
let qBusy=false;
$('d').onclick=async e=>{
  const m=meds.find(x=>x.id===view),b=e.target.closest('button');if(!b)return;
  if('x' in b.dataset)return $('d').close();if(!m)return;
  if('zoom' in b.dataset)b.parentNode.classList.toggle('big');
  else if('ed' in b.dataset){$('d').close();openForm({...m})}
  else if('del' in b.dataset){$('d').close();const{id,...old}=m;try{await SY.gone(id);await db.doc('meds/'+id).delete();bin(old.photo);toast('Usunięto: '+m.name,'Cofnij',()=>SY.back(id).then(()=>db.doc('meds/'+id).set(old)).catch(x=>toast(dbErr(x))))}catch(x){toast(dbErr(x))}}
  else if(b.dataset.q&&!qBusy){qBusy=true;try{await db.doc('meds/'+m.id).update({qty:Math.max(0,Math.round((+m.qty+ +b.dataset.q)*100)/100)})}catch(x){toast(dbErr(x))}qBusy=false}
};
$('d').onclose=()=>{view=null};

// Formularz
function openForm(m){
  cur={kind:m.kind==='sup'?'sup':'',id:m.id||null,photo:m.photo||'',atc:m.atc||'',rp:m.rp||'',leaf:m.leaf||'',gtin:m.gtin||'',src:srcs(m.src).map(x=>({...x}))};leafUi();$('hits').hidden=true;rowsDraw(dosOf(m));prev();
  for(const n of TXT)el(n).value=n==='cat'?(Object.hasOwn(CATS,m.cat)?m.cat:'Inne'):n==='qty'?shown(m.qty??''):m[n]??'';
  setExp(m.expiry);porDraw();say('');kindUi();chk();
  if(!$('e').open)$('e').showModal();$('e').scrollTop=0;
}
const isSup=()=>cur?.kind==='sup';
function kindUi(){const u=isSup();for(const b of $('kind').children)b.setAttribute('aria-pressed',(b.dataset.kind==='sup')===u);
  $('eh').textContent=cur.id?(u?'Edycja suplementu':'Edycja leku'):u?'Nowy suplement':'Nowy lek';
  $('nameL').textContent=u?'Nazwa suplementu (podpowiedzi z rejestru GIS)':'Nazwa leku (podpowiedzi z rejestru)';$('subL').textContent=u?'Składniki, np. witamina D, magnez':'Substancja czynna';
  leafUi();$('lphL').textContent=u?'Sfotografuj etykietę':'Sfotografuj dawkowanie z ulotki';$('fullL').textContent=u?'Porcja i sposób użycia z etykiety':'Dawkowanie z ulotki (pełny tekst)'}
function setKind(k){if(!cur||cur.kind===k)return;cur.kind=k;$('hits').hidden=true;const c=el('cat');
  if(k){Object.assign(cur,{pol:null,eans:null,src:[],atc:'',rp:'',leaf:''});if(c.value==='Inne')c.value='Witaminy i suplementy';sup().catch(()=>{})}else if(c.value==='Witaminy i suplementy')c.value='Inne';
  leafUi();kindUi();chk()}
$('kind').onclick=e=>{const b=e.target.closest('[data-kind]');if(!b)return;setKind(b.dataset.kind);say(isSup()?SUPH:'')};
const SUPH='Wpisz nazwę i stuknij „Sfotografuj etykietę”. Aplikacja przepisze porcję, składniki i ostrzeżenia.';
function setExp(s){const[y='',o='',d='']=(okExp(s)||'').split('-');if(y&&![...$('ey').options].some(x=>x.value===y))$('ey').insertAdjacentHTML('beforeend',opt(y,y));$('ey').value=y;$('em').value=o;$('ed').value=d}
const vals=()=>{const v=Object.fromEntries(TXT.map(n=>[n,el(n).value.trim()]));v.dos=rowsOf([...porRows(),...rowsRead()]);v.expiry=$('ey').value&&$('em').value?$('ey').value+'-'+$('em').value+($('ed').value?'-'+$('ed').value:''):'';return v};
// Porcja na dzień wpisywana ręcznie, gdy nie udało się jej pobrać. Zapis trafia do tych samych kart co dawkowanie w skrócie.
const PG=[['Dzieci','np. 3–11 lat'],['Nastolatki','np. 12–17 lat'],['Dorośli','np. od 18 lat']],PU=['tabl.','kaps.','ml','krople','saszetki','łyżeczki','pastylki','żelki','psiknięcia','dawki'],PF=['1 raz dziennie',...[2,3,4,5,6].map(n=>n+' razy dziennie'),'w razie potrzeby'];
const porUnit=f=>/kaps/i.test(f)?'kaps.':/tabl/i.test(f)?'tabl.':/kropl/i.test(f)?'krople':/pastyl/i.test(f)?'pastylki':/żelk/i.test(f)?'żelki':/aerozol|spray/i.test(f)?'psiknięcia':/sasz/i.test(f)?'saszetki':/syrop|płyn|zawies|roztw|butel|\d ?ml\b/i.test(f)?'ml':''; // pusta, gdy nie wiadomo: wtedy trzeba ją wybrać
function porDraw(){
  $('por').innerHTML=`<h3>Wpisz porcję na dzień</h3><p>Przepisz ją z opakowania, ulotki albo zalecenia lekarza. Wypełnij tylko potrzebne grupy.</p>${PG.map(([n,a],i)=>`<div class="pg" data-g="${i}" role="group" aria-label="${n}"><div class="t"><b>${n}</b><label><input type="checkbox" data-p="no">Nie podawać</label></div><label class="f">Wiek z opakowania (opcjonalnie)<input data-p="age" placeholder="${a}" maxlength="40"></label><div class="g"><label class="f">Ile naraz<input data-p="n" placeholder="np. 1" maxlength="20" autocomplete="off"></label><label class="f">Jednostka<select data-p="u">${opt('','wybierz')}${PU.map(x=>opt(x,x)).join('')}</select></label><label class="f">W ciągu dnia<select data-p="f">${PF.map(x=>opt(x,x==='w razie potrzeby'?'doraźnie':x.replace(' dziennie',''))).join('')}</select></label></div><output hidden></output></div>`).join('')}<button type="button" class="quiet" data-more>Więcej szczegółów (np. maksymalna dawka)</button>`}
const porRead=()=>[...$('por').querySelectorAll('.pg')].map(g=>{const q=k=>g.querySelector(`[data-p=${k}]`),n=q('n').value.trim();return{g,name:PG[g.dataset.g][0],age:q('age').value.trim(),n,u:q('u').value,f:q('f').value,no:q('no').checked}});
const WL=/\p{L}/u,porUsed=()=>porRead().some(o=>o.no||o.n||o.age);
const porRows=()=>$('por').hidden?[]:porRead().filter(o=>o.no||o.n).map(o=>({who:o.name+(o.age?' ('+o.age+')':''),...o.no?{note:'Nie podawać.'}:{dose:WL.test(o.n)?o.n:(o.n+' '+o.u).trim(),freq:o.f}}));
// Formularz pokazuje się tylko wtedy, gdy znamy produkt, a dawkowania nadal brakuje
function porShow(){if(!cur)return;if(!porUsed()){const u=porUnit(el('form').value)||porUnit(el('name').value);for(const x of $('por').querySelectorAll('[data-p=u]'))x.value=u}
  const x=porUsed()||(el('name').value.trim()||cur.gtin)&&!el('full').value.trim()&&!rowsOf(rowsRead()).length;$('por').hidden=!x;$('dosF').hidden=!!x}
$('por').oninput=e=>{const g=e.target.closest('.pg');if(!g)return;const o=porRead()[g.dataset.g],n=/^\d+([.,]\d+)?$/.test(o.n)?+o.n.replace(',','.'):0,k=+(/^\d/.exec(o.f)?.[0]||0),t=g.querySelector('output');
  g.classList.toggle('no',o.no);t.hidden=!(n&&k);t.textContent=n&&k?'Razem na dzień: '+shown(Math.round(n*k*1000)/1000)+' '+o.u:''};
$('por').onclick=e=>{if(!('more' in e.target.dataset))return;const r=porRows();rowsDraw([...rowsOf(rowsRead()),...r.length?r:[{}]]);porDraw();$('por').hidden=true;$('dosF').hidden=false;$('dosF').scrollIntoView({block:'center'})};
const rowsRead=()=>[...document.querySelectorAll('.dr')].map(x=>Object.fromEntries([...x.querySelectorAll('input')].map(i=>[i.dataset.k,i.value.trim()])));
function rowsDraw(a){const L={who:['Dla kogo','np. Dorośli'],dose:['Dawka','np. 1–2 tabl.'],freq:['Jak często','np. co 4–6 godz.'],max:['Maksymalnie','np. 8 tabl. na dobę'],days:['Jak długo','np. do 3 dni'],note:['Uwagi','np. po jedzeniu']};
  $('dos').innerHTML=a.map((o,i)=>`<div class="dr">${['who',['dose','freq'],['max','days'],'note'].map(k=>{const f=k=>`<label class="f">${L[k][0]}<input id="dr-${i}-${k}" data-k="${k}" placeholder="${L[k][1]}" value="${esc(o[k])}"></label>`;return Array.isArray(k)?`<div class="g">${k.map(f).join('')}</div>`:f(k)}).join('')}<button type="button" class="quiet" data-rm="${i}">Usuń grupę</button></div>`).join('')}
$('addd').onclick=()=>{rowsDraw([...rowsRead(),{}]);$('dos').lastElementChild.querySelector('input').focus()};
$('dos').onclick=e=>{const i=e.target.dataset.rm;if(i!=null){rowsDraw(rowsRead().filter((_,k)=>k!=i))}};
// Zdjęcie zawsze rysujemy od nowa na canvasie: znikają metadane (np. GPS) i zostaje zwykły JPEG
async function shot(g){
  const b=await createImageBitmap(g.src);let[x,y,w,h]=[0,0,1,1];
  if(g.box){const p=.04;x=Math.max(0,g.box[0]-p);y=Math.max(0,g.box[1]-p);w=Math.min(1,g.box[0]+g.box[2]+p)-x;h=Math.min(1,g.box[1]+g.box[3]+p)-y}
  const W=w*b.width,H=h*b.height,k=Math.min(1,1200/Math.max(W,H)),c=document.createElement('canvas'),t=g.rot%2,X=c.getContext('2d');
  c.width=Math.round((t?H:W)*k);c.height=Math.round((t?W:H)*k);X.fillStyle='#fff';X.fillRect(0,0,c.width,c.height);X.translate(c.width/2,c.height/2);X.rotate(g.rot*Math.PI/2);
  X.drawImage(b,x*b.width,y*b.height,W,H,-W*k/2,-H*k/2,W*k,H*k);b.close();
  return new Promise((ok,no)=>c.toBlob(o=>o?ok(o):no({code:'image_rejected'}),'image/jpeg',.85));
}
async function setImg(src,box=null,rot=0){const me=cur,g={src,box,rot};g.out=await shot(g);if(cur!==me)return;if(me.img)URL.revokeObjectURL(me.img.url);g.url=URL.createObjectURL(g.out);me.img=g;prev()}
function prev(){const g=cur.img,has=g||okId(cur.photo);$('pv').style.setProperty('--c',CATS.Inne);$('pv').innerHTML=g?`<img src="${g.url}" alt="Podgląd zdjęcia">`:pic(cur,'Zdjęcie opakowania');hyd($('pv'));
  $('picL').textContent=has?'Zmień zdjęcie':'Dodaj zdjęcie';$('rot').hidden=!g;$('uncrop').hidden=!g?.box;$('nopic').hidden=!has}
$('pic').onchange=()=>{const f=$('pic').files[0];$('pic').value='';if(f)setImg(f).catch(()=>say('Tego zdjęcia nie da się użyć. Zrób nowe.','bad'))};
$('rot').onclick=()=>setImg(cur.img.src,cur.img.box,cur.img.rot+1);$('uncrop').onclick=()=>setImg(cur.img.src,null,cur.img.rot);
$('nopic').onclick=()=>{if(cur.img)URL.revokeObjectURL(cur.img.url);cur.img=null;cur.photo='';prev()};
// Zdjęcia po usuniętych wpisach kasujemy dopiero, gdy minie czas na „Cofnij”
const bag=v=>{try{if(v)localStorage.setItem('apt-bin',JSON.stringify(v));return JSON.parse(localStorage.getItem('apt-bin'))||[]}catch{return v||[]}};
function bin(id){if(!okId(id))return;bag([...bag(),id]);setTimeout(sweep,11000)}
async function sweep(){if(!ready)return;for(const id of bag()){if(!meds.some(m=>m.photo===id))try{await as.delete(id)}catch{continue}bag(bag().filter(x=>x!==id))}}
function say(t,c=''){$('st').textContent=t;$('st').className='note '+c;$('st').hidden=!t;if(c!=='spin')porShow()}
function chk(){const v=vals(),me={...v,id:cur?.id,atc:cur?.atc,kind:cur?.kind},a=dups(me),nt=nutTxt(me),same=meds.filter(m=>m.id!==cur?.id&&v.name&&norm(m.name)===norm(v.name)&&norm(m.strength)===norm(v.strength));
  $('dup').textContent=same.length?(isSup()?'Ten suplement':'Ten lek')+' jest już w apteczce. Możesz dodać drugie opakowanie z osobnym terminem.':a.length?'Ta sama substancja czynna co: '+a.join(', ')+'.':nt;$('dup').hidden=!$('dup').textContent}
F.oninput=e=>{if(e.target.name==='name'){cur.src=[];cur.pol=cur.eans=null;cur.atc=cur.rp=cur.leaf='';if(!isSup())cur.gtin='';leafUi();suggest()}if(['name','strength','substance'].includes(e.target.name))chk();if(e.target.name==='full')porShow()};
// Nazwa spoza podpowiedzi: po wyjściu z pola poproś o porcję, o ile nic się właśnie nie pobiera
el('name').addEventListener('change',()=>{const me=cur;setTimeout(()=>{if(cur===me&&!$('st').className.includes('spin'))porShow()},400)});
$('e').onclose=()=>{aiC?.abort();ls(DR,null);if(cur?.img)URL.revokeObjectURL(cur.img.url);cur=null};
F.querySelector('[data-x]').onclick=()=>$('e').close();
// ---- Rejestr Produktów Leczniczych: plik lokalny, wyszukiwanie na urządzeniu
const BASE='https://rejestrymedyczne.ezdrowie.gov.pl/api/rpl/medicinal-products/';
// W aplikacji na iPhone'a (ios/) pliki i ulotki podaje część natywna pod adresem apteczka://app/
const IOSAPP=location.protocol==='apteczka:',WORKER=IOSAPP?'apteczka://app/':'https://domowa-apteczka.artursykut.workers.dev/',WH=location.origin+'/'===WORKER?{'x-apteczka':'1'}:{},emaId=x=>/^ema:([a-z0-9-]{1,120})$/.exec(x||'')?.[1]||'';
const leaf=x=>/^\d+\/[A-Za-z_\/-]+$/.test(x||'')?BASE+x:emaId(x)?`https://www.ema.europa.eu/pl/documents/product-information/${emaId(x)}-epar-product-information_pl.pdf`:'';
// Nazwy suplementów zgłoszonych do GIS (dane.gov.pl, CC0). Pobierane dopiero w trybie „Suplement”.
let supP=null;
const sup=()=>supP??=fetch('data/suplementy.txt').then(r=>{if(!r.ok)throw 0;return r.text()}).then(t=>{const n=t.split('\n').filter(Boolean);return{n,k:n.map(norm)}}).catch(e=>{supP=null;throw e});
// Suplementy z opisem na stronie producenta (Polpharma): [nazwa, kod kreskowy, adres]
let spP=null;
const sp=()=>spP??=fetch('data/suplementy-pol.json').then(r=>{if(!r.ok)throw 0;return r.json()}).catch(()=>{spP=null;return[]});
let regP=null;
const reg=()=>regP??=fetch('data/leki.json').then(r=>{if(!r.ok)throw 0;return r.json()}).then(d=>{const g=new Map();for(const x of d.items){x.k=norm(x[0]);for(const p of x[7])if(!g.has(p[0]))g.set(p[0],[x,p])}
  if(/^\d{4}-\d\d-\d\d$/.test(d.date))$('asof').textContent=', stan na '+d.date.split('-').reverse().join('.');return{items:d.items,g}}).catch(e=>{regP=null;throw e});
// Kategoria i ogólna grupa leku wynikają z kodu ATC. To opis grupy, nie wskazania z ulotki.
const ATC={A01:'stosowane w jamie ustnej',A02:'na zgagę, refluks i nadkwaśność',A03:'na zaburzenia czynności przewodu pokarmowego',A04:'przeciw nudnościom i wymiotom',A05:'stosowane w chorobach dróg żółciowych i wątroby',A06:'na zaparcia',A07:'przeciwbiegunkowe i jelitowe',A09:'wspomagające trawienie',A10:'stosowane w cukrzycy',A11:'witaminy',A12:'składniki mineralne',B01:'przeciwzakrzepowe',B02:'przeciwkrwotoczne',B03:'stosowane w niedokrwistości',C01:'stosowane w chorobach serca',C02:'na nadciśnienie',C03:'moczopędne',C05:'na żylaki, hemoroidy i ochronę naczyń',C07:'beta-adrenolityki (serce i ciśnienie)',C08:'antagoniści wapnia (serce i ciśnienie)',C09:'na nadciśnienie (układ renina-angiotensyna)',C10:'zmniejszające stężenie lipidów, np. cholesterolu',D01:'przeciwgrzybicze na skórę',D02:'ochronne i zmiękczające na skórę',D03:'na rany i owrzodzenia',D04:'przeciwświądowe na skórę',D06:'przeciwbakteryjne na skórę',D07:'kortykosteroidy na skórę',D08:'odkażające',D10:'przeciwtrądzikowe',G01:'ginekologiczne przeciwzakaźne',G03:'hormony płciowe',G04:'urologiczne',H02:'kortykosteroidy',H03:'stosowane w chorobach tarczycy',J01:'przeciwbakteryjne (antybiotyki)',J02:'przeciwgrzybicze',J05:'przeciwwirusowe',J07:'szczepionki',M01:'przeciwzapalne i przeciwreumatyczne',M02:'na bóle mięśni i stawów, miejscowo',M03:'zmniejszające napięcie mięśni',M04:'przeciw dnie moczanowej',M05:'stosowane w chorobach kości',N01:'znieczulające',N02:'przeciwbólowe',N03:'przeciwpadaczkowe',N04:'na chorobę Parkinsona',N05:'psycholeptyczne (uspokajające, nasenne, przeciwpsychotyczne)',N06:'psychoanaleptyczne, np. przeciwdepresyjne',N07:'inne działające na układ nerwowy',P01:'przeciwpierwotniakowe',P02:'przeciwrobacze',P03:'przeciw pasożytom zewnętrznym',R01:'do nosa',R02:'na gardło',R03:'na choroby obturacyjne dróg oddechowych, np. astmę',R05:'na kaszel i przeziębienie',R06:'przeciwhistaminowe (przeciwalergiczne)',S01:'do oczu',S02:'do uszu',S03:'do oczu i uszu'};
const grp=a=>/^N02BE/.test(a)?'przeciwbólowe i przeciwgorączkowe':ATC[a.slice(0,3)]||'';
const catOf=a=>/^(N02|M0[12])/.test(a)?'Ból i gorączka':/^R0[125]/.test(a)?'Przeziębienie i gardło':/^R06/.test(a)?'Alergia':/^A1[12]/.test(a)?'Witaminy i suplementy':/^A0/.test(a)?'Żołądek i jelita':/^D/.test(a)?'Skóra i rany':/^(C|B01)/.test(a)?'Serce i ciśnienie':/^J01/.test(a)?'Antybiotyki':/^S0/.test(a)?'Oczy i uszy':'Inne';
function fill(x,p){
  el('name').value=x[0];el('strength').value=x[1];el('form').value=x[2].toLowerCase();el('substance').value=x[3];el('cat').value=catOf(x[4]);
  const g=grp(x[4]);if(!el('use').value||/^Grupa leków: /.test(el('use').value))el('use').value=g?'Grupa leków: '+g+'.':'';
  Object.assign(cur,{pol:x[8]||[],eans:x[7].map(q=>q[0].slice(-13)),atc:x[4],leaf:x[5],gtin:p?.[0]||'',rp:p?.[1]||''});
  if(p){const m=/^(\d+) (tabl|kaps|sasz|amp|plast|czop)/.exec(p[2])||/^1 \S+ ?(\d+(?:[.,]\d+)?) (ml|g)\b/.exec(p[2]);if(m){el('qty').value=m[1].replace('.',',');el('unit').value=m[2]+(/ml|^g$/.test(m[2])?'':'.')}}
  $('hits').hidden=true;leafUi();chk();
}
const srcs=a=>(Array.isArray(a)?a:[]).filter(x=>/^https?:\/\//.test(x?.url||'')&&URL.canParse(x.url)).slice(0,5);
function leafUi(){$('cl').hidden=!AI.hasKey();const u=leaf(cur?.leaf);$('leafg').hidden=!u;$('getl').hidden=!isSup()&&!emaId(cur?.leaf)&&!cur?.pol?.length;$('getl').textContent=isSup()?'Pobierz porcję z internetu':'Pobierz dawkowanie z ulotki';if(u)$('leafa').href=u;else $('leafa').removeAttribute('href')}
let sT,hit=[];
function suggest(){clearTimeout(sT);sT=setTimeout(async()=>{
  const q=norm(el('name').value);if(q.length<3)return $('hits').hidden=true;
  if(isSup()){const P=await sp();let r;try{r=await sup()}catch{r={n:[],k:[]}}if(!isSup()||norm(el('name').value)!==q)return;
    const w=q.split(/\s+/),A=[],B=[],D=P.filter(x=>{const k=norm(x[0]);return w.every(y=>k.includes(y))}).slice(0,12).map(x=>({sp:x}));for(let i=0;i<r.k.length&&A.length<30;i++){const k=r.k[i];if(k.startsWith(q))A.push(r.n[i]);else if(B.length<30&&w.every(y=>k.includes(y)))B.push(r.n[i])}
    hit=[...D,...A,...B].slice(0,30);$('hits').innerHTML=hit.map((x,i)=>`<button type="button" data-i="${i}"><b>${esc(x.sp?x.sp[0]:x)}</b>${x.sp?'<small>z porcją ze strony producenta</small>':''}</button>`).join('');return $('hits').hidden=!hit.length}
  let r;try{r=await reg()}catch{return $('hits').hidden=true}if(!cur||norm(el('name').value)!==q)return;
  const w=q.split(/\s+/);hit=r.items.filter(x=>x.k.startsWith(q));if(hit.length<30)hit=[...hit,...r.items.filter(x=>!x.k.startsWith(q)&&w.every(y=>x.k.includes(y)||norm(x[1]).includes(y)))];hit=hit.slice(0,30);
  $('hits').innerHTML=hit.map((x,i)=>`<button type="button" data-i="${i}"><b>${esc(x[0])}</b><small>${esc([x[1],x[2].toLowerCase(),x[6]].filter(Boolean).join(', '))}</small></button>`).join('');$('hits').hidden=!hit.length},180)}
$('hits').onclick=e=>{const b=e.target.closest('[data-i]');if(!b)return;const x=hit[b.dataset.i];if(x.sp)return supLeaf(x.sp,'Wybrano: '+x.sp[0].replace(/\.$/,'')+'.');if(typeof x==='string'){el('name').value=x;$('hits').hidden=true;chk();supFind('Nazwa z rejestru GIS.')}else{fill(x);autoLeaf('Dane z rejestru. Porównaj moc i postać z opakowaniem.')}};
async function hyd(root){for(const i of root.querySelectorAll('img[data-ph]')){const u=await blobUrl(i.dataset.ph).catch(()=>'');if(u)i.src=u;else if(i.parentNode)i.parentNode.innerHTML=BOX}}

// ---- Skaner kodów, w całości na urządzeniu
function gs1(t){ // DataMatrix GS1: 01 GTIN, 17 termin RRMMDD, 10 seria, 21 numer seryjny (pomijany)
  t=t.replace(/^\](d2|C1|Q3|e0)/,'').replace(/^[\x1d\u241d]/,'');const o={};let i=0;const end=k=>{const j=t.slice(k).search(/[\x1d\u241d]/);return j<0?t.length:k+j};
  while(i<t.length){const a=t.slice(i,i+2);if(/[\x1d\u241d]/.test(t[i])){i++;continue}
    if(a==='01'){o.gtin=t.slice(i+2,i+16);i+=16}else if(a==='17'||a==='11'||a==='15'){if(a==='17')o.exp=t.slice(i+2,i+8);i+=8}
    else if(a==='10'||a==='21'||/^7[01]/.test(a))i=end(i+2)+1;else break}
  if(!/^\d{14}$/.test(o.gtin||''))return null;const m=/^(\d\d)(\d\d)(\d\d)$/.exec(o.exp||'');
  return{gtin:o.gtin,exp:m?okExp(`20${m[1]}-${m[2]}${m[3]==='00'?'':'-'+m[3]}`):''};
}
const okCheck=g=>{let s=0;for(let i=0;i<13;i++)s+=+g[i]*(i%2?1:3);return(10-s%10)%10===+g[13]};
function parse(r){let o=null;if(r.format==='QRCode')return/^APTECZKA:/.test(r.text)?{link:r.text}:null;if(r.format==='DataMatrix')o=gs1(r.text);else if(/^\d{13}$/.test(r.text))o={gtin:'0'+r.text,exp:''};return o&&okCheck(o.gtin)?o:null}
let pair=null; // skanowanie kodu z drugiego urządzenia zamiast kodu leku
const dec=async(img,hard)=>{const Z=window.ZXingWASM;Z.prepareZXingModule({overrides:{locateFile:f=>'vendor/'+f}});
  const a=(await Z.readBarcodes(img,{formats:pair?['QRCode']:['DataMatrix','EAN13'],tryHarder:!!hard,textMode:'Plain',maxNumberOfSymbols:4})).filter(r=>r.isValid!==false).map(parse).filter(Boolean);return a.find(x=>x.exp)||a[0]||null};
let cam=null,camN=0;
const camStop=()=>{camN++;cam?.getTracks().forEach(t=>t.stop());cam=null;$('vid').srcObject=null};
$('v').onclose=()=>{camStop();pair=null};$('vx').onclick=()=>$('v').close();
const VM=$('vm').textContent;
async function openCam(){
  $('vh').textContent=pair?'Połącz urządzenia':'Skanuj kod';$('vm').textContent=pair?'Pokaż kod QR z drugiego urządzenia.':VM;$('v').showModal();const n=++camN;reg().catch(()=>{});
  try{const s=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080}}});if(n!==camN)return s.getTracks().forEach(t=>t.stop());cam=s;$('vid').srcObject=s;await $('vid').play()}
  catch(e){if(n===camN)$('vm').textContent=e?.name==='NotAllowedError'?'Brak zgody na aparat. Włącz ją w ustawieniach przeglądarki albo wybierz zdjęcie kodu.':'Aparat jest niedostępny. Wybierz zdjęcie kodu.';return}
  const c=document.createElement('canvas'),X=c.getContext('2d',{willReadFrequently:true});let first=null,t0=0;
  while(n===camN){const v=$('vid');let r=null;
    if(v.videoWidth){const k=Math.min(1,1280/Math.max(v.videoWidth,v.videoHeight));c.width=v.videoWidth*k;c.height=v.videoHeight*k;X.drawImage(v,0,0,c.width,c.height);
      try{r=await dec(X.getImageData(0,0,c.width,c.height))}catch(e){console.error(e);$('vm').textContent='Czytnik kodów się nie wczytał. Odśwież stronę.';return}}
    if(n!==camN)return;
    if(r?.link&&pair){const f=pair;$('v').close();return f(r.link)}
    if(r&&!first){first=r;t0=Date.now()}else if(r?.exp)first=r;
    if(first&&(first.exp||Date.now()-t0>1000)){$('v').close();return found(first)} // chwila na kod z terminem
    await new Promise(z=>setTimeout(z,120))}
}
async function found(r){
  openForm({});const me=cur;if(r.exp)setExp(r.exp);let h;say('Szukam w rejestrze…','spin');
  try{h=(await reg()).g.get(r.gtin)}catch{if(cur===me)say('Nie udało się wczytać listy leków. Połącz się z internetem albo wpisz dane ręcznie.','bad');return}
  if(cur!==me)return;const e=r.exp?' Termin odczytany z kodu.':' Ten kod nie zawiera terminu, wybierz go poniżej.';
  if(!h){
    const P=(await sp()).find(x=>'0'+x[1]===r.gtin);if(cur!==me)return;
    const o=meds.find(m=>m.gtin===r.gtin&&m.kind==='sup');
    if(o){openForm({...o,id:null,photo:'',expiry:r.exp||'',opened:'',qty:'',own:''});return say('To kolejne opakowanie: '+o.name+'. Przepisano opis z poprzedniego.'+e)}
    me.gtin=r.gtin;setKind('sup');if(P)return supLeaf(P,'Rozpoznano: '+P[0].replace(/\.$/,'')+'.'+e);
    return say('Tego kodu nie ma w rejestrze leków, więc to raczej suplement, kosmetyk lub wyrób medyczny. '+SUPH+(AI.hasKey()?' Możesz też wpisać nazwę i stuknąć „Uzupełnij z Claude”.':'')+e)}
  fill(...h);autoLeaf('Rozpoznano: '+h[0][0]+'. Porównaj moc i postać z opakowaniem.'+e);
}
$('scan').onclick=()=>{pair=null;openCam()};
$('vf').onchange=async()=>{const f=$('vf').files[0];$('vf').value='';if(!f)return;$('vm').textContent='Szukam kodu na zdjęciu…';try{const r=await dec(f,true);if(r?.link&&pair){const g=pair;$('v').close();return g(r.link)}if(r){$('v').close();return found(r)}}catch(e){console.error(e)}$('vm').textContent='Nie widzę kodu na tym zdjęciu. Zrób je z bliska, ostro i bez odblasków.'};

// ---- Ulotka PDF: tekst czytany na urządzeniu, przepisywany dosłownie
async function pdfText(f){
  const P=await import('./vendor/pdf.min.mjs');P.GlobalWorkerOptions.workerSrc='vendor/pdf.worker.min.mjs';
  const T=P.getDocument({data:new Uint8Array(await f.arrayBuffer()),isEvalSupported:false,disableFontFace:true}),d=await T.promise;let s='';
  try{for(let i=1;i<=Math.min(d.numPages,600);i++){const g=await d.getPage(i),c=await g.getTextContent();let t='';for(const x of c.items)t+=x.str+(x.hasEOL?'\n':'');g.cleanup();s+=t.replace(/\s*\n\s*\d{1,3}\s*$/,'')+'\n'}}finally{T.destroy()}
  return s.replace(/[ \t\u00a0]+/g,' ').replace(/ ?\n ?/g,'\n');
}
// Zwraca '' po sukcesie albo opis problemu. Nie nadpisuje tego, co wpisał użytkownik.
async function useLeaf(blob,me){const s=await pdfText(blob);return cur===me?useText(s):''}
let odd=false; // moc w nagłówku ulotki inna niż w formularzu
function useText(s){
  const nm=norm(el('name').value).split(/[\s,]+/)[0];
  if(nm&&!norm(s).includes(nm))return'W ulotce nie ma nazwy „'+el('name').value+'”. Sprawdź, czy to właściwy plik.';
  const k=pick(s,{name:el('name').value,strength:el('strength').value,form:el('form').value});if(k.error)return k.error;odd=!!k.odd;
  const p=leaflet(k.text);if(!p.full)return'Nie znalazłem w ulotce rozdziału o dawkowaniu. Może to być skan. Przepisz dawkowanie ręcznie.';
  el('full').value=p.full.slice(0,20000);if(p.use&&(!el('use').value||/^Grupa leków: /.test(el('use').value)))el('use').value=p.use.slice(0,1500);
  if(p.warn&&!el('warn').value)el('warn').value=p.warn.slice(0,4000);if(p.store&&!el('store').value)el('store').value=p.store.slice(0,300);
  return'';
}
const READY=()=>'Przepisano dawkowanie z ulotki. '+(odd?'Uwaga: w ulotce podano inną moc niż w formularzu. Sprawdź, czy to właściwy lek.':'Porównaj je z ulotką z opakowania.');
$('pdf').onchange=async()=>{const f=$('pdf').files[0],me=cur;$('pdf').value='';if(!f||!me)return;$('e').scrollTop=0;
  if(f.size>2e7)return say('Ten plik jest za duży na ulotkę.','bad');say('Czytam ulotkę…','spin');
  try{const e=await useLeaf(f,me);if(cur===me)say(e||READY(),e?'bad':'')}catch(e){console.error(e);if(cur===me)say('Nie udało się odczytać tego pliku PDF. Przepisz dawkowanie ręcznie.','bad')}};
$('getl').onclick=()=>{$('e').scrollTop=0;if(isSup())return supFind('',true);if(el('full').value)return say('Dawkowanie z ulotki jest już wpisane. Aby pobrać je ponownie, wyczyść pole „Dawkowanie z ulotki”.');autoLeaf('',false)};
// ---- Zdjęcie papierowej ulotki: rozpoznawanie tekstu na urządzeniu (Tesseract), zdjęcie nie jest zapisywane
let ocrP=null,ocrT;
const ocr=()=>ocrP??=(async()=>{const V=new URL('vendor/ocr/',location.href).href;
  if(!window.Tesseract)await new Promise((ok,no)=>{const x=document.createElement('script');x.src=V+'tesseract.min.js';x.onload=ok;x.onerror=()=>{x.remove();no(Error('net'))};document.head.append(x)});
  return Tesseract.createWorker('pol',1,{workerPath:V+'worker.min.js',corePath:V+'tesseract-core-simd-lstm.wasm.js',langPath:V.slice(0,-1),workerBlobURL:false,cacheMethod:'none',errorHandler:e=>console.error(e)})})().catch(e=>{ocrP=null;throw e});
async function gray(f){const b=await createImageBitmap(f),k=Math.min(2,2600/Math.max(b.width,b.height)),c=document.createElement('canvas');c.width=b.width*k;c.height=b.height*k;const X=c.getContext('2d');X.filter='grayscale(1)';X.drawImage(b,0,0,c.width,c.height);b.close();return c}
const DOUBT='(?)',OCRN='Odczytane ze zdjęcia. Sprawdź każdą liczbę z ulotką.',OCRE='Odczytane ze zdjęcia. Sprawdź każdą liczbę z etykietą.';
$('lph').onchange=async()=>{const fs=[...$('lph').files].slice(0,4),me=cur;$('lph').value='';if(!fs.length||!me)return;$('e').scrollTop=0;clearTimeout(ocrT);
  try{say('Przygotowuję czytnik tekstu. Za pierwszym razem pobiera ok. 7 MB…','spin');const w=await ocr();let t='',conf=0;
    for(const[i,f]of fs.entries()){if(cur!==me)return;say('Czytam zdjęcie '+(i+1)+' z '+fs.length+'…','spin');
      const{data}=await w.recognize(await gray(f),{rotateAuto:true},{text:true,blocks:true});conf+=data.confidence/fs.length;
      for(const b of data.blocks||[])for(const p of b.paragraphs){for(const l of p.lines)t+=l.words.map(x=>x.text+(/\d/.test(x.text)&&x.confidence<85?DOUBT:'')).join(' ')+'\n'}}
    if(cur!==me)return;t=t.replace(/ +/g,' ').trim();
    if(conf<55||t.replace(/[^\p{L}]/gu,'').length<40)return say('Tekst na zdjęciu jest nieczytelny. Zrób je z bliska, prosto z góry i w dobrym świetle, obejmując jedną kolumnę.','bad');
    if(isSup()){const L=label(t),put=(k,x,n)=>{if(x&&!el(k).value){el(k).value=x.slice(0,n);return 1}return 0};
      const old=el('full').value.replace(OCRE,'').trim(),x=L.full||(old||L.sub||L.warn||L.store?'':flow(t));if(x&&!old.includes(x))el('full').value=(OCRE+'\n'+(old?old+'\n':'')+x).slice(0,20000);
      put('substance',L.sub,1500);put('warn',L.warn,4000);put('store',L.store,300);chk();
      const all=[el('full').value,el('substance').value,el('warn').value].join(' ');
      return say((L.full?'Przepisano porcję i opis z etykiety.':old?'Dodano tekst z etykiety.':'Na zdjęciu nie widać zalecanej porcji. Sfotografuj też tę część etykiety albo wpisz ją ręcznie.')+' Odczyt może pomylić cyfry: porównaj je z opakowaniem.'+(all.includes(DOUBT)?' Niepewne liczby mają znak (?).':''),'bad')}
    const a=/^.{0,3}3[.,]\s*Jak\b.*$/im.exec(t);if(a)t=t.slice(a.index+a[0].length);const z=/^.{0,3}4[.,]\s*Mo[żz]liwe/im.exec(t);if(z)t=t.slice(0,z.index);
    const old=el('full').value.replace(OCRN,'').trim();el('full').value=(OCRN+'\n'+(old?old+'\n':'')+flow(t)).slice(0,20000);
    say('Przepisano tekst ze zdjęcia. Odczyt może pomylić cyfry: porównaj każdą dawkę z ulotką.'+(t.includes(DOUBT)?' Niepewne liczby mają znak (?).':''),'bad');
  }catch(e){console.error(e);if(cur===me)say(e?.message==='net'||!navigator.onLine?'Czytnik tekstu nie został jeszcze pobrany. Połącz się z internetem i spróbuj ponownie.':'Nie udało się odczytać zdjęcia. Spróbuj ponownie albo wpisz dawkowanie ręcznie.','bad')}
  finally{ocrT=setTimeout(()=>{ocrP?.then(w=>w.terminate()).catch(()=>{});ocrP=null},120000)}};
// ---- Claude (opcjonalnie, klucz użytkownika)
let aiC=null;
async function aiLook(msg,force){
  const me=cur;if(!el('name').value.trim())return say('Najpierw wpisz nazwę leku.','bad');
  if(!navigator.onLine)return say(msg+' Brak internetu, więc Claude nie zbierze teraz dawkowania.','bad');
  aiC?.abort();const c=aiC=new AbortController(),v=vals(),key=v.name+'|'+v.strength;$('cl').disabled=true;$('e').scrollTop=0;say(msg+' Claude szuka dawkowania. Może to potrwać ok. minuty…','spin');
  try{const o=await AI.lookup({kind:me.kind,name:v.name,strength:v.strength,form:v.form,substance:v.substance,leaf:leaf(me.leaf)},c.signal);
    if(cur!==me)return;if(el('name').value.trim()+'|'+el('strength').value.trim()!==key)return say('Nazwa lub moc zmieniła się w trakcie szukania. Uruchom je ponownie.','bad');
    const d=rowsOf(o.dos);if(d.length&&(force||!vals().dos.length))rowsDraw(d);
    if(o.use&&(force||!el('use').value||/^Grupa leków: /.test(el('use').value)))el('use').value=clean(o.use);
    for(const k of['warn','store','substance'])if(o[k]&&!el(k).value)el(k).value=clean(o[k]);
    me.src=srcs(o.sources);chk();say(msg+' Claude zebrał dane z: '+[...new Set(me.src.map(x=>new URL(x.url).hostname.replace(/^www\./,'')))].join(', ')+'. Porównaj dawkowanie z ulotką z opakowania.');
  }catch(e){if(cur===me&&e)say(msg+' '+(typeof e==='string'?e:'Nie udało się zebrać danych. Spróbuj ponownie.'),'bad')}
  finally{if(aiC===c){aiC=null;$('cl').disabled=false}}
}
$('cl').onclick=()=>aiLook('',true);
// Telefon może zamknąć stronę w tle (np. gdy otwarty jest aparat), więc wypełniony formularz czeka na powrót
const DR='apt-draft',ls=(k,v)=>{try{if(v===undefined)return localStorage.getItem(k);v===null?localStorage.removeItem(k):localStorage.setItem(k,v)}catch{return null}};
document.addEventListener('visibilitychange',()=>{if(document.hidden&&cur&&$('e').open&&el('name').value.trim())ls(DR,JSON.stringify({t:Date.now(),id:cur.id,m:{...vals(),kind:cur.kind,photo:cur.photo,atc:cur.atc,rp:cur.rp,leaf:cur.leaf,gtin:cur.gtin,src:cur.src}}))});
function pasted(t){$('e').scrollTop=0;
  const old=el('full').value;const e=useText(t.slice(0,400000));if(e)el('full').value=old;else ls(DR,null);say(e||READY(),e?'bad':'')}
$('fullt').addEventListener('paste',e=>{const t=e.clipboardData?.getData('text')||'';if(t.length>1500&&leaflet(t).full){e.preventDefault();pasted(t)}});
// Ulotka prosto z rejestru: przeglądarka użytkownika łączy się tylko z tym jednym serwerem
const noCors=()=>{try{return Date.now()-localStorage.getItem('apt-nocors')<30*864e5}catch{return false}};
// Leki dopuszczone centralnie: ulotka z EMA przez własny Worker, który widzi tylko nazwę ulotki
async function emaLeaf(msg,PH,auto){
  const me=cur,id=me.leaf,same=()=>cur===me&&me.leaf===id;let why='';say(msg+' Pobieram ulotkę z Europejskiej Agencji Leków…','spin');
  try{const r=await fetch(WORKER+'ema/'+emaId(id),{credentials:'omit',referrerPolicy:'no-referrer',headers:WH,signal:AbortSignal.timeout(40000)});
    if(!r.ok)why=(await r.text()).slice(0,80);else{const b=await r.blob();if(!same())return;if(b.size>2e7||await b.slice(0,5).text()!=='%PDF-')why='to nie PDF';else{const e=await useLeaf(b,me);if(cur===me)say(msg+' '+(e||READY()),e?'bad':'');return}}
  }catch(e){console.error(e);why=e?.name==='TimeoutError'?'brak odpowiedzi':'brak połączenia'}
  if(!same())return;if(auto&&AI.hasKey())return aiLook(msg);
  say(msg+' Nie udało się pobrać ulotki z EMA. Stuknij „Otwórz ulotkę” i wczytaj zapisany PDF albo spróbuj później. ['+why+']','bad');
}
// Leki Polpharmy: ulotka ze strony producenta. Kod kreskowy z tej strony musi należeć do wybranego leku.
const PURL='https://polpharma.pl/produkty/',isPol=a=>srcs(a).length===1&&a[0].url.startsWith(PURL);
async function polLeaf(msg,auto){
  const me=cur,L=me.pol,same=()=>cur===me&&me.pol===L;say(msg+' Pobieram ulotkę ze strony producenta (Polpharma)…','spin');
  for(const x of L){
    try{const r=await fetch(WORKER+'polpharma/'+x,{credentials:'omit',referrerPolicy:'no-referrer',headers:WH,signal:AbortSignal.timeout(40000)});if(!same())return;
      if(!r.ok||!me.eans.includes(r.headers.get('x-ean')))continue;
      const b=await r.blob();if(!same())return;if(b.size>2e7||await b.slice(0,5).text()!=='%PDF-')continue;
      const e=await useLeaf(b,me);if(!same())return;if(e)continue;
      me.src=[{url:PURL+x}];return say(msg+' '+READY());
    }catch(e){console.error(e);if(!same())return;if(e?.name==='TypeError')break}
  }
  if(same()){me.pol=null;return autoLeaf(msg,auto)}
}
// Szuka porcji po samej nazwie. Pewne dopasowanie to nazwa identyczna bez wielkości opakowania, bo np. „Żuravit” i „Żuravit Forte” mają inne porcje.
const spCore=x=>norm(x).replace(/\s+x\s*\d.*$/,'').replace(/[^\p{L}\d]+/gu,' ').trim();
async function supFind(msg,ask){
  const me=cur,n=el('name').value.trim(),t=msg?msg+' ':'';if(!n){say('Najpierw wpisz nazwę suplementu.','bad');return el('name').focus()}
  if(ask&&el('full').value.trim())return say('Porcja jest już wpisana. Aby pobrać ją ponownie, wyczyść pole „Porcja i sposób użycia”.');
  const L=await sp();if(cur!==me||!isSup()||el('name').value.trim()!==n)return;const k=spCore(n),w=k.split(' '),same=L.filter(x=>x[0]===n||spCore(x[0])===k);
  if(same.length)return supLeaf(same.find(x=>'0'+x[1]===me.gtin)||same[0],'Znaleziono: '+same[0][0].replace(/\.$/,'')+'.');
  const near=L.filter(x=>{const c=' '+spCore(x[0])+' ';return w.every(y=>c.includes(' '+y))});
  if(near.length){clearTimeout(sT);hit=near.map(x=>({sp:x}));$('hits').innerHTML=hit.map((x,i)=>`<button type="button" data-i="${i}"><b>${esc(x.sp[0])}</b><small>z porcją ze strony producenta</small></button>`).join('');$('hits').hidden=false;return say(t+'Wybierz z listy pod nazwą dokładnie ten produkt, który masz, a porcja się pobierze.')}
  if(AI.hasKey())return aiLook(msg||'');
  say(t+'Tego producenta nie ma w bezpłatnych źródłach, więc porcji nie da się pobrać. Stuknij „Sfotografuj etykietę”, a aplikacja przepisze porcję, składniki i ostrzeżenia.','bad');
}
// Suplement Polpharmy: porcja, składniki, ostrzeżenia i przechowywanie ze strony producenta. Kod na stronie musi się zgadzać.
async function supLeaf([name,ean,slug],msg){
  const me=cur;let d,why='';clearTimeout(sT);el('name').value=name;$('hits').hidden=true;me.gtin='0'+ean;me.src=[];chk();$('e').scrollTop=0;say(msg+' Pobieram porcję ze strony producenta…','spin');
  const same=()=>cur===me&&isSup()&&el('name').value===name;
  try{const r=await fetch(WORKER+'polpharma/suplement/'+slug,{credentials:'omit',referrerPolicy:'no-referrer',headers:WH,signal:AbortSignal.timeout(40000)});
    if(!r.ok)why=(await r.text()).slice(0,80);else{d=await r.json();if(d?.ean!==ean||typeof d.porcja!=='string'||!d.porcja)why='opis innego produktu'}
  }catch(e){console.error(e);why=e?.name==='TimeoutError'?'brak odpowiedzi':'brak połączenia'}
  if(!same())return;if(why)return say(msg+' Nie udało się pobrać porcji. Stuknij „Sfotografuj etykietę” albo spróbuj później. ['+why+']','bad');
  for(const[k,x,n]of[['full',d.porcja,20000],['substance',d.sklad,1500],['warn',d.uwagi,4000],['store',d.przechowywanie,300]])if(typeof x==='string'&&x&&!el(k).value.trim())el(k).value=x.trim().slice(0,n);
  me.src=[{url:PURL+slug}];chk();say(msg+' Uzupełniono porcję, składniki i ostrzeżenia ze strony producenta. Porównaj porcję z etykietą.');
}
async function autoLeaf(msg,auto=true){
  const me=cur,u=IOSAPP?leaf(me?.leaf)?.replace(BASE,WORKER+'rejestr/'):leaf(me?.leaf),PH=' Stuknij „Sfotografuj dawkowanie z ulotki” i zrób zdjęcie punktu 3 ulotki z opakowania.';
  if(me?.pol?.length&&!el('full').value)return polLeaf(msg,auto);
  if(emaId(me?.leaf)&&!el('full').value)return emaLeaf(msg,PH,auto);
  if(auto&&AI.hasKey())return aiLook(msg);
  if(el('full').value)return say(msg);if(!u)return say(msg+PH);
  if(auto&&!IOSAPP&&noCors())return say(msg+PH);
  say(msg+' Pobieram dawkowanie z ulotki…','spin');let why='',lf=me.leaf,same=()=>cur===me&&me.leaf===lf;
  try{let r;try{r=await fetch(u,{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(20000)})}
    catch(e){if(e?.name!=='TypeError')throw e;
      // Odpowiedź bez zgody rejestru jest dla strony nieczytelna; ta próba mówi tylko, czy serwer odpowiada
      const up=await fetch(u,{mode:'no-cors',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(20000)}).then(()=>1,()=>0);
      if(up)try{localStorage.setItem('apt-nocors',String(Date.now()))}catch{}
      if(same())say(msg+(up?' Rejestr leków nie pozwala aplikacjom pobierać ulotek.':' Rejestr leków nie odpowiada.')+PH,'bad');return}
    if(!r.ok)why=IOSAPP?(await r.text()).slice(0,80):'HTTP '+r.status;else{const b=await r.blob();if(b.size>2e7||await b.slice(0,5).text()!=='%PDF-')why='to nie PDF';else{if(!same())return;const e=await useLeaf(b,me);if(cur===me)say(msg+' '+(e||READY()),e?'bad':'');return}}
  }catch(e){console.error(e);why=e?.name==='TimeoutError'?'brak odpowiedzi':'odczyt: '+String(e?.message||e?.name).slice(0,80)}
  if(same())say(msg+' Nie udało się odczytać ulotki z rejestru.'+PH+' [kod: '+why+']','bad');
}
$('hand').onclick=()=>openForm({});
F.onsubmit=async e=>{
  e.preventDefault();const v=vals(),me=cur;
  if(!v.name){say(isSup()?'Wpisz nazwę suplementu.':'Wpisz nazwę leku.','bad');$('e').scrollTop=0;return el('name').focus()}
  const part=[$('ey').value,$('em').value,$('ed').value].some(Boolean);
  if(part&&!okExp(v.expiry)){say('Termin ważności: wybierz istniejącą datę, co najmniej miesiąc i rok.','bad');$('e').scrollTop=0;return}
  if(!ready){say('Pamięć urządzenia nie jest jeszcze gotowa. Spróbuj za chwilę.','bad');$('e').scrollTop=0;return}
  if(!$('por').hidden){const b=porRead().find(o=>o.age&&!o.n&&!o.no);if(b){say(b.name+': wpisz, ile naraz, albo wyczyść wiek.','bad');b.g.scrollIntoView({block:'center'});return b.g.querySelector('[data-p=n]').focus()}
    const c=porRead().find(o=>!o.no&&o.n&&!o.u&&!WL.test(o.n));if(c){say(c.name+': wybierz jednostkę, np. ml lub tabl.','bad');c.g.scrollIntoView({block:'center'});return c.g.querySelector('[data-p=u]').focus()}}
  $('save').disabled=true;v.qty=fnum(v.qty);
  let photo=me.photo,up='';const was=meds.find(m=>m.id===me.id)?.photo;
  if(me.img)try{say('Zapisuję zdjęcie…','spin');up=photo=(await as.upload(me.img.out)).id}catch(x){$('save').disabled=false;$('e').scrollTop=0;return say(x?.name==='QuotaExceededError'?dbErr(x):'Nie udało się zapisać zdjęcia. Spróbuj ponownie albo usuń je z formularza. [kod: '+(x?.name||'?')+']','bad')}
  const doc={...v,kind:me.kind,photo,adult:'',child:'',atc:me.atc,rp:me.rp,leaf:me.leaf,gtin:me.gtin,src:me.src,updated:new Date().toISOString()};
  try{await(me.id?db.doc('meds/'+me.id).update(doc):db.collection('meds').doc().set(doc));if(was&&was!==photo)bin(was);if(cur===me)$('e').close();toast('Zapisano: '+v.name)}
  catch(x){if(up)as.delete(up).catch(()=>{});if(cur===me){say(dbErr(x),'bad');$('e').scrollTop=0}else toast(dbErr(x))}
  $('save').disabled=false;
};
$('q').oninput=draw;
$('tools').onclick=e=>{const f=e.target.closest('[data-f]');if(f){filt=f.dataset.f;draw()}};
$('csv').onclick=()=>{const H=[['kind','Rodzaj'],['name','Nazwa'],['strength','Moc'],['form','Postać'],['substance','Substancja'],['cat','Kategoria'],['use','Przeznaczenie'],['dos','Dawkowanie'],['own','Notatka'],['warn','Ostrzeżenia'],['expiry','Termin'],['opened','Otwarto'],['openDays','Dni po otwarciu'],['qty','Ilość'],['unit','Jednostka'],['place','Miejsce']];
  const c=s=>{s=String(s??'');if(/^[=+\-@]/.test(s))s="'"+s;return'"'+s.replace(/"/g,'""')+'"'};
  save('apteczka.csv','\ufeff'+[H.map(h=>c(h[1])),...meds.map(m=>H.map(h=>c(h[0]==='dos'?dosTxt(m):h[0]==='kind'?(m.kind==='sup'?'suplement':'lek'):m[h[0]])))].map(r=>r.join(';')).join('\r\n'),'text/csv')};
async function save(name,data,type){
  const f=new File([data],name,{type});
  if(/iP(hone|ad|od)/.test(navigator.userAgent)&&navigator.canShare?.({files:[f]}))try{return await navigator.share({files:[f]})}catch(e){if(e.name==='AbortError')return}
  const a=document.createElement('a');a.href=URL.createObjectURL(f);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),6e4);
}
// ---- Kopia zapasowa i dane
const zm=z=>`<div class="zm"><b>${esc(z.v)}</b> <small>${esc(z.d)}</small><ul>${z.t.map(x=>`<li>${esc(x)}</li>`).join('')}</ul></div>`;
$('ver').textContent='Wersja '+WERSJA+(IOSAPP?' (iPhone)':'');
$('ver').onclick=()=>{$('more').click();$('wer').scrollIntoView()};
$('more').onclick=()=>{$('s').innerHTML=`<div class="top"><h2 id="sh">Ustawienia</h2><button class="quiet" data-x>Zamknij</button></div><div class="in">
<h2>Synchronizacja</h2><div id="syb" class="stack"></div><p id="sym" class="note" role="status" hidden></p>
<h2>Przypomnienia o terminach</h2><div id="prb" class="stack"></div><p id="prm" class="note" role="status" hidden></p>
<h2>Claude (opcjonalnie)</h2><p>Z własnym kluczem API Claude sam zbierze dawkowanie z internetu po rozpoznaniu leku. Płacisz za użycie na swoim koncie API. Wysyłane są tylko nazwa, moc, postać, substancja i adres ulotki.</p><div id="aik" style="display:grid;gap:10px"></div><p id="am" class="note" role="status" hidden></p>
<h2>Kopia zapasowa</h2><p>Kopia chroni przed utratą telefonu i pozwala przenieść spis na inny.</p>
<label class="f">Hasło do kopii (zalecane)<input id="pw" type="password" autocomplete="new-password"></label><p style="font-size:14px">Bez hasła plik będzie czytelny dla każdego. Zapomnianego hasła nie da się odzyskać.</p>
<div class="g"><button class="main" data-exp>Zapisz kopię</button><span style="display:flex"><input class="file" id="imp" type="file" accept="application/json,.json"><label for="imp" class="btn" style="flex:1">Wczytaj kopię</label></span></div>
<p id="sm" class="note" role="status" hidden></p><button data-wipe>Usuń wszystko z tego urządzenia</button>
<h2 id="wer">Wersja ${esc(WERSJA)}</h2>${ZMIANY.map((z,i)=>i===3?`<details><summary>Starsze wersje</summary>${ZMIANY.slice(3).map(zm).join('')}</details>`:i<3?zm(z):'').join('')}</div>`;
  const m=(t,c='')=>{$('sm').textContent=t;$('sm').className='note '+c;$('sm').hidden=false};
  const pm=(i,t,c='')=>{if($(i)){$(i).textContent=t;$(i).className='note '+c;$(i).hidden=!t}};syDraw();prDraw();
  const am=(t,c='')=>{$('am').textContent=t;$('am').className='note '+c;$('am').hidden=!t},aik=()=>{$('aik').innerHTML=AI.hasKey()?`<p><b>Klucz zapisany</b> (kończy się na ${esc(AI.keyEnd())})</p><label class="f">Model<select id="aim">${Object.entries(AI.MODELS).map(([k,t])=>`<option value="${k}"${k===AI.model()?' selected':''}>${t}</option>`).join('')}</select></label><button data-kdel>Usuń klucz</button>`:`<label class="f">Klucz API<input id="aikey" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="sk-ant-…"></label><button data-kadd>Sprawdź i zapisz klucz</button><p style="font-size:14px">Klucz utworzysz na <a href="https://platform.claude.com/settings/keys" target="_blank" rel="noopener noreferrer">platform.claude.com</a>. Najlepiej osobny, z niskim limitem wydatków. Zostaje na tym urządzeniu i nie trafia do kopii zapasowej, ale może go odczytać każdy, kto ma dostęp do odblokowanego telefonu.</p>`;if($('aim'))$('aim').onchange=()=>AI.setModel($('aim').value)};aik();
  $('imp').onchange=async()=>{const f=$('imp').files[0];$('imp').value='';if(!f)return;m('Wczytuję kopię…','spin');try{m('Wczytano leki: '+await restore(await f.text(),$('pw').value)+'.')}catch(e){m(typeof e==='string'?e:'Nie udało się wczytać kopii.','bad')}};
  $('s').onclick=async e=>{const b=e.target.closest('button');if(!b)return;const k=b.dataset;
    if('x' in k)$('s').close();
    else if('syon' in k){b.disabled=true;pm('sym','Tworzę skrytkę…','spin');try{await SY.enable();pm('sym','');await syCode()}catch(e){b.disabled=false;pm('sym',e?.t||'Nie udało się włączyć synchronizacji.','bad')}}
    else if('syjoin' in k)syDraw('join');
    else if('syback' in k)syDraw();
    else if('syscan' in k){pair=syJoin;openCam()}
    else if('sygo' in k)syJoin($('syc').value);
    else if('sycode' in k)$('syq')?syDraw():syCode();
    else if('sycopy' in k)try{await navigator.clipboard.writeText(SY.show(await SY.code()));b.textContent='Skopiowano'}catch{b.textContent='Zaznacz i skopiuj ręcznie'}
    else if('synow' in k)SY.sync();
    else if('syoff' in k){if(!k.syoff){k.syoff='1';b.textContent='Na pewno? Leki zostaną na tym urządzeniu';return}await SY.off()}
    else if('sydel' in k){if(!k.sydel){k.sydel='1';b.textContent='Na pewno? Synchronizacja skończy się na wszystkich';return}b.disabled=true;try{await SY.off(true);pm('sym','Usunięto dane z serwera. Leki zostały na urządzeniach.')}catch(e){b.disabled=false;pm('sym',e?.t||'Nie udało się usunąć danych.','bad')}}
    else if('pron' in k){b.disabled=true;pm('prm','Włączam przypomnienia…','spin');try{await PR.enable(terms(),+$('prd').value);prDraw();pm('prm',PR.dates(terms(),PR.days()).length?'Przypomnienia są włączone.':'Przypomnienia są włączone. Dodaj terminy ważności do leków, bo na razie nie ma o czym przypominać.')}catch(e){b.disabled=false;pm('prm',typeof e==='string'?e:'Nie udało się włączyć przypomnień.','bad')}}
    else if('proff' in k){await PR.disable();prDraw();pm('prm','Przypomnienia są wyłączone.')}
    else if('kadd' in k){b.disabled=true;am('Sprawdzam klucz…','spin');try{await AI.saveKey($('aikey').value);aik();am('Klucz działa. Claude będzie zbierać dawkowanie po rozpoznaniu leku.')}catch(e){am(typeof e==='string'?e:'Nie udało się sprawdzić klucza.','bad');b.disabled=false}}
    else if('kdel' in k){AI.dropKey();aik();am('Usunięto klucz z tego urządzenia. Aby go całkiem unieważnić, usuń go też na platform.claude.com.')}
    else if('exp' in k){b.disabled=true;m('Przygotowuję kopię…','spin');try{const d=new Date();await save(`apteczka-${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}.json`,await dump($('pw').value),'application/json');m($('pw').value?'Kopia zaszyfrowana hasłem jest gotowa.':'Kopia jest gotowa. Nie jest zaszyfrowana, więc przechowuj ją w bezpiecznym miejscu.')}catch{m('Nie udało się zapisać kopii.','bad')}b.disabled=false}
    else if('wipe' in k){if(k.wipe!=='1'){k.wipe='1';b.textContent='Na pewno? Stuknij, aby usunąć bezpowrotnie';return}try{AI.dropKey();await SY.off();await PR.disable();await wipe();$('s').close();toast('Usunięto wszystkie dane')}catch{m('Nie udało się usunąć danych.','bad')}}};
  $('s').onclose=()=>{$('s').innerHTML=''};$('s').showModal()};

// ---- Synchronizacja i przypomnienia w Ustawieniach
const terms=()=>meds.map(due).filter(x=>x.t).map(x=>x.t);
const kiedy=t=>{const m=Math.round((Date.now()-t)/6e4);return!t?'jeszcze nie':m<1?'przed chwilą':m<60?m+' min temu':new Date(t).toLocaleString('pl-PL',{day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'})};
const syStan=()=>{const s=SY.state,e=$('syt');if(e){e.textContent=s.work?'Synchronizuję…':'Ostatnia synchronizacja: '+kiedy(s.at)+'.';e.className=s.work?'spin':''}
  if($('sym')&&(s.msg||$('sym').dataset.s)){$('sym').textContent=s.msg;$('sym').className='note '+(s.bad?'bad':'');$('sym').hidden=!s.msg;$('sym').dataset.s=s.msg?'1':''}};
function syDraw(k){const b=$('syb');if(!b)return;
  if(location.hostname.endsWith('.github.io')){b.innerHTML='<p>Działa tylko pod nowym adresem aplikacji.</p>';return}
  b.innerHTML=SY.state.on?`<p><b>Włączona.</b> <span id="syt"></span></p><button class="main" data-sycode>Dodaj urządzenie</button><button data-synow>Synchronizuj teraz</button><details><summary>Wyłącz synchronizację</summary><div class="stack"><p>Leki zostają na urządzeniu w obu przypadkach. Po zgubieniu telefonu wybierz drugą opcję, a potem włącz synchronizację od nowa: powstanie nowy kod.</p><button data-syoff>Odłącz tylko to urządzenie</button><button data-sydel>Usuń dane z serwera i wyłącz wszędzie</button></div></details>`
    :k==='join'?`<p>Na drugim urządzeniu otwórz Ustawienia → Synchronizacja → Dodaj urządzenie.</p><button class="main" data-syscan>Zeskanuj kod QR</button><label class="f">albo wpisz kod<input id="syc" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-…"></label><div class="g"><button data-sygo>Połącz</button><button class="quiet" data-syback>Wróć</button></div>`
    :`<p>Te same leki na kilku urządzeniach: iPhone, Android i komputer. Dane są szyfrowane, zanim opuszczą telefon, i serwer nie może ich odczytać.</p><button class="main" data-syon>Włącz synchronizację</button><button data-syjoin>Mam już kod z innego urządzenia</button>`;syStan()}
async function syCode(){syDraw();const c=await SY.code();if(!c||!$('syb'))return;const{default:Q}=await import('./vendor/qrcode.mjs'),q=Q(0,'M');q.addData('APTECZKA:'+c,'Byte');q.make();const n=q.getModuleCount();let d='';for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(q.isDark(y,x))d+=`M${x+4} ${y+4}h1v1h-1z`;
  if(!$('syb'))return;const e=document.createElement('div');e.id='syq';e.className='stack';e.innerHTML=`<svg viewBox="0 0 ${n+8} ${n+8}" role="img" aria-label="Kod QR do połączenia urządzenia" shape-rendering="crispEdges"><path d="M0 0h${n+8}v${n+8}H0z" fill="#fff"/><path d="${d}" fill="#000"/></svg><p>Na drugim urządzeniu otwórz tę aplikację: Ustawienia → Synchronizacja → „Mam już kod z innego urządzenia”. Zeskanuj kod QR albo wpisz:</p><p class="kod">${SY.show(c)}</p><button data-sycopy>Kopiuj kod</button><p><b>Zapisz kod w menedżerze haseł.</b> Bez niego i bez żadnego połączonego urządzenia danych nie da się odzyskać. Nie pokazuj go obcym: kto go ma, widzi Twoje leki.</p>`;
  $('syb').querySelector('[data-sycode]')?.after(e);$('syb').querySelector('[data-sycode]').textContent='Ukryj kod'}
async function syJoin(t){const m=(t,c='')=>{if($('sym')){$('sym').textContent=t;$('sym').className='note '+c;$('sym').hidden=!t}};m('Łączę…','spin');try{await SY.join(t);syDraw();if(!SY.state.msg)m('Połączono. Te same leki będą na obu urządzeniach.')}catch(e){m(e?.gone?'Nie ma skrytki o tym kodzie. Sprawdź, czy synchronizacja na drugim urządzeniu jest włączona.':e?.t||'Nie udało się połączyć.','bad')}}
function prDraw(){const b=$('prb');if(!b)return;const no=location.hostname.endsWith('.github.io')?'Działają tylko pod nowym adresem aplikacji.':PR.can(),n=PR.dates(terms(),PR.days());
  const sel=`<label class="f">Kiedy przypomnieć<select id="prd">${[7,14,30,60].map(d=>`<option value="${d}"${d===PR.days()?' selected':''}>${d} dni przed terminem</option>`).join('')}</select></label>`;
  b.innerHTML=no?`<p>${no}</p>`:PR.on()?`<p><b>Włączone.</b> ${n.length?'Najbliższe: '+new Date(n[0]).toLocaleDateString('pl-PL',{day:'numeric',month:'long',year:'numeric'})+' około 9:00.':'Na razie nie ma o czym przypominać.'}</p>${sel}<button data-proff>Wyłącz przypomnienia</button>`
    :`<p>Telefon przypomni o leku przed terminem i w ostatnim dniu ważności, także gdy aplikacja jest zamknięta. Treść powiadomienia nie zawiera nazw leków.</p>${sel}<button class="main" data-pron>Włącz przypomnienia</button>`;
  if(PR.on()&&$('prd'))$('prd').onchange=async()=>{try{await PR.enable(terms(),+$('prd').value);prDraw()}catch(e){if($('prm')){$('prm').textContent=typeof e==='string'?e:'Nie udało się zmienić.';$('prm').className='note bad';$('prm').hidden=false}}}}
const soon=()=>{for(const d of document.querySelectorAll('dialog[open]'))if(d!==$('e'))d.close();if(meds.length){filt=meds.some(m=>due(m).k==='soon')?'soon':meds.some(m=>due(m).k==='over')?'over':'all';draw()}};
const none=t=>{$('msg').className='';$('msg').textContent=t;$('msg').hidden=false};
const home=IOSAPP||matchMedia('(display-mode: standalone)').matches||navigator.standalone;
if(location.hostname.endsWith('.github.io')){$('inst').innerHTML=`<b>Aplikacja ma nowy adres:</b> <a href="${WORKER}" target="_blank" rel="noopener noreferrer">domowa-apteczka.artursykut.workers.dev</a>. Leki nie przeniosą się same. Tutaj wybierz Ustawienia → Zapisz kopię, a pod nowym adresem Ustawienia → Wczytaj kopię.`;$('inst').hidden=false}
else if(!home&&/iP(hone|ad|od)/.test(navigator.userAgent)){let no;try{no=localStorage.getItem('apt-inst')}catch{}
  if(!no){$('inst').innerHTML='<b>Dodaj aplikację do ekranu początkowego, zanim zaczniesz.</b> Stuknij Udostępnij, a potem „Do ekranu początkowego”. Inaczej Safari może skasować dane po 7 dniach bez wizyty. <button class="quiet">Rozumiem</button>';$('inst').hidden=false;$('inst').querySelector('button').onclick=()=>{$('inst').hidden=true;try{localStorage.setItem('apt-inst','1')}catch{}}}}
// Android (Chrome, Edge, Samsung Internet): własny przycisk instalacji
addEventListener('beforeinstallprompt',e=>{e.preventDefault();if(home||location.hostname.endsWith('.github.io')||ls('apt-inst'))return;
  $('inst').innerHTML='<b>Zainstaluj aplikację na telefonie.</b> Będzie miała własną ikonę i zadziała bez internetu. <button class="quiet" data-i>Zainstaluj</button> <button class="quiet">Nie teraz</button>';$('inst').hidden=false;
  $('inst').onclick=x=>{const b=x.target.closest('button');if(!b)return;$('inst').hidden=true;$('inst').onclick=null;if('i' in b.dataset)e.prompt();else ls('apt-inst','1')}});
let prT=0;
try{
  await db.watch(a=>{meds=a;const first=!ready;ready=true;draw();if(first)sweep();clearTimeout(prT);prT=setTimeout(()=>PR.refresh(terms()),3000);if(a.length)navigator.storage?.persist?.().catch(()=>{})});
  $('bar').hidden=false;
  watchChanges(()=>SY.kick());let sOn=null;SY.start(()=>$('e').open,s=>{if(sOn!==s.on){const w=sOn;sOn=s.on;syDraw();if(w&&!s.on&&s.msg&&!$('s').open)toast(s.msg)}syStan()}).catch(e=>console.warn('Synchronizacja:',e));
  const hsh=()=>{if(location.hash==='#terminy'){history.replaceState(null,'',location.pathname);soon()}};hsh();addEventListener('hashchange',hsh);
  {const w=ls('apt-ver');if(w!==WERSJA){if(w||meds.length)toast('Zaktualizowano do wersji '+WERSJA,'Co nowego',()=>$('ver').click());ls('apt-ver',WERSJA)}}
  let d;try{d=JSON.parse(ls(DR))}catch{}
  if(d?.m&&Date.now()-d.t<18e5){openForm({...d.m,qty:fnum(d.m.qty),id:meds.some(m=>m.id===d.id)?d.id:null});say('Przywrócono niezapisany formularz. Zdjęcie opakowania dodaj ponownie, jeśli go brakuje.')}else ls(DR,null);
}catch{none('Ta przeglądarka nie pozwala zapisywać danych. Wyłącz tryb prywatny i odśwież stronę.')}
navigator.serviceWorker?.addEventListener('message',e=>{if(e.data==='terminy')soon()});
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
reg().catch(()=>{});
