// Działanie bez internetu: strona najpierw z sieci, duże pliki najpierw z pamięci i odświeżane w tle
const C='apteczka-1',CORE=['./','index.html','prywatnosc.html','style.css','app.js','store.js','sync.js','przypomnij.js','claude.js','ulotka.js','wersja.js','manifest.webmanifest','icon-180.png','icon-192.png','vendor/zxing.js','vendor/qrcode.mjs','vendor/zxing_reader.wasm','vendor/pdf.min.mjs','vendor/pdf.worker.min.mjs','vendor/onest-latin-wght-normal.woff2','vendor/onest-latin-ext-wght-normal.woff2','data/leki.json','data/suplementy-pol.json'];
addEventListener('install',e=>e.waitUntil(caches.open(C).then(c=>c.addAll(CORE)).then(()=>skipWaiting())));
addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x.startsWith('apteczka-')&&x!==C).map(x=>caches.delete(x)))).then(()=>clients.claim())));
addEventListener('fetch',e=>{const r=e.request,u=new URL(r.url);if(r.method!=='GET'||u.origin!==location.origin||/^\/(ulotka|ema|polpharma|status|sync|przypomnienia)(\/|$)/.test(u.pathname))return; // ulotek ani synchronizacji nie zapisujemy
  const net=()=>fetch(r).then(async x=>{if(x.ok)await(await caches.open(C)).put(r,x.clone());return x});
  if(/\/(vendor|data)\//.test(u.pathname)){const f=net();e.waitUntil(f.catch(()=>{}));e.respondWith(caches.match(r).then(x=>x||f))}
  else e.respondWith(net().catch(async()=>await caches.match(r,{ignoreSearch:true})||(r.mode==='navigate'?caches.match('index.html'):Response.error())));
});

// Przypomnienie o terminie: serwer budzi telefon pustą wiadomością, bez nazw leków
addEventListener('push',e=>e.waitUntil(registration.showNotification('Domowa apteczka',{body:'Zbliża się termin ważności leku. Sprawdź, którego.',icon:'icon-192.png',badge:'icon-192.png',tag:'termin',lang:'pl'})));
addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil(clients.matchAll({type:'window'}).then(async a=>{const c=a[0];if(!c)return clients.openWindow('./#terminy');await c.focus();c.postMessage('terminy')}))});
