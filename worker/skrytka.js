// Synchronizacja i przypomnienia. Serwer nie zna treści: wpisy i zdjęcia przychodzą zaszyfrowane kluczem, który zostaje na urządzeniach.
// Klasy bez importów Cloudflare, żeby dało się je sprawdzić także poza Workerem.
const SAFE={'x-content-type-options':'nosniff','referrer-policy':'no-referrer','cache-control':'no-store'};
const txt=(status,t)=>new Response(t,{status,headers:{'content-type':'text/plain; charset=utf-8',...SAFE}}),json=o=>new Response(JSON.stringify(o),{headers:{'content-type':'application/json; charset=utf-8',...SAFE}});
const DAY=864e5,hash=async s=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))].map(x=>x.toString(16).padStart(2,'0')).join('');
const same=(a,b)=>{if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return!d};
const token=r=>/^Bearer ([A-Za-z0-9_-]{43})$/.exec(r.headers.get('authorization')||'')?.[1]||'';
const ID=/^[A-Za-z0-9_-]{8,64}$/,DATA=/^[A-Za-z0-9+/]+={0,2}$/;
export const LIMIT={skrytki:100,przyp:500,dziennie:40,room:40e6,recs:2000,rec:2e5,photo:15e5,body:2e6,page:15e5,dates:100,unused:400*DAY};
// Czyta treść z limitem, bo nagłówek z długością może kłamać
async function body(req,max){
  if(+req.headers.get('content-length')>max)return null;
  const a=[];let n=0;if(req.body)for(const r=req.body.getReader();;){const{done,value}=await r.read();if(done)break;n+=value.length;if(n>max){r.cancel().catch(()=>{});return null}a.push(value)}
  const u=new Uint8Array(n);let p=0;for(const x of a){u.set(x,p);p+=x.length}return u;
}
const parse=u=>{try{return JSON.parse(new TextDecoder().decode(u))}catch{return null}};
const one=(sql,q,...a)=>sql.exec(q,...a).toArray()[0];
const central=(env,path,init)=>env.CENTRALA.get(env.CENTRALA.idFromName('centrala')).fetch('https://do'+path,init);

// Jedna skrytka = jedna apteczka. Powstaje tylko na wyraźne życzenie i znika po usunięciu albo po 400 dniach bez użycia.
export class Skrytka{
  constructor(ctx,env){this.ctx=ctx;this.env=env;this.sql=ctx.storage.sql}
  live(){return!!one(this.sql,"SELECT 1 AS x FROM sqlite_master WHERE name='meta'")}
  meta(k){return one(this.sql,'SELECT v FROM meta WHERE k=?',k)?.v}
  put(k,v){this.sql.exec('INSERT INTO meta(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v',k,String(v))}
  size(){return one(this.sql,'SELECT (SELECT coalesce(sum(length(d)),0) FROM rec)+(SELECT coalesce(sum(length(d)),0) FROM photo) AS n').n}
  async drop(){await this.ctx.storage.deleteAlarm();await this.ctx.storage.deleteAll()}
  async fetch(req){
    const u=new URL(req.url),[,,room,sub,id]=u.pathname.split('/'),t=token(req);if(!t)return txt(401,'Brak klucza');
    const h=await hash(t);
    if(!this.live()){
      if(req.method!=='PUT'||sub)return txt(410,'Nie ma takiej skrytki');
      const c=await central(this.env,'/dodaj?co=skrytki&id='+room,{method:'POST'});if(!c.ok)return txt(503,'Limit nowych skrytek jest wyczerpany');
      this.ctx.storage.transactionSync(()=>{
        this.sql.exec('CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY,v TEXT)');this.sql.exec('CREATE TABLE IF NOT EXISTS rec(id TEXT PRIMARY KEY,rev INTEGER NOT NULL,d TEXT NOT NULL)');
        this.sql.exec('CREATE INDEX IF NOT EXISTS rec_rev ON rec(rev)');this.sql.exec('CREATE TABLE IF NOT EXISTS photo(id TEXT PRIMARY KEY,d BLOB NOT NULL)');
        if(!this.meta('auth')){this.put('auth',h);this.put('rev',0);this.put('room',room)}});
    }
    if(!same(this.meta('auth'),h))return txt(401,'Zły klucz');
    if(!(Date.now()-this.meta('used')<DAY)){this.put('used',Date.now());await this.ctx.storage.setAlarm(Date.now()+LIMIT.unused)}
    const m=req.method;
    if(sub==='zdjecie'&&ID.test(id||'')){
      if(m==='GET'){const p=one(this.sql,'SELECT d FROM photo WHERE id=?',id);return p?new Response(p.d,{headers:{'content-type':'application/octet-stream',...SAFE}}):txt(404,'Brak zdjęcia')}
      if(m==='DELETE'){this.sql.exec('DELETE FROM photo WHERE id=?',id);return txt(200,'OK')}
      if(m==='PUT'){const b=await body(req,LIMIT.photo);if(!b?.length)return txt(413,'Zdjęcie jest za duże');if(this.size()+b.length>LIMIT.room)return txt(507,'Brak miejsca');
        this.sql.exec('INSERT INTO photo(id,d) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET d=excluded.d',id,b.buffer);return txt(200,'OK')}
      return txt(405,'Niedozwolone');
    }
    if(sub)return txt(404,'Nie ma takiej strony');
    if(m==='PUT')return txt(200,'OK');
    if(m==='DELETE'){await this.drop();await central(this.env,'/usun?co=skrytki&id='+room,{method:'POST'});return txt(200,'OK')}
    if(m==='GET'){
      const od=Math.max(0,parseInt(u.searchParams.get('od'))||0),items=[];let n=0,more=false,rev=+this.meta('rev');
      for(const r of this.sql.exec('SELECT id,rev,d FROM rec WHERE rev>? ORDER BY rev',od)){if(items.length&&(n+=r.d.length)>LIMIT.page){more=true;break}items.push([r.id,r.rev,r.d])}
      return json({rev:more?items.at(-1)[1]:rev,more,items});
    }
    if(m==='POST'){
      const b=await body(req,LIMIT.body),a=b&&parse(b)?.items;if(!b)return txt(413,'Za dużo danych naraz');
      if(!Array.isArray(a)||a.length>200||!a.every(x=>Array.isArray(x)&&ID.test(x[0])&&Number.isInteger(x[1])&&typeof x[2]==='string'&&x[2].length<=LIMIT.rec&&DATA.test(x[2])))return txt(400,'Błędne dane');
      if(this.size()+b.length>LIMIT.room||one(this.sql,'SELECT count(*) AS n FROM rec').n+a.length>LIMIT.recs)return txt(507,'Brak miejsca');
      // Zapis tylko wtedy, gdy urządzenie widziało ostatnią wersję wpisu. Inaczej najpierw ją pobierze i połączy zmiany.
      const ok=[],stare=[];
      this.ctx.storage.transactionSync(()=>{let rev=+this.meta('rev');
        for(const[id,was,d]of a){if((one(this.sql,'SELECT rev FROM rec WHERE id=?',id)?.rev||0)!==was){stare.push(id);continue}
          this.sql.exec('INSERT INTO rec(id,rev,d) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET rev=excluded.rev,d=excluded.d',id,++rev,d);ok.push([id,rev])}
        this.put('rev',rev)});
      return json({ok,stare});
    }
    return txt(405,'Niedozwolone');
  }
  async alarm(){if(!this.live())return;const left=+this.meta('used')+LIMIT.unused-Date.now();if(left>DAY)return this.ctx.storage.setAlarm(Date.now()+left);
    const room=this.meta('room');await this.drop();await central(this.env,'/usun?co=skrytki&id='+room,{method:'POST'})}
}

// Przypomnienie jednego urządzenia: adres powiadomień od przeglądarki i daty. Bez nazw leków, powiadomienie idzie puste.
const HOST=/^(fcm\.googleapis\.com|web\.push\.apple\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com)$/;
export const adres=s=>{try{const u=new URL(s);return s.length<1000&&u.protocol==='https:'&&!u.port&&!u.username&&HOST.test(u.hostname)?u:null}catch{return null}};
export class Przypomnienie{
  constructor(ctx,env){this.ctx=ctx;this.env=env;this.st=ctx.storage}
  async drop(id){await this.st.deleteAlarm();await this.st.deleteAll();await central(this.env,'/usun?co=przyp&id='+id,{method:'POST'})}
  async fetch(req){
    const u=new URL(req.url),id=u.pathname.split('/')[2],t=token(req);if(!t)return txt(401,'Brak klucza');
    const h=await hash(t),old=await this.st.get('p');if(old&&!same(old.auth,h))return txt(401,'Zły klucz');
    if(req.method==='DELETE'){if(old)await this.drop(id);return txt(200,'OK')}
    if(req.method!=='PUT')return txt(405,'Niedozwolone');
    const b=await body(req,1e4),o=b&&parse(b),now=Date.now();
    if(!o||!adres(o.adres)||!Array.isArray(o.daty)||o.daty.length>LIMIT.dates||!o.daty.every(x=>Number.isInteger(x)&&x>0&&x<now+30*365*DAY))return txt(400,'Błędne dane');
    const daty=[...new Set(o.daty)].filter(x=>x>now).sort((a,b)=>a-b);
    if(!daty.length){if(old)await this.drop(id);return txt(200,'OK')}
    if(!old&&!(await central(this.env,'/dodaj?co=przyp&id='+id,{method:'POST'})).ok)return txt(503,'Limit przypomnień jest wyczerpany');
    await this.st.put('p',{auth:h,id,adres:o.adres,daty,sub:u.origin,bledy:0});await this.st.setAlarm(daty[0]);return txt(200,'OK');
  }
  async alarm(){
    const p=await this.st.get('p');if(!p)return;const now=Date.now(),u=adres(p.adres);
    if(p.daty[0]<=now&&u){let s=0;
      try{const k=await(await central(this.env,'/podpis',{method:'POST',body:JSON.stringify({aud:u.origin,sub:p.sub})})).json();
        const r=await fetch(u.href,{method:'POST',redirect:'manual',headers:{authorization:`vapid t=${k.jwt}, k=${k.klucz}`,ttl:'259200',urgency:'normal'},signal:AbortSignal.timeout(15000)});s=r.status;r.body?.cancel().catch(()=>{})}catch{}
      if(s===404||s===410)return this.drop(p.id); // przeglądarka wycofała zgodę
      if((s<200||s>299)&&p.bledy<6){p.bledy++;await this.st.put('p',p);return this.st.setAlarm(now+6e5*2**p.bledy)}
    }
    p.bledy=0;p.daty=p.daty.filter(x=>x>now);if(!p.daty.length)return this.drop(p.id);
    await this.st.put('p',p);await this.st.setAlarm(p.daty[0]);
  }
}

// Liczniki chroniące bezpłatny limit oraz klucz, którym serwer podpisuje powiadomienia. Klucz powstaje sam i nie opuszcza serwera.
const b64u=u=>btoa(String.fromCharCode(...new Uint8Array(u))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,''),EC={name:'ECDSA',namedCurve:'P-256'};
export class Centrala{
  constructor(ctx){this.ctx=ctx;this.st=ctx.storage}
  klucz(){return this.k??=this.ctx.blockConcurrencyWhile(async()=>{let j=await this.st.get('vapid');
    if(!j){const p=await crypto.subtle.generateKey(EC,true,['sign','verify']);j={priv:await crypto.subtle.exportKey('jwk',p.privateKey),pub:b64u(await crypto.subtle.exportKey('raw',p.publicKey))};await this.st.put('vapid',j)}
    return{pub:j.pub,key:await crypto.subtle.importKey('jwk',j.priv,EC,false,['sign'])}})}
  async fetch(req){
    const u=new URL(req.url),co=u.searchParams.get('co'),id=co+'/'+u.searchParams.get('id');
    if(u.pathname==='/klucz')return txt(200,(await this.klucz()).pub);
    if(u.pathname==='/podpis'){const{aud,sub}=await req.json(),k=await this.klucz(),e=o=>b64u(new TextEncoder().encode(JSON.stringify(o))),d=e({typ:'JWT',alg:'ES256'})+'.'+e({aud,sub,exp:Math.floor(Date.now()/1000)+43200});
      return json({klucz:k.pub,jwt:d+'.'+b64u(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},k.key,new TextEncoder().encode(d)))})}
    if(u.pathname==='/dodaj'){if(await this.st.get(id))return txt(200,'OK');
      const day='dzis/'+co,d=Math.floor(Date.now()/DAY);let t=await this.st.get(day);if(t?.d!==d)t={d,n:0};
      if(t.n>=LIMIT.dziennie||(await this.st.list({prefix:co+'/'})).size>=LIMIT[co])return txt(503,'Limit');
      await this.st.put({[id]:Date.now(),[day]:{d,n:t.n+1}});return txt(200,'OK')}
    if(u.pathname==='/usun'){await this.st.delete(id);return txt(200,'OK')}
    return txt(404,'');
  }
}

const SYNC=/^\/sync\/([0-9a-f]{64})(?:\/zdjecie\/[A-Za-z0-9_-]{8,64})?$/,PUSH=/^\/przypomnienia\/([0-9a-f]{32})$/;
// Tylko własna strona albo aplikacja na iPhone'a. Obca strona nie wyśle nagłówka x-apteczka.
export async function dane(req,env,u){
  if(!/^\/(sync|przypomnienia)\//.test(u.pathname))return null;
  const o=req.headers.get('origin');if(o&&o!==u.origin||req.headers.get('x-apteczka')!=='1')return txt(403,'Tylko z aplikacji');
  if(u.pathname==='/przypomnienia/klucz'&&req.method==='GET')return central(env,'/klucz');
  let m=SYNC.exec(u.pathname);if(m)return env.SKRYTKA.get(env.SKRYTKA.idFromName(m[1])).fetch(req);
  m=PUSH.exec(u.pathname);if(m)return env.PRZYPOMNIENIE.get(env.PRZYPOMNIENIE.idFromName(m[1])).fetch(req);
  return txt(404,'Nie ma takiej strony');
}
