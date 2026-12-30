// Spis suplementów ze stron Polpharmy: tylko nazwa, kod kreskowy i adres strony. Opis aplikacja pobiera dopiero na żądanie.
// Uruchamiane ręcznie, gdy pojawią się nowe produkty: node build/suplementy-pol.mjs [folder z pobranymi stronami]
import {readFile,writeFile,readdir} from 'node:fs/promises';import {supplement} from '../worker/suplement.js';
const dir=process.argv[2],out=[],add=(s,h)=>{const o=supplement(h);if(o)out.push([o.nazwa,o.ean,s])};
if(dir)for(const s of await readdir(dir))add(s,await readFile(dir+'/'+s,'utf8'));
else{const L=[...(await(await fetch('https://polpharma.pl/sitemap.xml')).text()).matchAll(/<loc>https:\/\/polpharma\.pl\/produkty\/([a-z0-9-]{1,200})<\/loc>/g)].map(m=>m[1]);
  for(const s of new Set(L)){const r=await fetch('https://polpharma.pl/produkty/'+s,{redirect:'manual'});if(r.ok)add(s,await r.text());await new Promise(r=>setTimeout(r,200))}}
if(out.length<20)throw Error('podejrzanie mało: '+out.length);
out.sort((a,b)=>a[0].localeCompare(b[0],'pl'));await writeFile(new URL('../site/data/suplementy-pol.json',import.meta.url),'['+out.map(x=>JSON.stringify(x)).join(',\n')+']\n');console.log(out.length);
