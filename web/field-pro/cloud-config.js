(function(){
 const KEY='field-invoice-pro-connection-v1';
 const retiredHost=location.hostname==='celder60-ship-it.github.io';
 if(retiredHost){document.addEventListener('DOMContentLoaded',()=>{document.body.replaceChildren();const msg=document.createElement('p');msg.textContent='This product must be deployed to its own HTTPS origin. Use its standalone package.';document.body.append(msg)})}

 function valid(url,key){
   if(retiredHost)return false;
   if(!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(url)||url.includes('snubtbbtvrxkpqxzydva'))return false;
   if(/^sb_publishable_[A-Za-z0-9_-]{10,}$/.test(key))return true;
   try{const parts=key.split('.');if(parts.length!==3)return false;const payload=JSON.parse(atob(parts[1].replace(/-/g,'+').replace(/_/g,'/')));return payload.role==='anon'}catch{return false}
 }
 function read(){try{const x=JSON.parse(localStorage.getItem(KEY));return x&&valid(x.url,x.publishableKey)?x:null}catch{return null}}
 const cfg=read(),project=cfg?new URL(cfg.url).hostname.split('.')[0]:'unconnected',prefix='fip-v1:'+project+':';
 window.FieldProConfig={read,valid,key:KEY,prefix,save(url,publishableKey){url=String(url).trim().replace(/\/+$/,'');publishableKey=String(publishableKey).trim();if(!valid(url,publishableKey))throw Error('Enter a separate Supabase project URL and its publishable or anon key. Never use a secret/service-role key or the Steel Rock database.');localStorage.setItem(KEY,JSON.stringify({url,publishableKey}));},cacheKey(user){return prefix+'workspace:'+(user||'guest')}};
 window.STEEL_ROCK_CLOUD=cfg||{};
})();