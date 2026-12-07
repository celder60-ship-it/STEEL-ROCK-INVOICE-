/* Extends the existing invoice editor without changing its editable paper.
 * Signed-in employees sync on Save; employers can edit any authorized invoice.
 */
(function () {
  'use strict';
  const cloud=window.SteelRockCloud;
  const status=document.querySelector('#cloudStatus');
  const login=document.querySelector('#cloudLogin');
  const connected=document.querySelector('#cloudConnected');
  const identity=document.querySelector('#cloudIdentity');
  const employee=document.querySelector('#employee-name');
  const employerLink=document.querySelector('#employerLink');
  if(!cloud)return;
  function message(v){status.textContent=v}
  function signed(){
    const p=cloud.profile;
    login.hidden=Boolean(p);
    connected.hidden=!p;
    employee.readOnly=Boolean(p);
    if(p){
      identity.textContent=p.display_name+' · '+(p.role==='employer'?'Employer':'Employee');
      employerLink.hidden=p.role!=='employer';
      message('Team sync active. Save invoice to send it to the employer.');
      if(!current.cloudId&&!db.invoices.some(i=>i.id===current.id)){
        current.employeeName=p.display_name;
        employee.value=p.display_name;
      }
    }else{
      employerLink.hidden=true;
      if(cloud.configured)message('Sign in to share saved invoices with the employer.');
    }
  }
  function merge(row,{force=false}={}){
    const inv=cloud.normalize(row);
    if(!inv.id||typeof inv.id!=='string')inv.id=row.id;
    const idx=db.invoices.findIndex(i=>i.cloudId===row.id || i.id===inv.id);
    if(idx>=0&&db.invoices[idx].cloudSyncPending&&!force)return db.invoices[idx];
    if(idx>=0)db.invoices[idx]=inv;
    else db.invoices.unshift(inv);
    return inv;
  }
  const ownSave=document.querySelector('#save').onclick;
  document.querySelector('#save').onclick=async()=>{
    if(cloud.profile&&!current.cloudId){
      current.employeeName=cloud.profile.display_name;
      employee.value=current.employeeName;
    }
    if(!current.number.trim()){toast('Enter an invoice number first.');return}
    if(cloud.profile){
      current.cloudSyncPending=true;
      // Server allocates a globally unique invoice number on first upload.
      // Bypass the old local-only duplicate-number rule for signed-in users.
      const idx=db.invoices.findIndex(i=>i.id===current.id);
      if(idx>=0)db.invoices[idx]=structuredClone(current);
      else db.invoices.unshift(structuredClone(current));
      persist();savedList();
    }else{
      ownSave();
    }
    if(!cloud.profile){
      if(cloud.configured)message('Saved on this device only. Sign in to send to employer.');
      return;
    }
    const button=document.querySelector('#save');
    button.disabled=true;
    message('Sending saved invoice to employer…');
    try{
      const row=await cloud.saveInvoice(current);
      const inv=merge(row,{force:true});
      current=inv;
      persist();render();signed();
      message('Cloud synced · Invoice '+inv.number+' · '+inv.employeeName);
      toast('Invoice sent to employer and saved');
    }catch(error){
      console.error(error);
      message('Local save only — cloud sync failed: '+error.message);
      toast('Saved locally only. Retry Save to send to employer.');
    }finally{button.disabled=false}
  };
  const ownNew=document.querySelector('#new').onclick;
  document.querySelector('#new').onclick=()=>{
    const before=current.id;ownNew();
    if(cloud.profile&&current.id!==before){
      current.employeeName=cloud.profile.display_name;
      employee.value=current.employeeName;persist();
    }
  };
  const ownDuplicate=document.querySelector('#duplicate').onclick;
  document.querySelector('#duplicate').onclick=()=>{
    ownDuplicate();
    // Duplicating must CREATE a new remote record, not overwrite the source.
    delete current.cloudId;delete current.cloudVersion;delete current.cloudSyncedAt;
    if(cloud.profile)current.employeeName=cloud.profile.display_name;
    render();persist();
  };
  const ownDelete=document.querySelector('#delete').onclick;
  document.querySelector('#delete').onclick=async()=>{
    if(!current.cloudId){ownDelete();return}
    if(!cloud.profile){toast('Sign in to delete a cloud invoice.');return}
    if(!confirm('Delete this invoice from the shared employer database and this device?'))return;
    try{
      await cloud.deleteInvoice(current.cloudId,current.cloudVersion);
      db.invoices=db.invoices.filter(i=>i.id!==current.id&&i.cloudId!==current.cloudId);
      current=fresh();render();persist();signed();toast('Invoice deleted from team records');
    }catch(error){message('Delete failed: '+error.message);toast('Cloud delete failed. Nothing was removed.')}
  };
  async function refresh(){
    if(!cloud.profile)return;
    message('Loading team invoices…');
    try{
      const rows=await cloud.listInvoices();
      for(const row of rows)merge(row);
      savedList();persist();
      message(rows.length+' team invoice'+(rows.length===1?'':'s')+' available · Last refreshed '+new Date().toLocaleTimeString());
      return rows;
    }catch(error){message('Refresh failed: '+error.message);throw error}
  }
  async function loadRequested(){
    const params=new URLSearchParams(location.search);
    const id=params.get('cloudInvoice');
    if(id){
      const row=await cloud.getInvoice(id);
      current=cloud.normalize(row);
      if(typeof current.id!=='string')current.id=row.id;
      render();persist();signed();
      toast('Cloud invoice loaded. Save changes to sync them.');
    }else if(params.get('new')==='1'){
      current=fresh();current.employeeName=cloud.profile.display_name;
      render();persist();signed();
    }
  }
  login.addEventListener('submit',async e=>{
    e.preventDefault();
    const button=login.querySelector('button');
    button.disabled=true;
    message('Signing in…');
    try{
      await cloud.signIn(document.querySelector('#cloudEmail').value.trim(),
                         document.querySelector('#cloudPassword').value);
      document.querySelector('#cloudPassword').value='';
      signed();await refresh();await loadRequested();
    }catch(error){message('Sign-in failed: '+error.message)}
    finally{button.disabled=false}
  });
  document.querySelector('#cloudRefresh').onclick=()=>refresh().catch(()=>{});
  document.querySelector('#cloudUpload').onclick=async()=>{
    if(!cloud.profile)return;
    const unsynced=db.invoices.filter(i=>!i.cloudId);
    if(!unsynced.length){toast('No local-only invoices to upload.');return}
    if(!confirm('Upload '+unsynced.length+' local invoice(s)? New cloud invoice numbers will be assigned to avoid duplicate employee invoice numbers.'))return;
    let sent=0;
    for(const inv of unsynced){
      try{
        inv.employeeName=cloud.profile.display_name;
        const row=await cloud.saveInvoice(inv);
        merge(row,{force:true});sent++;
      }catch(error){message('Uploaded '+sent+' of '+unsynced.length+'. '+error.message);break}
    }
    if(current&&!current.cloudId){
      const updated=db.invoices.find(i=>i.id===current.id);
      if(updated){current=updated;render()}
    }
    persist();savedList();toast(sent+' invoice(s) uploaded to employer');
  };
  document.querySelector('#cloudLogout').onclick=async()=>{
    await cloud.signOut();
    // Clear locally cached shared records on sign-out to reduce accidental
    // exposure between employees on the same phone.
    db.invoices=db.invoices.filter(i=>!i.cloudId);
    if(current.cloudId)current=fresh();
    employee.readOnly=false;
    render();persist();signed();
    message('Signed out. Remaining unsynced invoices stay on this device.');
  };
  async function init(){
    if(!cloud.configured){
      login.hidden=true;connected.hidden=true;
      message('Team sync is not configured yet. Invoices stay on this device until the company connects its secure database.');
      signed();
      return;
    }
    signed();
    const p=await cloud.restore();
    signed();
    if(p){
      try{await refresh();await loadRequested()}catch(error){message('Cloud update failed: '+error.message)}
    }
  }
  cloud.onChange(signed);
  init().catch(error=>message('Cloud setup error: '+error.message));
})();
