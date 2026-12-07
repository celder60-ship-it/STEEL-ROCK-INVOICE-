/* Secure Steel Rock team invoice API. Uses Supabase SMS verification, per-user profile,
 * and server-side RLS. All active staff can read team invoices; only creators edit.
 */
(function () {
  'use strict';
  const opts=window.STEEL_ROCK_CLOUD||{};
  const base=String(opts.url||'').replace(/\/+$/,'');
  const apikey=String(opts.publishableKey||'');
  const configured=/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(base)&&apikey.length>15;
  const STORAGE='steel-rock-phone-session-v1';
  // Do not reuse old email/password sessions; invoice records stay untouched.
  try{localStorage.removeItem('steel-rock-cloud-session-v1')}catch{}
  let pendingPhone='';
  let session=null,profile=null;
  if(configured)try{const x=JSON.parse(localStorage.getItem(STORAGE));if(x?.access_token&&x?.refresh_token)session=x}catch{}
  const listeners=[];
  function notify(){listeners.forEach(fn=>{try{fn(profile)}catch(error){console.error(error)}})}
  function setSession(s){session=s;try{if(s)localStorage.setItem(STORAGE,JSON.stringify(s));else localStorage.removeItem(STORAGE)}catch{}}
  function authError(message){return new Error(message||'Cloud service request failed.')}
  async function request(path,{method='GET',body,headers={},token=true}={}){
    if(!configured)throw authError('The shared invoice database is not connected.');
    const access=token?await getToken():null;
    const res=await fetch(base+path,{
      method,cache:'no-store',
      headers:{apikey,'Content-Type':'application/json',...(access?{Authorization:'Bearer '+access}:{}),...headers},
      ...(body===undefined?{}:{body:JSON.stringify(body)})
    });
    const raw=await res.text();
    let data=null;
    if(raw){try{data=JSON.parse(raw)}catch{data=raw}}
    if(!res.ok)throw authError(typeof data==='object'?(data?.message||data?.error_description||data?.error||'Cloud request failed'):String(data||res.statusText));
    return data;
  }
  async function getToken(){
    if(!session?.access_token)throw authError('Sign in to sync invoices.');
    if(Number(session.expires_at||0)>Date.now()/1000+60)return session.access_token;
    if(!session.refresh_token)throw authError('Your session has expired. Sign in again.');
    // Refresh-token rotation: only one refresh request can run at a time.
    if(!getToken.refreshing){
      getToken.refreshing=(async()=>{
        const refreshed=await request('/auth/v1/token?grant_type=refresh_token',{
          method:'POST',body:{refresh_token:session.refresh_token},token:false
        });
        setSession({...refreshed,expires_at:Math.floor(Date.now()/1000)+Number(refreshed.expires_in||3600)});
      })().finally(()=>{getToken.refreshing=null});
    }
    await getToken.refreshing;
    return session.access_token;
  }
  async function fetchProfile(){
    if(!session?.user?.id)throw authError('Please sign in again.');
    const id=encodeURIComponent(session.user.id);
    const rows=await request('/rest/v1/invoice_profiles?select=user_id,display_name,role,active&user_id=eq.'+id+'&limit=1');
    const p=rows?.[0];
    if(!p?.active||!['employee','employer'].includes(p.role))throw authError('This phone number is not approved for Steel Rock invoices yet. Ask the app administrator to add your number.');
    profile=p;
    notify();
    return p;
  }
  // SMS verification uses E.164 format. Canada/US 10-digit numbers get +1.
  function normalizePhone(value){
    const raw=String(value||'').trim();
    const digits=raw.replace(/[^\d]/g,'');
    let normalized=raw.startsWith('+')?('+'+digits):
      digits.length===10?'+1'+digits:
      digits.length===11&&digits.startsWith('1')?'+'+digits:'';
    if(!/^\+[1-9]\d{7,14}$/.test(normalized))
      throw authError('Enter a valid mobile number, including country code (for example +1 403 555 0123).');
    return normalized;
  }
  async function requestPhoneCode(value){
    const phone=normalizePhone(value);
    await request('/auth/v1/otp',{method:'POST',body:{phone},token:false});
    pendingPhone=phone;
    return phone;
  }
  async function verifyPhoneCode(value){
    if(!pendingPhone)throw authError('Request a text message code first.');
    const token=String(value||'').trim();
    if(!/^\d{6}$/.test(token))throw authError('Enter the six-digit SMS verification code.');
    const response=await request('/auth/v1/verify',{
      method:'POST',body:{phone:pendingPhone,token,type:'sms'},token:false
    });
    if(!response?.access_token||!response?.refresh_token)
      throw authError('The SMS code did not return a valid login session.');
    setSession({...response,expires_at:Math.floor(Date.now()/1000)+Number(response.expires_in||3600)});
    pendingPhone='';
    if(!session.user?.id) {
      const user=await request('/auth/v1/user');
      setSession({...session,user});
    }
    profile=null;
    try{return await fetchProfile()}catch(error){
      // Do not leave an unauthorized user logged in to team data.
      setSession(null);profile=null;notify();throw error;
    }
  }
  async function restore(){
    if(!configured||!session)return null;
    try{await getToken();return await fetchProfile()}
    catch(error){console.warn('Cloud sign-in needs attention:',error.message);profile=null;notify();return null}
  }
  async function signOut(){
    if(session){try{await request('/auth/v1/logout',{method:'POST'})}catch{}}
    setSession(null);profile=null;notify();
  }
  const q=id=>{if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(id)))throw authError('Invalid cloud invoice ID.');return id};
  function requireProfile(){if(!profile?.active)throw authError('Sign in to Steel Rock team sync.')}
  async function listInvoices(){
    requireProfile();
    const result=[];
    for(let offset=0;;offset+=1000){
      const batch=await request('/rest/v1/steel_rock_invoices?select=id,created_by,employee_name,invoice_number,data,created_at,updated_at,version&order=updated_at.desc,id.desc&limit=1000&offset='+offset);
      result.push(...batch);
      if(batch.length<1000)break;
    }
    return result;
  }
  async function getInvoice(id){
    requireProfile();
    const rows=await request('/rest/v1/steel_rock_invoices?select=id,created_by,employee_name,invoice_number,data,created_at,updated_at,version&id=eq.'+q(id)+'&limit=1');
    if(!rows?.length)throw authError('Invoice is not available for this account.');
    return rows[0];
  }
  async function saveInvoice(invoice){
    requireProfile();
    const data=JSON.parse(JSON.stringify(invoice));
    delete data.cloudId;delete data.cloudVersion;delete data.cloudSyncedAt;delete data.cloudOwnerId;delete data.cloudSyncPending;
    const headers={'Prefer':'return=representation'};
    let rows;
    if(invoice.cloudId){
      // Version checks prevent stale updates from overwriting newer changes.
      rows=await request('/rest/v1/steel_rock_invoices?id=eq.'+q(invoice.cloudId)+'&version=eq.'+Number(invoice.cloudVersion||0),{
        method:'PATCH',body:{data},headers
      });
      if(!rows?.length)throw authError('This invoice was changed on another device. Refresh it before editing.');
    }else{
      rows=await request('/rest/v1/steel_rock_invoices',{method:'POST',body:{data},headers});
    }
    return rows[0];
  }
  async function deleteInvoice(id,version){
    requireProfile();
    const rows=await request('/rest/v1/steel_rock_invoices?id=eq.'+q(id)+'&version=eq.'+Number(version||0),{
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
    configured,requestPhoneCode,verifyPhoneCode,normalizePhone,signOut,restore,listInvoices,getInvoice,saveInvoice,deleteInvoice,normalize,
    onChange(fn){listeners.push(fn)},get profile(){return profile},get user(){return session?.user||null}
  };
})();
