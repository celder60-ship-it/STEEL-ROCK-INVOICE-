(function(){
  'use strict';
  const config=window.STEEL_ROCK_CLOUD||{};
  const base=String(config.url||'').replace(/\/+$/,'');
  const api=base+'/functions/v1/steel-rock-staff';
  const $=id=>document.getElementById(id);
  const appUrl='https://celder60-ship-it.github.io/STEEL-ROCK-INVOICE-/';
  let recent=null;const cloud=window.SteelRockCloud;
  function status(message,error=false){
    const p=$('status');p.textContent=message;p.className=error?'error':'good';
  }
  async function apiCall(action,args={}){
    if(cloud?.profile?.role!=='employer')throw new Error('Sign in using your normal administrator employee login.');
    const token=await cloud.getToken();
    const res=await fetch(api,{
      method:'POST',mode:'cors',cache:'no-store',credentials:'omit',
      headers:{'Content-Type':'application/json','apikey':config.publishableKey||'',Authorization:'Bearer '+token},
      body:JSON.stringify({action,...args})
    });
    let data;try{data=await res.json()}catch{data={}}
    if(!res.ok)throw new Error(data.error||('Request failed (HTTP '+res.status+').'));
    return data;
  }
  function privateMessage(item){
    return 'STEEL ROCK ENERGY SERVICES LTD.\n'+
      'Employee Invoice App Login\n\n'+
      'Employee: '+item.displayName+'\n'+
      'Employee ID: '+item.employeeId+'\n'+
      'Access Code: '+item.accessCode+'\n\n'+
      'Open the app: '+appUrl+'\n\n'+
      'Enter your Employee ID and Access Code under Shared Team Invoices. Keep your code private.';
  }
  async function copy(text){
    if(navigator.clipboard&&window.isSecureContext){
      await navigator.clipboard.writeText(text);return;
    }
    const area=document.createElement('textarea');area.value=text;
    area.style.position='fixed';area.style.top='-2000px';
    document.body.append(area);area.focus();area.select();
    const ok=document.execCommand('copy');area.remove();
    if(!ok)throw new Error('Select the text and copy manually.');
  }
  function showCredentials(item){
    recent=item;
    $('resultTitle').textContent='Login ready for '+item.displayName;
    $('resultId').textContent=item.employeeId;
    $('resultCode').textContent=item.accessCode;
    $('employeeResult').hidden=false;
    $('employeeResult').scrollIntoView({behavior:'smooth',block:'center'});
  }
  function clearCredentials(){
    recent=null;$('resultId').textContent='';$('resultCode').textContent='';
    $('employeeResult').hidden=true;
  }
  function lock(){
    recent=null;
    $('adminEntry').hidden=false;$('adminArea').hidden=true;
    clearCredentials();

  }
  function renderEmployees(list){
    const box=$('employeeList');box.replaceChildren();
    $('employeeEmpty').textContent=list.length?'':'No employees created yet. Use the generator above to add the first employee.';
    for(const e of list){
      const card=document.createElement('article');card.className='employee';
      const name=document.createElement('h3');name.textContent=e.display_name;
      const id=document.createElement('small');id.textContent=e.employee_id;
      const active=document.createElement('p');
      active.textContent=e.enabled?'Active — can access team invoices':'Disabled — team access blocked';
      active.className=e.enabled?'good':'error';
      const tools=document.createElement('div');tools.className='buttons';
      const reset=document.createElement('button');reset.type='button';
      reset.textContent='Reset access code';
      reset.onclick=async()=>{
        if(!confirm('Generate a replacement access code for '+e.display_name+'? The old code will stop working for new logins.'))return;
        reset.disabled=true;
        try{
          const output=await apiCall('reset',{employeeId:e.employee_id});
          showCredentials(output);
          status(e.isSelf?'Your new code is ready. Copy it and keep it private before signing out.':(e.isAdministrator?'Replacement administrator code generated. Share it privately with '+e.display_name+'.':'New code generated. Copy it for the employee.'));
        }catch(err){status(err.message,true)}finally{reset.disabled=false}
      };
      const toggle=document.createElement('button');toggle.type='button';
      toggle.textContent=e.enabled?'Disable account':'Enable account';
      toggle.onclick=async()=>{
        const next=e.enabled?'disable':'enable';
        if(!confirm((next==='disable'?'Block':'Restore')+' team invoice access for '+e.display_name+'?'))return;
        toggle.disabled=true;
        try{
          await apiCall(next,{employeeId:e.employee_id});
          await refresh();
          status(e.display_name+(next==='disable'?' disabled.':' enabled.'));
        }catch(err){status(err.message,true)}finally{toggle.disabled=false}
      };
      if(e.isAdministrator){
        active.textContent=(e.isProtectedAdministrator?'Original administrator':'Administrator')+(e.isSelf?' — your account':'');
        reset.textContent=e.isSelf?'Reset my access code':'Reset administrator code';
        if(e.isSelf||e.canManageRoles)tools.append(reset);
      }else{tools.append(reset,toggle);}
      if(e.canManageRoles&&!e.isProtectedAdministrator&&(e.enabled||e.isAdministrator)){
        const role=document.createElement('button');role.type='button';
        role.textContent=e.isAdministrator?'Remove administrator access':'Make administrator';
        role.onclick=async()=>{
          const action=e.isAdministrator?'demote':'promote';
          if(!confirm(action==='promote'?'Grant '+e.display_name+' access to all invoices, company financial totals and employee management?':'Return '+e.display_name+' to ordinary employee access?'))return;
          role.disabled=true;
          try{await apiCall(action,{employeeId:e.employee_id});await refresh();status(action==='promote'?e.display_name+' is now an administrator.':e.display_name+' is now an employee.');}
          catch(err){status(err.message,true)}finally{role.disabled=false}
        };
        tools.append(role);
      }
      if(e.canManageRoles&&!e.isSelf){
        const remove=document.createElement('button');remove.type='button';remove.className='danger';
        remove.textContent='Remove account';
        remove.onclick=async()=>{
          if(!confirm('Remove '+e.display_name+' from linked accounts? Their login will be disabled and they will no longer have access. All saved invoices and financial history will be preserved.'))return;
          remove.disabled=true;
          try{await apiCall('remove',{employeeId:e.employee_id});await refresh();status(e.display_name+' removed. Invoice history retained.');}
          catch(err){status(err.message,true)}finally{remove.disabled=false}
        };
        tools.append(remove);
      }
      card.append(name,id,active,tools);box.append(card);
    }
  }
  const cad=cents=>new Intl.NumberFormat('en-CA',{style:'currency',currency:'CAD'}).format(cents/100);
  function renderSummary(data){
    const count=Number(data.invoiceCount),incomplete=Number(data.incompleteCount);
    if(!Number.isSafeInteger(count)||count<0||!Number.isSafeInteger(incomplete)||incomplete<0||incomplete>count)
      throw new Error('Unrecognized invoice summary response.');
    $('invoiceAllCount').textContent=count.toLocaleString('en-CA');
    if(incomplete>0||!Number.isSafeInteger(data.subtotalCents)||!Number.isSafeInteger(data.totalCents)){
      $('invoiceAllSubtotal').textContent='—';
      $('invoiceAllBilled').textContent='—';
      $('invoiceSummaryNote').textContent=incomplete+' invoice(s) have incomplete amounts. Combined CAD totals are unavailable until those invoices are corrected.';
      return;
    }
    $('invoiceAllSubtotal').textContent=cad(data.subtotalCents);
    $('invoiceAllBilled').textContent=cad(data.totalCents);
    $('invoiceSummaryNote').textContent='Includes all employees’ uploaded shared invoices, including historical records of disabled employees. Offline/local-only invoices are excluded. Billed amounts are not payments received.';
  }
  async function refreshSummary(){
    $('invoiceSummaryNote').textContent='Loading company invoice totals…';
    const summary=await apiCall('summary');
    renderSummary(summary);
  }
  async function refresh(){
    const data=await apiCall('list');
    renderEmployees(data.employees||[]);
    // The staff generator must remain usable if the summary service is unavailable.
    try{await refreshSummary()}catch(err){
      $('invoiceAllCount').textContent='—';
      $('invoiceAllSubtotal').textContent='—';
      $('invoiceAllBilled').textContent='—';
      $('invoiceSummaryNote').textContent='Unable to load company totals: '+err.message;
    }
  }
  async function openAdmin(){
    try{
      const profile=await cloud.restore();
      if(profile?.role!=='employer'){lock();status('Only active administrators can open this page. Sign in with your normal invoice app login.',true);return;}
      await refresh();$('adminEntry').hidden=true;$('adminArea').hidden=false;
      status('Signed in as '+profile.display_name+' — Administrator.');
    }catch(err){lock();status(err.message,true)}
  }
  $('createForm').onsubmit=async event=>{
    event.preventDefault();
    const button=$('createForm').querySelector('button');
    button.disabled=true;
    status('Generating new employee credentials…');
    try{
      const item=await apiCall('create',{name:$('employeeName').value});
      $('employeeName').value='';
      showCredentials(item);
      await refresh();
      status('New employee ID created. Copy the login message before leaving.');
    }catch(err){status('Could not create employee: '+err.message,true)}
    finally{button.disabled=false}
  };
  $('copyLogin').onclick=async()=>{
    if(!recent)return;
    try{await copy(privateMessage(recent));status('Employee login message copied. You can paste and send it privately.')}
    catch(err){status(err.message,true)}
  };
  $('shareLogin').onclick=async()=>{
    if(!recent)return;
    const item=recent;
    if(!confirm('Share login details for '+item.displayName+'? Choose a private recipient; the message contains their access code.'))return;
    const text=privateMessage(item);
    try{
      if(typeof navigator.share==='function'&&(!navigator.canShare||navigator.canShare({text}))){
        await navigator.share({title:'Steel Rock employee login',text});
        status('Login share completed.');
      }else{
        await copy(text);
        status('Login message copied. Paste it into a private text or email.');
      }
    }catch(err){
      if(err?.name==='AbortError')return;
      status('Unable to share directly. Use Copy employee login message instead.',true);
    }
  };
  $('hideLogin').onclick=()=>{clearCredentials();status('Employee access code hidden.')};
  $('refresh').onclick=()=>refresh().then(()=>status('Employee accounts refreshed.')).catch(err=>status(err.message,true));
  $('refreshSummary').onclick=()=>refreshSummary()
    .catch(err=>{$('invoiceSummaryNote').textContent='Unable to load company totals: '+err.message;});
  $('adminSignOut').onclick=async()=>{await cloud.signOut();location.href='../';};
  let refreshingCompany=false;
  async function refreshVisibleSummary(){
    if(refreshingCompany||cloud?.profile?.role!=='employer'||!cloud.profile.active||$('adminArea').hidden||document.visibilityState!=='visible'||navigator.onLine===false)return;
    refreshingCompany=true;
    try{await refreshSummary()}catch(err){$('invoiceSummaryNote').textContent='Could not refresh company totals: '+err.message}finally{refreshingCompany=false}
  }
  window.addEventListener('focus',refreshVisibleSummary);
  window.addEventListener('online',refreshVisibleSummary);
  document.addEventListener('visibilitychange',refreshVisibleSummary);
  setInterval(refreshVisibleSummary,15000);
  openAdmin();
})();
