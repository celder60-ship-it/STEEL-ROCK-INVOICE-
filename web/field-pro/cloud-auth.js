/* Secure Steel Rock team invoice API. Uses employee IDs and access codes, per-user profile,
 * and server-side RLS. All active staff can read team invoices; only creators edit.
 */
(function () {
  'use strict';
  const opts=window.STEEL_ROCK_CLOUD||{};
  const base=String(opts.url||'').replace(/\/+$/,'');
  const apikey=String(opts.publishableKey||'');
  const configured=/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(base)&&apikey.length>15;
  const STORAGE=window.FieldProConfig.prefix+'session';
  // Retire old phone/email sessions without touching saved invoice records.

  function readStoredSession(){
    try{const x=JSON.parse(localStorage.getItem(STORAGE));return x?.access_token&&x?.refresh_token&&x?.user?.id?x:null}catch{return undefined}
  }
  let session=configured?readStoredSession()||null:null,profile=null,company=null,epoch=0,restorePromise=null,restoreState=session?'restoring':'signed-out';
  function adoptStored(){
    const stored=readStoredSession();
    if(stored===undefined||storageWriteFailed)return;
    if(stored?.user?.id===session?.user?.id&&stored){
      session=stored;return;
    }
    if(!stored&&!session)return;
    session=stored;profile=null;company=null;epoch++;restoreState=session?'restoring':'signed-out';notify();
  }
  const authLock=fn=>navigator.locks?.request?navigator.locks.request(STORAGE+'-refresh',fn):fn();
  const listeners=[];
  function notify(){listeners.forEach(fn=>{try{fn(profile)}catch(error){console.error(error)}})}
  let storageWriteFailed=false;
  function setSession(s){session=s;try{if(s)localStorage.setItem(STORAGE,JSON.stringify(s));else localStorage.removeItem(STORAGE);storageWriteFailed=false}catch{storageWriteFailed=true}}
  function authError(message,code,status){const error=new Error(message||'Cloud service request failed.');error.code=code;error.status=status;return error}
  function terminalSessionError(error){
    return ['refresh_token_not_found','refresh_token_already_used','session_not_found','session_expired','user_not_found','user_banned','employee_inactive'].includes(error?.code)||
      ((error?.status===400||error?.status===401)&&/invalid refresh token|refresh token.*(?:not found|already used)|session.*(?:not found|expired)/i.test(error.message||''));
  }
  async function request(path,{method='GET',body,headers={},token=true}={}){
    if(!configured)throw authError('The shared invoice database is not connected.');
    const expectedUser=session?.user?.id;
    const access=token?await getToken():null;
    if(token&&expectedUser!==session?.user?.id)throw authError('Sign-in changed. Retry this request.');
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
    let res;try{res=await fetch(base+path,{signal:controller.signal,
      method,cache:'no-store',
      headers:{apikey,'Content-Type':'application/json',...(access?{Authorization:'Bearer '+access}:{}),...headers},
      ...(body===undefined?{}:{body:JSON.stringify(body)})
    })}finally{clearTimeout(timer)}
    const raw=await res.text();
    let data=null;
    if(raw){try{data=JSON.parse(raw)}catch{data=raw}}
    if(!res.ok)throw authError(typeof data==='object'?(data?.message||data?.error_description||data?.error||'Cloud request failed'):String(data||res.statusText),data?.error_code||data?.code,res.status);
    return data;
  }
  let identityPromise=null;
  async function verifyInstallation(){
    if(!configured)throw authError('Connect your own company project first.');
    if(!identityPromise)identityPromise=request('/rest/v1/rpc/fip_installation_identity',{method:'POST',body:{},token:false}).then(data=>{
      if(data?.product!=='field-invoice-pro'||data.schema_version!==2)throw authError('This is not a compatible Field Invoice Pro company database. Install the current schema first.');
      return true;
    }).catch(error=>{identityPromise=null;throw authError('Company database verification failed: '+error.message)});
    return identityPromise;
  }
  async function requestAccountDeletion(){requireProfile();return request('/rest/v1/rpc/fip_request_account_deletion',{method:'POST',body:{}})}
  async function getToken(){
    adoptStored();
    if(!session?.access_token)throw authError('Sign in to sync invoices.');
    if(Number(session.expires_at||0)>Date.now()/1000+60)return session.access_token;
    if(!getToken.refreshing){
      getToken.refreshing=authLock(async()=>{
        adoptStored();
        if(!session?.refresh_token)throw authError('Your session has expired. Sign in again.');
        if(Number(session.expires_at||0)>Date.now()/1000+60)return;
        const prior=session,revision=epoch;
        try{
          const refreshed=await request('/auth/v1/token?grant_type=refresh_token',{
            method:'POST',body:{refresh_token:prior.refresh_token},token:false
          });
          adoptStored();
          if(epoch!==revision||session?.user?.id!==prior.user.id)throw authError('Sign-in changed during refresh.');
          if(!refreshed?.access_token||!refreshed?.refresh_token)throw authError('Incomplete session refresh. Try again.');
          setSession({...prior,...refreshed,user:refreshed.user||prior.user,expires_at:Math.floor(Date.now()/1000)+Number(refreshed.expires_in||3600)});
        }catch(error){
          const latest=readStoredSession();
          if(epoch===revision&&latest?.user?.id===prior.user.id&&latest.refresh_token!==prior.refresh_token){session=latest;return}
          throw error;
        }
      }).finally(()=>{getToken.refreshing=null});
    }
    await getToken.refreshing;
    if(!session?.access_token)throw authError('Sign in to sync invoices.');
    return session.access_token;
  }
  async function fetchProfile(){
    if(!session?.user?.id)throw authError('Please sign in again.');
    const revision=epoch,userId=session.user.id;
    const id=encodeURIComponent(userId);
    let rows=await request('/rest/v1/fip_profiles?select=user_id,display_name,role,active,is_owner,ticket_start,next_ticket_number&user_id=eq.'+id+'&limit=1');
    if(!rows?.length){
      try{await request('/rest/v1/rpc/fip_activate',{method:'POST',body:{}})}
      catch(error){throw authError(error.message,'employee_inactive',error.status)}
      rows=await request('/rest/v1/fip_profiles?select=user_id,display_name,role,active,is_owner,ticket_start,next_ticket_number&user_id=eq.'+id+'&limit=1');
    }
    const p=rows?.[0];
    if(epoch!==revision||session?.user?.id!==userId)throw authError('Sign-in changed.');
    if(!p?.active||!['employee','employer'].includes(p.role))throw authError('Your account is inactive. Ask the company administrator to enable it.','employee_inactive');
    const settings=await request('/rest/v1/fip_company?select=business&singleton=eq.true&limit=1');
    if(epoch!==revision||session?.user?.id!==userId)throw authError('Sign-in changed.');
    if(!settings?.[0]?.business?.name)throw authError('Company setup is incomplete. Ask your owner to install the database.','employee_inactive');
    const changed=!profile||JSON.stringify(profile)!==JSON.stringify(p)||JSON.stringify(company)!==JSON.stringify(settings[0].business);
    company=settings[0].business;profile=p;restoreState='connected';
    if(changed)notify();
    return p;
  }
  function normalizeEmployeeId(value){
    const email=String(value||'').trim().toLowerCase();
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254)throw authError('Enter your invited email address.');
    return email;
  }
  async function signInWithEmployeeId(employeeId,accessCode){
    await verifyInstallation();
    const email=normalizeEmployeeId(employeeId),password=String(accessCode||'');
    const response=await request('/auth/v1/token?grant_type=password',{method:'POST',body:{email,password},token:false});
    if(!response?.access_token||!response?.refresh_token)throw authError('Invalid email or password.');
    epoch++;setSession({...response,expires_at:Math.floor(Date.now()/1000)+Number(response.expires_in||3600)});restoreState='restoring';profile=null;company=null;
    try{return await fetchProfile()}catch(error){
      if(terminalSessionError(error)){setSession(null);restoreState='signed-out'}else restoreState='retry';profile=null;company=null;notify();throw error;
    }
  }
  async function signUp(email,password){
    await verifyInstallation();
    email=normalizeEmployeeId(email);password=String(password||'');
    if(password.length<12)throw authError('Use a password with at least 12 characters.');
    // A native install uses the project's configured HTTPS Site URL, not a local WebView URL.
    const isNative=window.Capacitor?.isNativePlatform?.()===true;
    const suffix=isNative?'':'?redirect_to='+encodeURIComponent(new URL('./',location.href).href);
    const response=await request('/auth/v1/signup'+suffix,{method:'POST',body:{email,password},token:false});
    if(response?.access_token)throw authError('Your project may have email confirmation disabled. Ask the owner to enable verified email sign-up before using the app.');
    return true;
  }
  async function rpc(name,body={}){
    requireProfile();if(!['fip_invite_employee','fip_members','fip_set_member','fip_update_company','fip_deletion_requests'].includes(name))throw authError('Unknown company action.');
    if(profile.role!=='employer')throw authError('Administrator access required.');
    return request('/rest/v1/rpc/'+name,{method:'POST',body});
  }
  async function restore(){
    adoptStored();
    if(!configured||!session)return null;
    if(restorePromise)return restorePromise;
    const revision=epoch;
    restorePromise=(async()=>{
      try{await verifyInstallation();await getToken();return await fetchProfile()}
      catch(error){
        if(epoch!==revision)return null;
        console.warn('Cloud sign-in needs attention:',error.message);
        if(terminalSessionError(error)){epoch++;setSession(null);profile=null;company=null;restoreState='signed-out';notify()}
        else{restoreState='retry';if(!profile)notify()}
        return null;
      }
    })().finally(()=>restorePromise=null);
    return restorePromise;
  }
  async function signOut(){
    epoch++;
    try{await authLock(async()=>{
      try{if(session)await request('/auth/v1/logout?scope=local',{method:'POST',token:false,headers:{Authorization:'Bearer '+session.access_token}})}catch{}
      setSession(null);profile=null;company=null;restoreState='signed-out';notify();
    })}finally{setSession(null);profile=null;company=null;restoreState='signed-out'}
  }
  function resumeSession(){if(configured&&session)void restore()}
  window.addEventListener('online',resumeSession);
  window.addEventListener('pageshow',resumeSession);
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')resumeSession()});
  window.addEventListener('storage',event=>{
    if(event.key!==STORAGE&&event.key!==null)return;
    adoptStored();resumeSession();
  });
  const q=id=>{if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(id)))throw authError('Invalid cloud invoice ID.');return id};
  function requireProfile(){if(!profile?.active)throw authError('Sign in to your company invoice workspace.')}
  async function listEmployees(){
    requireProfile();
    // RLS plus column grants only expose enabled employees' names and UUIDs.
    // Employee IDs and access codes never leave the staff administration service.
    const employees=[];
    for(let offset=0;;offset+=1000){
      const batch=await request('/rest/v1/fip_profiles?select=auth_user_id:user_id,display_name&order=display_name.asc&limit=1000&offset='+offset);
      if(!Array.isArray(batch))throw authError('Could not retrieve employee names.');
      employees.push(...batch);
      if(batch.length<1000)break;
    }
    return employees;
  }
  // Sort by the date written ON the invoice, not the time the record
  // was uploaded or corrected in the database. A reverse-order upload
  // previously made Dec 6 (#03973) appear beside older work dates.
  function compareInvoiceDates(a,b){
    const dateOf=r=>{
      const d=String(r?.data?.date||'').trim();
      return /^\d{4}-\d{2}-\d{2}$/.test(d)?d:'9999-12-31';
    };
    const dates=dateOf(a).localeCompare(dateOf(b));
    if(dates)return dates;
    const aNum=Number(a?.invoice_number),bNum=Number(b?.invoice_number);
    if(Number.isFinite(aNum)&&Number.isFinite(bNum)&&aNum!==bNum)return aNum-bNum;
    return String(a?.id||'').localeCompare(String(b?.id||''));
  }
  async function latestOwnTicketDetails(){
    requireProfile();
    const id=q(session.user.id);
    const rows=await request('/rest/v1/fip_invoices?select=invoice_number,customer:data->>customer,location:data->>location&created_by=eq.'+id+'&order=updated_at.desc,id.desc&limit=1');
    const row=rows?.[0];
    return row?{number:String(row.invoice_number??'').trim(),customer:String(row.customer??'').trim(),location:String(row.location??'').trim()}:null;
  }
  async function latestOwnTicketNumber(){
    return (await latestOwnTicketDetails())?.number||'';
  }
  async function listInvoices(){
    requireProfile();
    const result=[];
    for(let offset=0;;offset+=1000){
      const batch=await request('/rest/v1/fip_invoices?select=id,created_by,employee_name,invoice_number,data,created_at,updated_at,version&order=updated_at.desc,id.desc&limit=1000&offset='+offset);
      result.push(...batch);
      if(batch.length<1000)break;
    }
    return result.sort(compareInvoiceDates);
  }
  async function getInvoice(id){
    requireProfile();
    const rows=await request('/rest/v1/fip_invoices?select=id,created_by,employee_name,invoice_number,data,created_at,updated_at,version&id=eq.'+q(id)+'&limit=1');
    if(!rows?.length)throw authError('Invoice is not available for this account.');
    return rows[0];
  }
  async function saveInvoice(invoice){
    requireProfile();
    const data=JSON.parse(JSON.stringify(invoice));
    if(!invoice.cloudId&&invoice.autoTicketNumber)delete data.manualTicketNumber;
    delete data.cloudId;delete data.cloudVersion;delete data.cloudSyncedAt;delete data.cloudOwnerId;delete data.cloudSyncPending;delete data.autoSaveOwnerId;delete data.autoTicketNumber;delete data.pendingEditorId;delete data.uploadError;
    const headers={'Prefer':'return=representation'};
    let rows;
    if(invoice.cloudId){
      // Version checks prevent stale updates from overwriting newer changes.
      rows=await request('/rest/v1/fip_invoices?id=eq.'+q(invoice.cloudId)+'&version=eq.'+Number(invoice.cloudVersion||0),{
        method:'PATCH',body:{data},headers
      });
      if(!rows?.length)throw authError('This invoice was changed on another device. Refresh it before editing.');
    }else{
      rows=await request('/rest/v1/fip_invoices',{method:'POST',body:{data},headers});
    }
    return rows[0];
  }
  async function deleteInvoice(id,version){
    requireProfile();
    const rows=await request('/rest/v1/fip_invoices?id=eq.'+q(id)+'&version=eq.'+Number(version||0),{
      method:'DELETE',headers:{'Prefer':'return=representation'}
    });
    if(!rows?.length)throw authError('Invoice was already changed or deleted by another user.');
    return true;
  }
  function normalize(row){
    const inv=JSON.parse(JSON.stringify(row.data||{}));
    inv.number=row.invoice_number;
    inv.employeeName=row.employee_name;
    inv.cloudId=row.id;
    inv.cloudOwnerId=row.created_by;
    inv.cloudVersion=row.version;
    inv.cloudSyncedAt=row.updated_at;
    return inv;
  }
  window.SteelRockCloud={
    configured,getToken,verifyInstallation,requestAccountDeletion,signInWithEmployeeId,normalizeEmployeeId,signUp,rpc,signOut,restore,listInvoices,latestOwnTicketNumber,latestOwnTicketDetails,listEmployees,compareInvoiceDates,getInvoice,saveInvoice,deleteInvoice,normalize,
    onChange(fn){listeners.push(fn)},get profile(){return profile},get company(){return company},get user(){return session?.user||null},get restoreState(){return restoreState},get hasSession(){return Boolean(session)}
  };
})();
