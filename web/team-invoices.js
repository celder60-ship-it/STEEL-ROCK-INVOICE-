/* Steel Rock shared team invoices. All authenticated staff may view invoices.
 * Only the employee who created an invoice can change/delete it; RLS enforces it.
 * The original paper editor and PDF/PNG exports remain unchanged.
 */
(function(){
 'use strict';
 const cloud=window.SteelRockCloud;
 if(!cloud)return;
 const $=id=>document.getElementById(id);
 const status=$('teamStatus'),list=$('teamList');
 let teamRows=[],busy=false,codeRequested=false,lastSentAt=0,requestedNumber='';
 const mine=inv=>Boolean(cloud.profile&&cloud.user?.id&&inv.cloudOwnerId===cloud.user.id);
 const readonly=()=>Boolean(current.cloudId&&!mine(current));
 function tell(message){status.textContent=message}
 function lockEditor(){
   const viewOnly=readonly();
   document.querySelectorAll('.paper input,.paper textarea,.paper select,.paper button').forEach(e=>e.disabled=viewOnly);
   for(const id of ['save','delete','add','remove-last','add-fuel','copy-description','undo-description','settings']){
     const e=$(id);if(e)e.disabled=viewOnly;
   }
   $('employee-name').readOnly=Boolean(cloud.profile)||viewOnly;
   // A colleague's invoice remains printable/exportable even when not editable.
   if(viewOnly)$('status').textContent='Team invoice · view only · original employee can edit';
 }
 window.steelRockTeamReadOnly=lockEditor;
 function setup(){
   const active=Boolean(cloud.profile);
   $('teamLogin').hidden=active||codeRequested;
   $('teamVerify').hidden=active||!codeRequested;
   $('teamAccount').hidden=!active;
   if(active){
     codeRequested=false;
     $('teamIdentity').textContent='Signed in: '+cloud.profile.display_name;
     if(!current.cloudId&&!String(current.employeeName||'').trim()){
       current.employeeName=cloud.profile.display_name;
       $('employee-name').value=current.employeeName;
       db.employeeName=current.employeeName;
       persist();
     }
     tell('Shared invoice library connected.');
   }else if(codeRequested){
     tell('Enter the six-digit code sent to your mobile phone.');
   }else tell('Sign in with your approved mobile number to see everyone’s shared invoices.');
   lockEditor();
 }
 function savedLocal(inv){
   const index=db.invoices.findIndex(i=>i.id===inv.id || (inv.cloudId&&i.cloudId===inv.cloudId));
   if(index<0)db.invoices.unshift(structuredClone(inv));
   else db.invoices[index]=structuredClone(inv);
   persist();savedList();
 }
 function showTeam(){
   list.replaceChildren();
   const query=$('teamSearch').value.trim().toLowerCase();
   const visible=teamRows.filter(row=>[row.employee_name,row.invoice_number,row.data?.customer,row.data?.date,row.data?.location]
     .some(v=>String(v||'').toLowerCase().includes(query)));
   $('teamCount').textContent=teamRows.length+' team invoice'+(teamRows.length===1?'':'s')+' · '+visible.length+' shown';
   if(!visible.length){
     const p=document.createElement('p');p.className='hint';
     p.textContent=teamRows.length?'No matching shared invoices.':'No team invoices uploaded yet.';
     list.append(p);return;
   }
   for(const row of visible){
     const b=document.createElement('button');b.type='button';
     const title=document.createElement('b');title.textContent='Invoice '+row.invoice_number;
     const info=document.createElement('small');info.textContent=(row.data?.customer||'No customer')+' · '+(row.data?.date||'No date');
     const who=document.createElement('small');
     who.textContent='Employee: '+(row.employee_name||'Unassigned')+(row.created_by===cloud.user?.id?' · Yours':' · View only');
     b.append(title,info,who);
     b.onclick=()=>openTeam(row);list.append(b);
   }
 }
 function openTeam(row){
   const pending=db.invoices.find(inv=>inv.cloudId===row.id&&inv.cloudSyncPending);
   if(pending&&!confirm('You have unsent local changes to this invoice. Open the shared version instead?'))return;
   if(!confirm('Open team invoice '+row.invoice_number+'? Your current draft will be replaced. Save it first if needed.'))return;
   current=cloud.normalize(row);if(!current.id)current.id=row.id;
   render();persist();lockEditor();
   toast(mine(current)?'Your shared invoice is ready to edit.':'Team invoice opened in view-only mode.');
   window.scrollTo({top:0,behavior:'smooth'});
 }
 async function refresh(){
   if(!cloud.profile)return;
   tell('Loading everyone’s invoices…');
   try{
     teamRows=await cloud.listInvoices();
     showTeam();
     tell('Team invoices updated · '+new Date().toLocaleTimeString());
   }catch(error){tell('Could not refresh shared invoices: '+error.message);console.error(error)}
 }
 const oldSave=$('save').onclick;
 $('save').onclick=async()=>{
   if(readonly()){toast('Only the employee who created this invoice can edit it.');return}
   if(!cloud.profile){oldSave();return}
   if(!String(current.number||'').trim()){toast('Enter an invoice number.');return}
   current.employeeName=cloud.profile.display_name;
   db.employeeName=current.employeeName;
   $('employee-name').value=current.employeeName;
   current.cloudSyncPending=true;
   savedLocal(current);
   const button=$('save');button.disabled=true;
   tell('Saving invoice to the shared team library…');
   try{
     const row=await cloud.saveInvoice(current);
     const synced=cloud.normalize(row);
     if(!synced.id)synced.id=current.id;
     const at=db.invoices.findIndex(i=>i.id===synced.id||i.cloudId===row.id);
     if(at>=0)db.invoices[at]=structuredClone(synced);
     else db.invoices.unshift(structuredClone(synced));
     current=synced;
     persist();render();
     const rowAt=teamRows.findIndex(i=>i.id===row.id);
     if(rowAt>=0)teamRows[rowAt]=row;else teamRows.unshift(row);
     showTeam();
     tell('Saved to team library · Invoice '+row.invoice_number);
     toast('Invoice saved for the whole team');
   }catch(error){
     console.error(error);
     tell('Saved on this device; team upload pending: '+error.message);
     toast('Saved locally. Tap Save again when connected.');
     savedList();
   }finally{button.disabled=false;lockEditor()}
 };
 const oldDelete=$('delete').onclick;
 $('delete').onclick=async()=>{
   if(!current.cloudId){oldDelete();return}
   if(!mine(current)){toast('You can only delete your own invoices.');return}
   if(!confirm('Delete this invoice for everyone on the team? This cannot be undone.'))return;
   try{
     await cloud.deleteInvoice(current.cloudId,current.cloudVersion);
     teamRows=teamRows.filter(r=>r.id!==current.cloudId);
     db.invoices=db.invoices.filter(i=>i.id!==current.id&&i.cloudId!==current.cloudId);
     current=fresh();current.employeeName=cloud.profile.display_name;
     render();persist();showTeam();toast('Shared invoice deleted.');
   }catch(error){tell('Could not delete invoice: '+error.message);toast('Delete failed; invoice not removed.')}
 };
 const oldNew=$('new').onclick;
 $('new').onclick=()=>{
   const prior=current.id;oldNew();
   if(current.id!==prior&&cloud.profile){
     current.employeeName=cloud.profile.display_name;
     render();persist();
   }
 };
 const oldDuplicate=$('duplicate').onclick;
 $('duplicate').onclick=()=>{
   oldDuplicate();
   for(const property of ['cloudId','cloudOwnerId','cloudVersion','cloudSyncedAt','cloudSyncPending'])delete current[property];
   if(cloud.profile)current.employeeName=cloud.profile.display_name;
   render();persist();
 };
 async function requestCode(){
   if(busy)return;
   if(Date.now()-lastSentAt<60000){
     tell('Please allow at least 60 seconds between SMS code requests.');
     return;
   }
   busy=true;
   const send=$('teamLogin').querySelector('button');
   const retry=$('teamSendAgain');
   send.disabled=true;retry.disabled=true;
   tell('Requesting your SMS code…');
   try{
     requestedNumber=await cloud.requestPhoneCode($('teamPhone').value);
     lastSentAt=Date.now();
     codeRequested=true;
     $('teamSentNumber').textContent=requestedNumber.replace(/.(?=.{4})/g,'•');
     $('teamCode').value='';
     setup();
     $('teamCode').focus();
   }catch(error){
     tell('Unable to send SMS: '+error.message+'. Ask the administrator to enable Phone authentication and an SMS provider.');
   }finally{busy=false;send.disabled=false;retry.disabled=false}
 }
 $('teamLogin').onsubmit=e=>{e.preventDefault();requestCode()};
 $('teamVerify').onsubmit=async e=>{
   e.preventDefault();
   if(busy)return;
   busy=true;
   const button=$('teamVerify').querySelector('button[type=submit]');
   button.disabled=true;
   tell('Verifying SMS code…');
   try{
     await cloud.verifyPhoneCode($('teamCode').value);
     codeRequested=false;requestedNumber='';
     $('teamCode').value='';
     setup();
     await refresh();
     toast('Phone verified. Team invoices are available.');
   }catch(error){
     if(error.message.includes('not approved')){
       codeRequested=false;requestedNumber='';
       setup();
     }
     tell('Could not sign in: '+error.message);
   }finally{busy=false;button.disabled=false}
 };
 $('teamSendAgain').onclick=()=>requestCode();
 $('teamUseOtherPhone').onclick=()=>{
   codeRequested=false;requestedNumber='';
   $('teamCode').value='';
   setup();
 };
 $('teamRefresh').onclick=refresh;
 $('teamSearch').oninput=showTeam;
 $('teamUpload').onclick=async()=>{
   if(!cloud.profile)return;
   const records=db.invoices.filter(i=>!i.cloudId||i.cloudSyncPending).filter(i=>!i.cloudId||mine(i));
   if(!records.length){toast('All your local invoices are already uploaded.');return}
   if(!confirm('Upload '+records.length+' local invoice(s) as '+cloud.profile.display_name+'? Each newly uploaded invoice will receive its own unique team invoice number.'))return;
   let done=0;
   for(const inv of records){
     try{
       const copy=structuredClone(inv);copy.employeeName=cloud.profile.display_name;
       const row=await cloud.saveInvoice(copy);
       const synced=cloud.normalize(row);if(!synced.id)synced.id=copy.id;
       const index=db.invoices.findIndex(x=>x.id===copy.id||x.cloudId===row.id);
       if(index>=0)db.invoices[index]=synced;
       else db.invoices.unshift(synced);
       if(current.id===copy.id)current=synced;
       done++;
     }catch(error){tell('Uploaded '+done+' of '+records.length+' invoices. '+error.message);break}
   }
   persist();render();await refresh();toast(done+' invoice(s) shared with your team');
 };
 $('teamSignOut').onclick=async()=>{
   if(db.invoices.some(i=>i.cloudSyncPending)&&!confirm('Some invoice changes have not uploaded. Sign out anyway?'))return;
   await cloud.signOut();
   teamRows=[];list.replaceChildren();
   // Do not leave team-only copies available without an authenticated session.
   db.invoices=db.invoices.filter(i=>!i.cloudId||i.cloudSyncPending);
   if(current.cloudId&&!current.cloudSyncPending)current=fresh();
   render();persist();setup();
   toast('Signed out. Unsynced local invoices remain on this phone.');
 };
 cloud.onChange(setup);
 (async()=>{
   if(!cloud.configured){
     $('teamLogin').hidden=true;
     tell('Team service has not been configured. Local invoices continue working.');
     return;
   }
   await cloud.restore();
   setup();
   if(cloud.profile)await refresh();
 })().catch(err=>{tell('Team sign-in needs attention: '+err.message);console.error(err)});
})();
