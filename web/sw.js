const CACHE='steel-rock-web-dash-v71';
const APP=['./','./index.html','./manifest.webmanifest','./pumpjack.svg','./icon.svg','./logo-watermark.svg','./icon-192.png','./icon-512.png','./apple-touch-icon.png','./native-ios.js','./invoice-export.js','./cloud-config.js','./cloud-auth.js','./team-invoices.js','./admin/','./admin/index.html','./admin/admin.js','./register/','./register/index.html'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(APP)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('steel-rock-')&&!k.startsWith('steel-rock-timesheet-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
 const request=e.request;
 if(request.method!=='GET'||new URL(request.url).origin!==self.location.origin||request.url.startsWith(new URL('timesheet/',self.registration.scope).href))return;
 e.respondWith((async()=>{
   const cache=await caches.open(CACHE);
   try{
     const response=await fetch(request);
     if(response.ok)await cache.put(request,response.clone()).catch(()=>{});
     return response;
   }catch{
     const exact=await cache.match(request);
     if(exact)return exact;
     if(request.mode==='navigate'){
       const url=new URL(request.url);
       const root=new URL(self.registration.scope);
       // Preserve the requested page offline; never serve the invoice shell as JavaScript.
       const relative=url.pathname.slice(root.pathname.length);
       const page=relative.startsWith('admin/')?'./admin/index.html':relative.startsWith('register/')?'./register/index.html':'./index.html';
       return (await cache.match(page))||Response.error();
     }
     // Only use the same unversioned asset preloaded by this worker.
     const url=new URL(request.url);url.search='';
     const unversioned=await cache.match(url.href);
     return unversioned||Response.error();
   }
 })());
});