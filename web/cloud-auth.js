/* Secure Steel Rock team invoice API. Requires Supabase email login, per-user profile,
 * and server-side RLS. All active staff can read team invoices; only creators edit.
 */
(function () {
  'use strict';
  const opts=window.STEEL_ROCK_CLOUD||{};
  const base=String(opts.url||'').replace(/\/+$/,'');
  const apikey=String(opts.publishableKey||'');
  const configured=/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(base)&&apikey.length>15;
  const STORAGE='steel-rock-cloud-session-v1';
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
    if(!p?.active||!['employee','employer'].includes(p.role))throw authError('Your account is not activated for Steel Rock invoices. Ask the employer to enable it.');
    profile=p;
    notify();
    return p;
  }
  // Invitations are sent only through Supabase Auth Admin (not public signup).
  // The invite confirmation redirects back to the app with a short-lived
  // session in the URL hash; remove it from the URL as soon as it is read.
  async function acceptInvitationFromUrl(){
    if(typeof location==='undefined'||!location.hash)return false;
    const data=new URLSearchParams(location.hash.replace(/^#/,''));
    if(data.get('type')!=='invite')return false;
    const access_token=data.get('access_token'),refresh_token=data.get('refresh_token');
    if(!access_token||!refresh_token)throw authError('Invalid invitation link. Request a new email invitation.');
    history.replaceState(null,'',location.pathname+location.search);
    const expires_in=Math.max(1,Number(data.get('expires_in'))||3600);
    setSession({access_token,refresh_token,expires_at:Math.floor(Date.now()/1000)+expires_in,invite_password_pending:true});
    try{
      const user=await request('/auth/v1/user');
      if(!user?.id)throw authError('Invitation account could not be verified.');
      setSession({...session,user});
      profile=null;notify();
      return true;
    }catch(error){
      setSession(null);
      throw error;
    }
  }
  async function finishInvitation(password){
    if(!session?.invite_password_pending||!session?.user?.id)throw authError('Open your invitation link to set a password.');
    if(typeof password!=='string'||password.length<12||password.length>128)throw authError('Use a password at least 12 characters long.');
    await request('/auth/v1/user',{method:'PUT',body:{password}});
    setSession({...session,invite_password_pending:false});
    return await fetchProfile();
  }
  async function signIn(email,password){
    const response=await request('/auth/v1/token?grant_type=password',{method:'POST',body:{email,password},token:false});
    setSession({...response,expires_at:Math.floor(Date.now()/1000)+Number(response.expires_in||3600)});
    profile=null;
    try{return await fetchProfile()}catch(error){setSession(null);profile=null;notify();throw error}
  }
  async function restore(){
    if(!configured||!session)return null;
    if(session.invite_password_pending)return null;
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
    delete data.cloudId;delete data.cloudVersion;delete data.cloudSyncedAt;delete data.cloudOwnerId;delete data.cloudSyncPending;delete data.cloudSyncPending;
    const headers={'Prefer':'return=representation'};
    let rows;
    if(invoice.cloudId){
      // Optimistic concurrency prevents a second employee from silently
      // overwriting an employer edit made after this copy was loaded.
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
    configured,signIn,signOut,restore,acceptInvitationFromUrl,finishInvitation,listInvoices,getInvoice,saveInvoice,deleteInvoice,normalize,
    onChange(fn){listeners.push(fn)},get profile(){return profile},get user(){return session?.user||null},get needsInvitePassword(){return Boolean(session?.invite_password_pending)}
  };
})();
