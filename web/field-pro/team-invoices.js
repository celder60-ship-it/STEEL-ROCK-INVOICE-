/* Field Invoice Pro shared team invoices. All authenticated staff may view invoices.
 * Only the employee who created an invoice can change/delete it; RLS enforces it.
 * The original paper editor and PDF/PNG exports remain unchanged.
 */
(function(){
 'use strict';
 const cloud=window.SteelRockCloud;
 if(!cloud)return;
 const $=id=>document.getElementById(id);
 const status=$('teamStatus'),list=$('teamList');
 let teamRows=[],linkedEmployees=[],selectedEmployee=null,busy=false;
 let lastLibraryRefresh=0,libraryLoading=false,libraryError='',libraryRevision=0;
 let selectingTicket=false,selectedTicketIds=new Set(),visibleDeleteRows=[];
 let selectingPDF=false,selectedPDFIds=new Set(),pdfBusy=false,visiblePDFRows=[];
 const mine=inv=>Boolean(cloud.profile&&cloud.user?.id&&inv.cloudOwnerId===cloud.user.id);
 const isAdmin=()=>cloud.profile?.active===true&&cloud.profile.role==='employer';
 const canEdit=inv=>mine(inv)||isAdmin();
 const readonly=()=>Boolean(!cloud.profile?.active||(current.cloudId&&!canEdit(current))||(!current.cloudId&&current.autoSaveOwnerId&&current.autoSaveOwnerId!==cloud.user?.id));
 function tell(message){status.textContent=message;const login=$('loginStatus');if(login)login.textContent=message}
 function lockEditor(){
   const viewOnly=readonly();
   document.querySelectorAll('.paper input,.paper textarea,.paper select,.paper button').forEach(e=>e.disabled=viewOnly);
   document.querySelectorAll('[data-b]').forEach(e=>e.readOnly=true);
   for(const id of ['save','delete','add','remove-last','add-fuel','add-hotel','copy-description','undo-description','settings']){
     const e=$(id);if(e)e.disabled=viewOnly;
   }
   $('delete').disabled=viewOnly||Boolean(current.cloudId&&!mine(current));
   $('dockSave').disabled=viewOnly;
   // The printed/display name is separate from the immutable account owner.
   const nameEditable=Boolean(cloud.profile?.active&&!viewOnly&&ownLocal(current));
    $('employee-name').readOnly=!nameEditable;
    $('saveInvoiceName').disabled=!nameEditable;
    $('useMyInvoiceName').disabled=!nameEditable||Boolean(current.cloudId&&!mine(current));
    $('employeeNameTicket').textContent='Editing ticket '+(current.number||'Not assigned')+' · Owner: '+(current.employeeName||cloud.profile?.display_name||'Unassigned');
    if(!nameEditable)$('employeeNameStatus').textContent='Open your own ticket to change its name. Administrators can edit the printed name on shared invoices.';
   // A colleague's invoice remains printable/exportable even when not editable.
   if(viewOnly)$('status').textContent='Team invoice · view only · original employee or administrator can edit';
   else if(current.cloudId&&!mine(current)&&isAdmin())$('status').textContent='Administrator editing · '+current.employeeName+' · original employee retained';
 }
 window.steelRockTeamReadOnly=lockEditor;
 let reconnectTimer=null,waitingForSession=false,initializingSession=true,lastAccount=null;
 function setup(){
   const active=Boolean(cloud.profile?.active);
   const account=active?cloud.user?.id:null;
   const switched=lastAccount!==account;
   if(switched){lastAccount=account;openRequest++;refreshRequest++;libraryLoading=false;lastLibraryRefresh=0;libraryError='';teamRows=[];linkedEmployees=[];selectedEmployee=null;selectingTicket=false;selectedTicketIds.clear();selectingPDF=false;selectedPDFIds.clear();list.replaceChildren();$('teamEmployeeBubbles').replaceChildren();}
   window.FieldProWorkspace.switchAccount(account,cloud.company);
   const recovering=!active&&cloud.hasSession&&['retry','restoring'].includes(cloud.restoreState);
   const recovered=active&&waitingForSession;
   waitingForSession=recovering;
   clearTimeout(reconnectTimer);
   if(recovering)reconnectTimer=setTimeout(()=>{void retrySavedSession()},5000);
   if(active&&((current.cloudId&&!canEdit(current))||(!current.cloudId&&((current.autoSaveOwnerId&&current.autoSaveOwnerId!==account)||(!current.autoSaveOwnerId&&current.employeeName&&String(current.employeeName).trim().toLowerCase()!==String(cloud.profile.display_name).trim().toLowerCase()))))){current=fresh();current.employeeName=cloud.profile.display_name;render();persist()}
   $('teamLogin').hidden=active||recovering;
   $('teamAccount').hidden=!active;
   $('sessionRecovery').hidden=!recovering;
   if(active){
     // Before fetching the library, correct empty automatic drafts using this account's start.
     const blank=!current.cloudId&&(!current.manualTicketNumber||current.autoTicketNumber)&&!meaningful(current)&&!db.invoices.some(i=>i.id===current.id);
     if(blank){current.business=structuredClone(db.business);current.gst=Number(db.business.gstRate??5);current.number=nextNumber(null,teamRows);current.employeeName=cloud.profile.display_name;current.autoSaveOwnerId=account;render();persist()}
     $('teamIdentity').textContent='Signed in: '+cloud.profile.display_name;
     if(!current.cloudId&&!String(current.employeeName||'').trim()){
       current.employeeName=cloud.profile.display_name;
       $('employee-name').value=current.employeeName;
       db.employeeName=current.employeeName;
       persist();
     }
     tell('Shared invoice library connected.');
   }else tell(recovering?'Restoring your saved login. Check your internet connection; the app will retry automatically.':'Enter your invited email and password to view the team invoice library.');
   window.SteelRockUI?.setAuthenticated(active,cloud.profile?.display_name);
   lockEditor();
   if(switched){uploadBackoff.clear();savedList();}
   updatePendingUploadLabel();if(active)schedulePendingUpload();
   if(active&&(recovered||switched)&&!initializingSession){void refresh().then(()=>window.SteelRockAutoSave?.changed())}
 }
 async function retrySavedSession(){
   if(!cloud.hasSession||cloud.profile)return;
   $('retrySession').disabled=true;
   try{await cloud.restore();setup()}finally{$('retrySession').disabled=false}
 }
 $('retrySession').onclick=retrySavedSession;
 $('useDifferentLogin').onclick=async()=>{
   if(!(await window.SteelRockQuestion('Sign out of the saved login and enter a different email?',{ok:'Sign out'})))return;
   clearTimeout(reconnectTimer);await cloud.signOut();setup();
 };
 function savedLocal(inv){
   const index=db.invoices.findIndex(i=>i.id===inv.id || (inv.cloudId&&i.cloudId===inv.cloudId));
   if(index<0)db.invoices.unshift(structuredClone(inv));
   else db.invoices[index]=structuredClone(inv);
   persist();savedList();
 }
 // Employee bubbles come from the permission-limited directory, including
 // newly linked staff who have not created an invoice yet. We also keep
 // historic invoice creators visible even if they are no longer enabled.
 function employeesWithCounts(){
   const people=new Map();
   for(const e of linkedEmployees){
     if(!isAdmin()&&e.auth_user_id!==cloud.user?.id)continue;
     if(typeof e.auth_user_id!=='string')continue;
     people.set(e.auth_user_id,{
       userId:e.auth_user_id,name:String(e.display_name||'Employee'),
       count:0,linked:true
     });
   }
   for(const row of teamRows){
     if(typeof row.created_by!=='string')continue;
     if(!people.has(row.created_by)){
       people.set(row.created_by,{
         userId:row.created_by,name:String(row.employee_name||'Former employee'),
         count:0,linked:false
       });
     }
     people.get(row.created_by).count++;
   }
   const ownId=cloud.user?.id;
   if(ownId&&!people.has(ownId)&&cloud.profile){
     people.set(ownId,{
       userId:ownId,name:cloud.profile.display_name,
       count:0,linked:true
     });
   }
   return [...people.values()].sort((a,b)=>
     a.name.localeCompare(b.name,undefined,{sensitivity:'base'})||
     a.userId.localeCompare(b.userId)
   );
 }
 function initials(name){
   const parts=String(name||'').trim().split(/\s+/).filter(Boolean);
   return parts.length>1?(parts[0][0]+parts[parts.length-1][0]).toUpperCase():
     (parts[0]||'?').slice(0,2).toUpperCase();
 }
 function renderEmployeeBubbles(){
   const people=employeesWithCounts();
   if(selectedEmployee&&!people.some(e=>e.userId===selectedEmployee))selectedEmployee=null;
   const area=$('teamEmployeeBubbles');area.replaceChildren();
   const total=teamRows.length;
   $('teamEmployeesSummary').textContent=people.length+' linked or historical employee'+
     (people.length===1?'':'s');
   function bubble({userId,name,count}){
     const button=document.createElement('button');
     button.type='button';button.className='employee-bubble';
     button.dataset.employeeId=userId===null?'all':userId;
     const selected=selectedEmployee===userId;
     button.setAttribute('aria-pressed',String(selected));
     button.setAttribute('aria-label',
       name+': '+count+' invoice'+(count===1?'':'s')+'. Tap to view.');
     const avatar=document.createElement('span');avatar.className='employee-avatar';
     avatar.textContent=userId===null?'ALL':initials(name);
     const label=document.createElement('span');label.className='employee-label';
     label.textContent=name;
     const amount=document.createElement('span');amount.className='employee-invoices';
     amount.textContent=count+' invoice'+(count===1?'':'s');
     button.append(avatar,label,amount);
     button.onclick=()=>{
       selectedEmployee=userId;
       selectingTicket=false;selectedTicketIds.clear();
       $('teamSearch').value='';
       showTeam();
     };
     area.append(button);
   }
   if(isAdmin())bubble({userId:null,name:'All employees',count:total});
   for(const person of people)bubble(person);
 }
 function workDateLabel(value){
   const date=String(value||'').trim();
   if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return date||'Date not set';
   const stamp=Date.parse(date+'T12:00:00Z');
   return Number.isFinite(stamp)?
     new Intl.DateTimeFormat('en-CA',{timeZone:'UTC',year:'numeric',month:'short',day:'numeric'}).format(new Date(stamp)):
     date;
 }
 function updateMenuInvoiceCount(){
   const el=$('menuInvoiceCount');
   if(!el)return;
   const userId=cloud.user?.id;
   if(!userId){el.textContent='Sign in to see invoices';return}
   const count=teamRows.filter(row=>row.created_by===userId).length;
   el.textContent=count+' shared invoice'+(count===1?'':'s');
 }
 // Counts reflect saved invoices only: shared records created by this employee,
 // plus distinct local-only invoices. Drafts and colleagues' invoices are excluded.
 function savedInvoiceSubtotalCents(inv){
   if(!Array.isArray(inv?.rows))return null;
   try{
     const amount=inv.rows.reduce((sum,row,index)=>sum+lineCents(inv,index),0);
     return Number.isSafeInteger(amount)?amount:null;
   }catch(error){return null}
 }
 function updateDashboard(){
   const userId=cloud.user?.id,profile=cloud.profile;
   if(!userId||!profile)return;
   const ownShared=teamRows.filter(row=>row.created_by===userId);
   // A local backup may be missing cloudId even when the same document exists
   // in the shared library. Match stable IDs and the exact number/date before
   // counting local-only copies to avoid overstating invoiced revenue.
   const localOnly=db.invoices.filter(i=>
     !i.cloudId&&String(i.employeeName||'').trim().toLocaleLowerCase()===
       String(profile.display_name||'').trim().toLocaleLowerCase()&&
     !ownShared.some(row=>
       (i.id&&row.data?.id===i.id)||
       (i.number&&String(i.number)===String(row.invoice_number)&&
         i.date&&String(i.date)===String(row.data?.date))));
   const ownInvoices=[...ownShared.map(row=>row.data),...localOnly];
   const month=new Date();
   const currentMonth=String(month.getFullYear())+'-'+String(month.getMonth()+1).padStart(2,'0');
   const thisMonth=ownInvoices.filter(invoice=>String(invoice?.date||'').slice(0,7)===currentMonth);
   const moneySum=records=>{
     let cents=0,missing=0;
     for(const invoice of records){
       const value=savedInvoiceSubtotalCents(invoice);
       if(value===null)missing++;else cents+=value;
     }
     return {cents,missing};
   };
   const financial=document.querySelector('.dashboard-revenue');
   if(financial)financial.hidden=!isAdmin();
   // Company totals reflect all uploaded invoices, not a device-specific partial total.
   const teamInvoices=[...new Map(teamRows.map(row=>[row.id,row.data])).values()];
   const teamMonth=teamInvoices.filter(invoice=>String(invoice?.date||'').slice(0,7)===currentMonth);
   const allMoney=isAdmin()?moneySum(teamInvoices):{cents:0,missing:0};
   const monthMoney=isAdmin()?moneySum(teamMonth):{cents:0,missing:0};
   const cad=cents=>new Intl.NumberFormat('en-CA',{style:'currency',currency:'CAD'}).format(cents/100);
   const set=(id,value)=>{const el=$(id);if(el)el.textContent=String(value)};
   set('myInvoiceTotal',ownInvoices.length);
   set('mySharedTotal',ownShared.length);
   set('myMonthTotal',thisMonth.length);
   set('myInvoicedTotal',!isAdmin()||!lastLibraryRefresh||allMoney.missing?'—':cad(allMoney.cents));
   set('myMonthInvoiced',!isAdmin()||!lastLibraryRefresh||monthMoney.missing?'—':cad(monthMoney.cents));
   const warning=allMoney.missing?
     allMoney.missing+' invoice'+(allMoney.missing===1?'':'s')+' missing valid line items: amount totals unavailable.':
     '';
   const pending=db.invoices.filter(i=>ownLocal(i)&&(!i.cloudId||i.cloudSyncPending)).length;
   const state=libraryLoading?'Refreshing company totals… ':libraryError?'Could not refresh: '+libraryError+'. ':'';
   const stamp=lastLibraryRefresh?'Last synced '+new Date(lastLibraryRefresh).toLocaleTimeString()+'. ':'Not yet synced. ';
   set('dashboardStatus',isAdmin()?state+stamp+teamInvoices.length+' uploaded company invoices included. '+(pending?pending+' local invoice(s) or changes waiting to upload. ':'')+warning+' Before GST; invoiced revenue, not payments received.':'Your saved invoice counts. Financial summaries are administrator-only.');
   const refreshButton=$('refreshCompanyTotals');if(refreshButton){refreshButton.hidden=!isAdmin();refreshButton.disabled=libraryLoading;refreshButton.textContent=libraryLoading?'Refreshing…':'Refresh company totals';}
 }
 window.SteelRockDashboard={refresh:updateDashboard};
 function syncTicketSelection(visible){
   const selectable=visible.filter(row=>row.created_by===cloud.user?.id);
   visiblePDFRows=visible.filter(row=>cloud.profile?.active&&(isAdmin()||row.created_by===cloud.user?.id));
   const allowed=new Set(teamRows.filter(row=>cloud.profile?.active&&(isAdmin()||row.created_by===cloud.user?.id)).map(row=>row.id));
   for(const id of selectedPDFIds)if(!allowed.has(id))selectedPDFIds.delete(id);
   $('teamSelectPDF').hidden=selectingTicket||!visiblePDFRows.length;
   $('teamSelectPDF').textContent=selectingPDF?'Cancel PDF selection':'Save Invoice to PDF';
   $('teamSelectPDF').disabled=pdfBusy;
   $('teamSelectAllPDF').hidden=!selectingPDF;
   $('teamSelectAllPDF').disabled=pdfBusy||!visiblePDFRows.length;
   $('teamSelectAllPDF').textContent=visiblePDFRows.length&&visiblePDFRows.every(r=>selectedPDFIds.has(r.id))?'Clear visible selection':'Select all shown';
   $('teamSaveSelectedPDF').hidden=!selectingPDF;
   $('teamSaveSelectedPDF').disabled=pdfBusy||!selectedPDFIds.size;
   if(!pdfBusy)$('teamSaveSelectedPDF').textContent='Save Selected PDF ('+selectedPDFIds.size+')';
   $('teamPDFLabel').hidden=!selectingPDF;
   $('teamPDFLabel').textContent=selectedPDFIds.size+' invoice(s) selected for one PDF. Selections stay when switching employee folders.';

   const ownIds=new Set(teamRows.filter(row=>row.created_by===cloud.user?.id).map(row=>row.id));
   visibleDeleteRows=selectable;
   for(const id of selectedTicketIds)if(!ownIds.has(id))selectedTicketIds.delete(id);
   $('teamSelectInvoice').hidden=selectingPDF||(!selectingTicket&&!selectable.length);
   $('teamSelectInvoice').disabled=deletingTicket;
   $('teamSelectInvoice').textContent=selectingTicket?'Cancel selection':'Delete invoices';
   $('teamSelectAllDelete').hidden=!selectingTicket;
   $('teamSelectAllDelete').disabled=deletingTicket||!selectable.length;
   $('teamSelectAllDelete').textContent=selectable.length&&selectable.every(row=>selectedTicketIds.has(row.id))?'Clear visible selection':'Select all shown';
   $('teamDeleteSelected').hidden=!selectingTicket;
   $('teamDeleteSelected').disabled=!selectedTicketIds.size||deletingTicket;
   $('teamDeleteSelected').textContent=deletingTicket?'Deleting…':'Delete Selected Invoices ('+selectedTicketIds.size+')';
   $('teamSelectedLabel').hidden=!selectingTicket;
   $('teamSelectedLabel').textContent=selectedTicketIds.size+' selected. Only your own invoices can be deleted.';
 }
 function matchesInvoiceFilter(row,query,from,to){
   const date=String(row.data?.date||'');
   if((from||to)&&(!/^\d{4}-\d{2}-\d{2}$/.test(date)||(from&&date<from)||(to&&date>to)))return false;
   const fields=[row.employee_name,row.data?.invoiceDisplayName,row.invoice_number,row.data?.customer,date,row.data?.location,workDateLabel(date)];
   const needle=query.replace(/^#\s*/,'');
   return !needle||fields.some(v=>String(v||'').toLowerCase().includes(needle))||(/^\d+$/.test(needle)&&Number(row.invoice_number)===Number(needle));
 }
 function showTeam(){
   renderEmployeeBubbles();
   updateMenuInvoiceCount();
   updateDashboard();
   list.replaceChildren();
   const query=$('teamSearch').value.trim().toLowerCase();
   const from=$('teamDateFrom').value,to=$('teamDateTo').value;
   const scoped=selectedEmployee===null?teamRows:teamRows.filter(row=>row.created_by===selectedEmployee);
   const visible=scoped.filter(row=>matchesInvoiceFilter(row,query,from,to)).sort((a,b)=>cloud.compareInvoiceDates(b,a));
   syncTicketSelection(visible);
   $('teamCount').textContent=scoped.length+' invoice'+(scoped.length===1?'':'s')+
     (selectedEmployee===null?' from all employees':' for selected employee')+
     ' · '+visible.length+' shown';
   $('teamDateOrder').textContent=visible.length?
     'Newest to oldest by invoice date: '+
       workDateLabel(visible[0]?.data?.date)+' (#'+visible[0].invoice_number+') → '+
       workDateLabel(visible[visible.length-1]?.data?.date)+' (#'+visible[visible.length-1].invoice_number+')':
     'Sorted by invoice date · newest first';

   if(!visible.length){
     const p=document.createElement('p');p.className='hint';
     p.textContent=selectedEmployee!==null&&!scoped.length?
       'No shared invoices saved by this employee yet.':
       teamRows.length?'No matching shared invoices.':'No team invoices uploaded yet.';
     list.append(p);return;
   }
   for(const row of visible){
     const b=document.createElement('button');b.type='button';
     const title=document.createElement('b');title.textContent='Invoice '+row.invoice_number;
     const info=document.createElement('small');
     info.textContent='Date: '+workDateLabel(row.data?.date)+' · '+(row.data?.customer||'No customer');
     const who=document.createElement('small');
     who.textContent='Employee: '+(row.data?.invoiceDisplayName||row.employee_name||'Unassigned')+
       (row.created_by===cloud.user?.id?' · Yours':isAdmin()?' · Edit as administrator':' · View only');
     b.append(title,info,who);
     if(row.data?.location){const site=document.createElement('small');site.textContent='Site: '+row.data.location;b.append(site)}
     if(db.invoices.some(inv=>inv.cloudSyncPending&&inv.cloudId===row.id&&ownLocal(inv))){const pending=document.createElement('small');pending.className='pending-ticket-label';pending.textContent='Local changes waiting to upload';b.append(pending)}
     if(selectingPDF){
       const eligible=cloud.profile?.active&&(isAdmin()||row.created_by===cloud.user?.id);
       const selected=selectedPDFIds.has(row.id);
       b.disabled=!eligible||pdfBusy;
       b.setAttribute('aria-pressed',String(selected));b.classList.toggle('ticket-selected',selected);
       const mark=document.createElement('span');mark.className='ticket-selection-mark';mark.textContent=selected?'☑ Selected':'☐ Select';b.prepend(mark);
       b.onclick=()=>{if(!eligible||pdfBusy)return;if(selectedPDFIds.has(row.id))selectedPDFIds.delete(row.id);else selectedPDFIds.add(row.id);showTeam()};
     }else if(selectingTicket){
       const eligible=row.created_by===cloud.user?.id;
       b.disabled=!eligible||deletingTicket;
       b.setAttribute('aria-pressed',String(selectedTicketIds.has(row.id)));
       b.classList.toggle('ticket-selected',selectedTicketIds.has(row.id));
       if(eligible){
         const mark=document.createElement('span');mark.className='ticket-selection-mark';
         mark.textContent=selectedTicketIds.has(row.id)?'☑ Selected':'☐ Select';
         b.prepend(mark);
       }
       b.onclick=()=>{if(!eligible||deletingTicket)return;if(selectedTicketIds.has(row.id))selectedTicketIds.delete(row.id);else selectedTicketIds.add(row.id);showTeam()};
     }else b.onclick=()=>openTeam(row).catch(error=>{tell('Could not open invoice: '+error.message);toast('Could not open invoice: '+error.message);});
     list.append(b);
   }
 }
 let openRequest=0;
 async function openTeam(row,requiredOwner=null){
   const account=cloud.user?.id;
   const allowed=r=>Boolean(cloud.profile?.active&&cloud.user?.id===account&&(isAdmin()||r.created_by===account)&&(!requiredOwner||r.created_by===requiredOwner));
   if(!allowed(row))return;
   const request=++openRequest;
   if(!(await leaveInvoice()))return;
   if(request!==openRequest||!allowed(row))return;
   const pending=db.invoices.find(inv=>inv.cloudSyncPending&&(inv.cloudId===row.id||(!inv.cloudId&&inv.id===row.data?.id&&ownLocal(inv)&&row.created_by===cloud.user?.id)));
   if(pending&&(!requiredOwner||belongsToAccount(pending,requiredOwner))){current=structuredClone(pending);window.SteelRockUI?.workspace();render();persist();toast('Opened local changes — cloud upload pending.');return;}
   let latest=row;
   try{latest=await cloud.getInvoice(row.id)}catch(error){if(error.status||error.code||/not available|sign in|access|changed/i.test(error.message))throw error;tell('Opening last loaded invoice: '+error.message)}
   if(request!==openRequest||!allowed(latest))return;
   if(latest.id!==row.id)throw new Error('Invoice identity did not match your selection.');
   current=cloud.normalize(latest);
   if(!current.id)current.id=latest.id;
   current.business={...db.business,...(current.business||{})};
   if(!Array.isArray(current.rows))current.rows=[];
   window.SteelRockUI?.workspace();
   render();
   const cacheIndex=db.invoices.findIndex(inv=>inv.cloudId===current.cloudId||inv.id===current.id);
   if(cacheIndex>=0)db.invoices[cacheIndex]=structuredClone(current);else db.invoices.unshift(structuredClone(current));
   persist();savedList();lockEditor();
   requestAnimationFrame(()=>resize());
   const message='Opened invoice '+current.number+' · '+current.employeeName;
   tell(message);$('status').textContent=message;toast(message);
 }

 // Reconcile shared numbering corrections with copies saved on this phone.
 // Do not overwrite unsent edits, other employees' records, or local-only
 // invoices. Supabase is authoritative for the numbers of synced invoices.
 function reconcileSavedInvoiceNumbers(){
   const owned=new Map(teamRows.filter(row=>isAdmin()||row.created_by===cloud.user?.id)
     .map(row=>[row.id,row]));
   let changed=false,refreshEditor=false;
   for(let i=0;i<db.invoices.length;i++){
     const cached=db.invoices[i],row=cached?.cloudId?owned.get(cached.cloudId):null;
     if(!row||cached.cloudSyncPending)continue;
     if(cached.number===row.invoice_number&&Number(cached.cloudVersion)===Number(row.version))continue;
     if(Number(cached.cloudVersion)>Number(row.version))continue;
     const pristineOpen=current.cloudId===row.id&&!current.cloudSyncPending&&
       fingerprint(current)===fingerprint(cached);
     const updated=cloud.normalize(row);
     updated.id=cached.id;
     db.invoices[i]=updated;
     changed=true;
     if(pristineOpen){
       current=structuredClone(updated);
       refreshEditor=true;
     }
   }
   // Only adjust untouched, unsaved automatic drafts. Never renumber saved tickets.
   const blankFields=['customer','address','contact','location','po','terms','fob','via','notes'];
   const untouched=(!current.manualTicketNumber||current.autoTicketNumber)&&!current.cloudId&&!db.invoices.some(i=>i.id===current.id)&&
     (!current.autoSaveOwnerId||current.autoSaveOwnerId===cloud.user?.id)&&
     blankFields.every(k=>!String(current[k]||'').trim())&&
     Array.isArray(current.rows)&&current.rows.every(r=>isFuelRow(r)||
       ['qty','description','price','unit'].every(k=>!String(r?.[k]||'').trim()));
   if(untouched){
     const recommended=nextNumber(null,teamRows);
     if(current.number!==recommended){
       current.number=recommended;
       refreshEditor=true;
       changed=true;
     }
   }
   if(changed){
     if(refreshEditor)render();
     else savedList();
     persist();
   }
 }
 let refreshRequest=0;
 async function refresh({quiet=false}={}){
   if(!cloud.profile?.active||libraryLoading)return;
   libraryLoading=true;libraryError='';
   const revision=libraryRevision;
   updateDashboard();
   const request=++refreshRequest,account=cloud.user?.id;
   const stillCurrent=()=>request===refreshRequest&&cloud.profile?.active&&cloud.user?.id===account;
   if(!quiet)tell('Loading employees and shared invoices…');
   try{
     const [invoices,employees]=await Promise.allSettled([
       cloud.listInvoices(),cloud.listEmployees()
     ]);
     if(!stillCurrent())return;
     if(invoices.status!=='fulfilled')throw invoices.reason;
     if(revision!==libraryRevision)return;
     teamRows=invoices.value.filter(row=>isAdmin()||row.created_by===account);
     lastLibraryRefresh=Date.now();libraryError='';
     linkedEmployees=employees.status==='fulfilled'?employees.value:[];
     reconcileSavedInvoiceNumbers();
     showTeam();
     if(!quiet)tell(employees.status==='fulfilled'?
       'Employees and invoices updated · '+new Date().toLocaleTimeString():
       'Invoices updated. Linked employee names could not be loaded; showing saved invoice creators.');
   }catch(error){if(!stillCurrent())return;libraryError=error.message||'Connection unavailable';if(!quiet){$('menuInvoiceCount').textContent='Invoice count unavailable';tell('Could not refresh shared invoices: '+libraryError)}console.error(error)}
   finally{if(stillCurrent()){libraryLoading=false;updateDashboard()}}
 }
 const oldSave=$('save').onclick;
 let savePromise=null,autoTimer=null,lastLocalSaveOk=true,blockedFingerprint=null,deletingTicket=false;
 let pendingUploadPromise=null,pendingUploadTimer=null;const uploadBackoff=new Map();
 const meaningful=inv=>Boolean(inv?.cloudId||['customer','address','contact','location','po','notes'].some(k=>String(inv?.[k]??'').trim())||inv?.rows?.some(r=>r&&!isFuelRow(r)&&['qty','description','price','unit'].some(k=>String(r[k]??'').trim())));
 const fingerprint=inv=>{
   if(!inv)return '';
   const copy={...inv};
   for(const k of ['cloudId','cloudOwnerId','cloudVersion','cloudSyncedAt','cloudSyncPending','localSavedAt','manualTicketNumber','descriptionBeforeCopy','descriptionBeforeCopyCount','autoSaveOwnerId','autoTicketNumber','pendingEditorId','uploadError'])delete copy[k];
   const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().filter(k=>value[k]!==undefined).map(k=>[k,canonical(value[k])])):value;
   return JSON.stringify(canonical(copy));
 };
 const ownLocal=inv=>Boolean(cloud.profile?.active&&(inv.cloudId?canEdit(inv):inv.autoSaveOwnerId?inv.autoSaveOwnerId===cloud.user?.id:(!inv.employeeName||String(inv.employeeName).trim().toLowerCase()===String(cloud.profile?.display_name||'').trim().toLowerCase())));
 // Dashboard Current Ticket is personal, independent of administrator edit permission.
 function belongsToAccount(inv,owner=cloud.user?.id){
   if(!inv||!owner||owner!==cloud.user?.id||!cloud.profile?.active)return false;
   if(inv.cloudId)return inv.cloudOwnerId===owner;
   if(inv.autoSaveOwnerId)return inv.autoSaveOwnerId===owner;
   const name=String(cloud.profile.display_name||'').trim().toLowerCase();
   return Boolean(name&&String(inv.employeeName||'').trim().toLowerCase()===name);
 }
 const personalTicketKey=owner=>window.FieldProConfig.prefix+'current-ticket:'+owner;
 function rememberOwnTicket(){
   const owner=cloud.user?.id;
   if(!belongsToAccount(current,owner)||!meaningful(current))return;
   try{localStorage.setItem(personalTicketKey(owner),JSON.stringify({id:current.id,cloudId:current.cloudId||null}))}catch(error){console.warn('Current ticket preference unavailable',error)}
 }
 function personalTicketMatches(inv,reference){
   return Boolean(reference&&((reference.cloudId&&inv.cloudId===reference.cloudId)||(reference.id&&inv.id===reference.id)));
 }
 function personalTicketTime(inv){return Date.parse(inv.localSavedAt||inv.cloudSyncedAt||inv.date||'')||0}
 async function openPersonalTicket(){
   const owner=cloud.user?.id;
   if(!owner||!cloud.profile?.active){toast('Sign in to open your current ticket.');return}
   const button=$('homeNew'),dock=$('dockNew');
   if(button.disabled)return;
   button.disabled=true;dock.disabled=true;
   const request=++openRequest;
   const stillCurrent=()=>request===openRequest&&cloud.user?.id===owner&&cloud.profile?.active;
   try{
     if(belongsToAccount(current,owner)&&meaningful(current)){
       rememberOwnTicket();window.SteelRockUI?.workspace();render();return;
     }
     if(!(await leaveInvoice())||!stillCurrent())return;
     let reference=null;
     try{reference=JSON.parse(localStorage.getItem(personalTicketKey(owner))||'null')}catch(error){}
     let shared,online=true;
     try{shared=await cloud.listInvoices()}catch(error){online=false;shared=teamRows}
     if(!stillCurrent())return;
     const ownRows=shared.filter(row=>row.created_by===owner).sort((a,b)=>
       (Date.parse(b.updated_at||b.created_at)||0)-(Date.parse(a.updated_at||a.created_at)||0)||
       Number(b.invoice_number||0)-Number(a.invoice_number||0));
     const local=db.invoices.filter(inv=>belongsToAccount(inv,owner)&&meaningful(inv)&&
       (!inv.cloudId||!online||ownRows.some(row=>row.id===inv.cloudId)));
     const preferredLocal=local.find(inv=>personalTicketMatches(inv,reference));
     const preferredRow=ownRows.find(row=>personalTicketMatches({id:row.data?.id,cloudId:row.id},reference));
     const newestLocal=local.filter(inv=>!online||!inv.cloudId||inv.cloudSyncPending)
       .sort((a,b)=>personalTicketTime(b)-personalTicketTime(a)||Number(b.number||0)-Number(a.number||0))[0];
     const localChoice=preferredLocal&&(!preferredLocal.cloudId||preferredLocal.cloudSyncPending||!online)?preferredLocal:
       !preferredRow&&!preferredLocal&&newestLocal&&(!ownRows.length||personalTicketTime(newestLocal)>=(Date.parse(ownRows[0].updated_at||ownRows[0].created_at)||0))?newestLocal:null;
     if(localChoice){
       current=structuredClone(localChoice);current.business={...db.business,...(current.business||{})};
       window.SteelRockUI?.workspace();render();persist();lockEditor();return;
     }
     const row=preferredRow||ownRows[0];
     if(row){await openTeam(row,owner);return}
     if(newestLocal){current=structuredClone(newestLocal);current.business={...db.business,...(current.business||{})};window.SteelRockUI?.workspace();render();persist();lockEditor();return}
     if(belongsToAccount(current,owner)&&!current.cloudId){window.SteelRockUI?.workspace();render();return}
     toast(online?'No current ticket for your account. Tap New Invoice to start one.':'Could not load your current ticket. Check your connection.');
   }catch(error){toast('Could not open your current ticket: '+error.message)}
   finally{button.disabled=false;dock.disabled=false}
 }
 $('homeNew').onclick=openPersonalTicket;
 const savedVersion=inv=>db.invoices.find(i=>i.id===inv.id||(inv.cloudId&&i.cloudId===inv.cloudId));
 function needsSave(inv=current){
   if(deletingTicket||!cloud.profile||!ownLocal(inv)||(inv.pendingEditorId&&inv.pendingEditorId!==cloud.user?.id)||!meaningful(inv)||!String(inv.number||'').trim())return false;
   const previous=savedVersion(inv)|| (inv.cloudId?(()=>{const row=teamRows.find(r=>r.id===inv.cloudId);return row?cloud.normalize(row):null})():null);
   return Boolean(inv.cloudSyncPending||previous?.cloudSyncPending||!previous?.cloudId||fingerprint(inv)!==fingerprint(previous));
 }
 function stash(inv){
   const pending=structuredClone(inv);
   if(!pending.cloudId)pending.autoSaveOwnerId=cloud.user?.id;
   pending.cloudSyncPending=true;pending.pendingEditorId=cloud.user?.id;
   pending.localSavedAt=new Date().toISOString();
   const i=db.invoices.findIndex(x=>x.id===pending.id||(pending.cloudId&&x.cloudId===pending.cloudId));
   if(i>=0)db.invoices[i]=pending;else db.invoices.unshift(pending);
   if(current.id===inv.id){current.cloudSyncPending=true;current.autoSaveOwnerId=pending.autoSaveOwnerId;current.pendingEditorId=pending.pendingEditorId}
   lastLocalSaveOk=persist()!==false;
   return pending;
 }
 async function uploadSnapshot(snapshot,manual=false){
   const account=cloud.user?.id;
   const check=()=>{if(!cloud.profile?.active||cloud.user?.id!==account)throw Error('Sign-in changed. Upload stopped.')};
   const compare=(row)=>{const remote=cloud.normalize(row);const local={...snapshot};if(!snapshot.cloudId&&(!snapshot.manualTicketNumber||snapshot.autoTicketNumber))local.number=remote.number;return fingerprint(remote)===fingerprint(local)};
   let same;
   if(!snapshot.cloudId){
     const shared=await cloud.listInvoices();check();
     same=shared.find(r=>r.created_by===account&&r.data?.id===snapshot.id);
     if(same){
       if(compare(same))return same;
       if(manual&&await window.SteelRockQuestion('This invoice already exists online as ticket '+same.invoice_number+'. Apply your local edits to that saved ticket?',{ok:'Apply local edits'})){
         const latest=await cloud.getInvoice(same.id);check();
         return cloud.saveInvoice({...snapshot,number:latest.invoice_number,cloudId:latest.id,cloudVersion:latest.version,cloudOwnerId:latest.created_by});
       }
       throw Error('Matching ticket '+same.invoice_number+' already exists online with different details. Open this pending invoice and press Save Invoice to review.');
     }
   }
   try{check();return await cloud.saveInvoice(snapshot)}
   catch(error){
     check();
     if(snapshot.cloudId&&/changed on another device/i.test(error.message||'')){
       const latest=await cloud.getInvoice(snapshot.cloudId);check();
       if(compare(latest))return latest;
       throw error;
     }
     if(snapshot.cloudId||!/fip_invoices_invoice_number_key|duplicate key.*invoice_number/i.test(error.message||''))throw error;
     const shared=await cloud.listInvoices();check();
     same=shared.find(r=>r.created_by===account&&r.data?.id===snapshot.id);
     if(same){if(compare(same))return same;throw Error('Matching ticket '+same.invoice_number+' already exists online. Review the pending edits before saving.')}
     if(snapshot.autoTicketNumber||manual&&await window.SteelRockQuestion('Ticket '+snapshot.number+' is already in use. Save with the next available number?',{ok:'Use next number'})){
       const retry={...snapshot};delete retry.manualTicketNumber;check();return cloud.saveInvoice(retry);
     }
     throw Error('Ticket '+snapshot.number+' already exists. Your local copy is retained. Open it and choose a different number or press Save Invoice to resolve.');
   }
 }
 async function saveSnapshot(manual=false){
   if(readonly()){if(manual)toast('Only the original employee or administrator can edit this invoice.');return !manual}
   if(!cloud.profile){if(manual)oldSave();return true}
   if(!ownLocal(current)){toast('This draft belongs to a different employee.');return false}
   if(!String(current.number||'').trim()){if(manual)toast('Enter an invoice number.');return !manual}
   if(!manual&&!needsSave())return true;
   if(!current.cloudId||mine(current))current.employeeName=cloud.profile.display_name;
   db.employeeName=cloud.profile.display_name;
   calc();
   const account=cloud.user?.id;
   const snapshot=stash(current),submitted=fingerprint(snapshot),button=$('save'),editorStatus=$('status');
   button.disabled=true;button.textContent='Saving…';
   tell('Saving invoice to the shared team library…');editorStatus.textContent='Saving invoice…';
   try{
     const row=await uploadSnapshot(snapshot,manual);
     if(!row?.id)throw Error('The server did not return a saved invoice.');
     if(cloud.user?.id!==account||!cloud.profile?.active)return false;
     const synced=cloud.normalize(row);
     if(!synced.id)synced.id=snapshot.id;
     delete synced.autoSaveOwnerId;delete synced.autoTicketNumber;delete synced.pendingEditorId;delete synced.uploadError;blockedFingerprint=null;
     const at=db.invoices.findIndex(i=>i.id===snapshot.id||i.cloudId===row.id);
     const same=current.id===snapshot.id;
     const retained=at>=0?db.invoices[at]:null;
     const changed=same?fingerprint(current)!==submitted:Boolean(retained&&fingerprint(retained)!==submitted);
     if(changed&&!same){
       // Next Invoice may have retained newer edits and moved on while this save was in flight.
       const pending=structuredClone(retained);
       if(pending.number===snapshot.number)pending.number=synced.number;
       else pending.manualTicketNumber=true;
       for(const k of ['cloudId','cloudOwnerId','cloudVersion','cloudSyncedAt'])pending[k]=synced[k];
       pending.cloudSyncPending=true;pending.pendingEditorId=account;
       delete pending.autoSaveOwnerId;
       if(at>=0)db.invoices[at]=pending;else db.invoices.unshift(pending);
     }else if(same&&changed){
       // Keep edits typed during the request; only adopt server identity/version.
       if(current.number===snapshot.number)current.number=synced.number;
       else current.manualTicketNumber=true;
       for(const k of ['cloudId','cloudOwnerId','cloudVersion','cloudSyncedAt'])current[k]=synced[k];
       current.cloudSyncPending=true;
       delete current.autoSaveOwnerId;
       current.pendingEditorId=account;
       if(at>=0)db.invoices[at]=structuredClone(current);else db.invoices.unshift(structuredClone(current));
       const numberField=document.querySelector('[data-f="number"]');if(numberField&&numberField!==document.activeElement)numberField.value=current.number;
     }else{
       if(at>=0)db.invoices[at]=structuredClone(synced);else db.invoices.unshift(structuredClone(synced));
       if(same){current=synced;const field=document.querySelector('[data-f="number"]');if(field)field.value=current.number;}
     }
     const rowAt=teamRows.findIndex(i=>i.id===row.id);
     libraryRevision++;if(rowAt>=0)teamRows[rowAt]=row;else teamRows.unshift(row);
     try{persist();savedList();showTeam()}catch(error){console.error(error)}
     const message=changed?'New changes pending autosave':'Saved to team library · Invoice '+row.invoice_number;
     tell(message);if(same)editorStatus.textContent=message;
     if(manual)toast('Invoice saved successfully for '+row.employee_name);
     return true;
   }catch(error){
     if(cloud.user?.id!==account||!cloud.profile?.active)return false;
     if(current.id===snapshot.id){clearTimeout(autoTimer);blockedFingerprint=fingerprint(current);}
     lastLocalSaveOk=persist()!==false;console.error(error);
     const local=db.invoices.find(i=>i.id===snapshot.id);if(local){local.uploadError=error?.message||'Unknown error';lastLocalSaveOk=persist()!==false;if(current.id===snapshot.id)clearTimeout(autoTimer)}
     const message='Not saved online: '+(error?.message||'Unknown error')+(lastLocalSaveOk?'. Local copy retained; upload pending.':'. Device storage unavailable — export a backup now.');
     tell(message);if(current.id===snapshot.id){editorStatus.textContent=message;toast(message)}
     try{savedList()}catch(e){console.error(e)}
     return false;
   }finally{button.textContent='Save invoice';lockEditor()}
 }
 async function flushSave(manual=false){
   if(deletingTicket)return false;
   clearTimeout(autoTimer);
   if(savePromise){const ok=await savePromise;if(!ok)return false;manual=false}
   for(let attempt=0;attempt<3;attempt++){
     if(!manual&&!needsSave())return true;
     if(savePromise){const ok=await savePromise;if(!ok)return false;manual=false;continue}
     savePromise=saveSnapshot(manual);
     let ok;try{ok=await savePromise}finally{savePromise=null}
     if(!ok)return false;
     manual=false;
   }
   return !needsSave();
 }
 async function leaveInvoice(){
   rememberOwnTicket();
   clearTimeout(autoTimer);
   if(!cloud.profile||readonly()||!ownLocal(current)||!meaningful(current))return true;
   if(!needsSave()&&!current.cloudSyncPending)return true;
   if(blockedFingerprint===fingerprint(current)){
     stash(current);clearTimeout(autoTimer);
     return lastLocalSaveOk;
   }
   const ok=await flushSave(false);
   if(ok)return true;
   clearTimeout(autoTimer);
   if(ownLocal(current)&&meaningful(current)){stash(current);clearTimeout(autoTimer)}
   if(lastLocalSaveOk){toast('Invoice retained on this device — online upload pending. You can continue.');return true}
   toast('Local storage unavailable. Export a backup before switching invoices.');return false;
 }
 window.SteelRockAutoSave={
   flush:flushSave,leave:leaveInvoice,
   // Next Invoice must not block on a network request or a background upload.
   retainForNext(){
     if(deletingTicket||!cloud.profile?.active)return false;
     clearTimeout(autoTimer);
     rememberOwnTicket();
     if(!readonly()&&ownLocal(current)&&meaningful(current)){
       if(current.pendingEditorId&&current.pendingEditorId!==cloud.user?.id){toast('Pending edits belong to another account. Review them before continuing.');return false}
       if(!String(current.number||'').trim()){toast('Enter a ticket number before continuing.');return false}
       calc();
       if(needsSave()||current.cloudSyncPending){stash(current);clearTimeout(autoTimer);if(!lastLocalSaveOk)return false;}
       else if(persist()===false)return false;
     }else if(persist()===false)return false;
     clearTimeout(autoTimer);return true;
   },
   cachedRows(){return teamRows.slice()},
   uploadRetained(){schedulePendingUpload()},
   changed(){rememberOwnTicket();updatePendingUploadLabel();schedulePendingUpload();clearTimeout(autoTimer);if(needsSave()&&fingerprint(current)!==blockedFingerprint){$('status').textContent='Changes pending · autosaving…';autoTimer=setTimeout(()=>flushSave(false),1800)}},
   stash(){if(needsSave())stash(current)}
 };
 $('save').onclick=()=>flushSave(true);
  function setInvoiceName(value){
    const field=$('employee-name');
    if(field.readOnly||field.disabled||!cloud.profile?.active||!ownLocal(current))return false;
    field.value=value;
    field.dispatchEvent(new Event('input',{bubbles:true}));
    return true;
  }
  $('useMyInvoiceName').onclick=()=>{
    if(!setInvoiceName(cloud.profile?.display_name||''))return;
    $('employeeNameStatus').textContent='Your name is entered. Tap Save Name to confirm.';
  };
  $('saveInvoiceName').onclick=async()=>{
    const field=$('employee-name'),message=$('employeeNameStatus');
    const name=field.value.trim(),id=current.id;
    if(!name){message.textContent='Enter a name before saving.';field.focus();return;}
    if(!setInvoiceName(name))return;
    if(!meaningful(current)){
      message.textContent=persist()?'Name saved on this draft. It will upload with the invoice.':'Could not save the name on this device.';
      return;
    }
    const button=$('saveInvoiceName');button.disabled=true;
    message.textContent='Saving name on ticket '+current.number+'…';
    try{
      const ok=await flushSave(true);
      if(current.id!==id)return;
      if(ok&&!current.cloudSyncPending&&current.invoiceDisplayName===name&&current.soldBy===name){
        field.value=name;
        message.textContent='Saved online: '+name+' · Ticket '+current.number;
      }else{
        message.textContent='Name not confirmed online. Your local edit is retained if device storage succeeded. Check invoice save status and retry.';
      }
    }catch(error){if(current.id===id)message.textContent='Could not confirm name: '+error.message;}
    finally{lockEditor();}
  };
 window.addEventListener('online',()=>{uploadBackoff.clear();blockedFingerprint=null;void uploadLocalQueue(false)});
 window.addEventListener('pageshow',()=>schedulePendingUpload());
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')schedulePendingUpload()});
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden'){window.SteelRockAutoSave.stash();void flushSave(false)}});
 window.addEventListener('pagehide',()=>window.SteelRockAutoSave.stash());
 const oldDelete=$('delete').onclick;
 function confirmDeletion(targets){
   const dialog=$('deleteInvoiceDialog');
   if(!dialog||dialog.open)return Promise.resolve(false);
   $('deleteInvoiceMessage').textContent='Permanently delete '+targets.length+' invoice(s)? This removes their shared and local copies and cannot be undone.';
   $('deleteInvoiceNumbers').textContent=targets.slice(0,12).map(t=>t.number||'Unnumbered').join(', ')+(targets.length>12?' and '+(targets.length-12)+' more':'');
   return new Promise(resolve=>{
     const yes=$('confirmDeleteInvoices'),no=$('cancelDeleteInvoices');
     let finished=false;
     const finish=value=>{if(finished)return;finished=true;yes.onclick=null;no.onclick=null;dialog.removeEventListener('cancel',cancel);dialog.removeEventListener('close',closed);if(dialog.open)dialog.close();resolve(value)};
     const cancel=event=>{event.preventDefault();finish(false)};
     const closed=()=>finish(false);
     yes.onclick=()=>finish(true);no.onclick=()=>finish(false);
     dialog.addEventListener('cancel',cancel);dialog.addEventListener('close',closed);
     try{window.SteelRockShowDialog(dialog)}catch(error){finish(false);toast('Could not open delete confirmation. Reopen the app and try again.')}
   });
 }
 const ownDeletableLocal=inv=>Boolean(inv&&cloud.profile?.active&&belongsToAccount(inv)&&(!inv.pendingEditorId||inv.pendingEditorId===cloud.user?.id));
 async function deleteInvoiceBatch(targets){
   if(deletingTicket||!cloud.profile?.active||!targets.length)return [];
   const account=cloud.user?.id,stillCurrent=()=>cloud.profile?.active&&cloud.user?.id===account;
   const unique=[...new Map(targets.map(t=>[t.key,t])).values()];
   if(!unique.length)return [];
   deletingTicket=true;clearTimeout(autoTimer);
   const deleted=[],errors=[];
   try{
     if(!(await confirmDeletion(unique))||!stillCurrent())return [];
     if(savePromise)await savePromise.catch(()=>false);
     if(!stillCurrent())return [];
     for(const target of unique){
       if(!stillCurrent())break;
       try{
         let local=target.localId?db.invoices.find(i=>i.id===target.localId):null;
         if(target.localId&&!local&&current.id===target.localId)local=current;
         if(target.localId&&!ownDeletableLocal(local))throw Error('This local invoice is not owned by your account.');
         let sharedId=target.cloudId||local?.cloudId||null;
         // A lost upload response can leave an already uploaded invoice marked local.
         if(!sharedId&&local){
           if(navigator.onLine===false)throw Error('Connect to the internet to verify this local invoice has not uploaded.');
           const rows=await cloud.listInvoices();
           if(!stillCurrent())break;
           const match=rows.find(row=>row.created_by===account&&row.data?.id===local.id);
           if(match)sharedId=match.id;
         }
         let row=null;
         if(sharedId){
           if(navigator.onLine===false)throw Error('Connect to the internet to delete shared invoices.');
           row=await cloud.getInvoice(sharedId);
           if(!stillCurrent())break;
           if(row.id!==sharedId||row.created_by!==account)throw Error('You can only delete your own invoices.');
           // Fetch the current version after the last in-flight save; the delete
           // still uses an optimistic version check to protect concurrent edits.
           await cloud.deleteInvoice(row.id,row.version);
           if(!stillCurrent())break;
         }
         const matches=inv=>Boolean(inv&&((sharedId&&inv.cloudId===sharedId)||(local?.id&&inv.id===local.id)||(row?.data?.id&&inv.id===row.data.id&&(!inv.cloudId||inv.cloudId===sharedId)&&belongsToAccount(inv))));
         libraryRevision++;
         if(sharedId)teamRows=teamRows.filter(r=>r.id!==sharedId);
         db.invoices=db.invoices.filter(i=>!matches(i));
         if(matches(current)){current=fresh();current.employeeName=cloud.profile.display_name;current.autoSaveOwnerId=account;blockedFingerprint=null;render()}
         if(sharedId)selectedTicketIds.delete(sharedId);
         uploadBackoff.delete(local?.id||row?.data?.id);
         deleted.push(target.key);
         if(persist()===false)errors.push((target.number||'Ticket')+': deleted online or in memory, but device storage could not be updated.');
       }catch(error){errors.push((target.number||'Ticket')+': '+(error.message||'Delete failed'))}
     }
     if(stillCurrent()){
       const message=deleted.length+' of '+unique.length+' invoice(s) deleted.'+(errors.length?' '+errors.join(' | '):'');
       tell(message);toast(message);
       if($('deleteResult'))$('deleteResult').textContent=message;
     }
     return deleted;
   }finally{
     deletingTicket=false;
     if(stillCurrent()){savedList();showTeam();window.SteelRockAutoSave.changed();void refresh({quiet:true})}
   }
 }
 async function deleteSavedTicket(row){
   if(!cloud.profile?.active||row.created_by!==cloud.user?.id){toast('You can only delete your own invoices.');return false}
   return (await deleteInvoiceBatch([{key:row.id,cloudId:row.id,number:row.invoice_number}])).length===1;
 }
 window.SteelRockDeleteLocals=async ids=>{
   const targets=[...new Set(ids)].map(id=>db.invoices.find(i=>i.id===id)).filter(ownDeletableLocal).map(inv=>({key:inv.id,localId:inv.id,number:inv.number}));
   return deleteInvoiceBatch(targets);
 };
 window.SteelRockDeleteLocal=async id=>(await window.SteelRockDeleteLocals([id])).length===1;
 $('delete').onclick=async()=>{
   if(!cloud.profile?.active||!belongsToAccount(current)){toast('You can only delete your own invoices.');return}
   if(current.cloudId)return deleteSavedTicket({id:current.cloudId,created_by:current.cloudOwnerId,invoice_number:current.number});
   return deleteInvoiceBatch([{key:current.id,localId:current.id,number:current.number}]);
 };
 const oldNew=$('new').onclick;
 $('new').onclick=async()=>{
   if(!window.SteelRockAutoSave.retainForNext())return;
   const prior=current.id;oldNew();
   if(current.id!==prior&&cloud.profile){
     current.employeeName=cloud.profile.display_name;
     current.autoSaveOwnerId=cloud.user.id;
     current.soldBy=cloud.profile.display_name;
     current.business=structuredClone(db.business);current.gst=Number(db.business.gstRate??5);
     render();persist();window.SteelRockAutoSave.uploadRetained();
   }
 };
 const oldDuplicate=$('duplicate').onclick;
 $('duplicate').onclick=async()=>{
   if(!(await leaveInvoice()))return;
   if(!cloud.profile?.active)return;
   const duplicate=structuredClone(current);duplicate.id=uid();duplicate.number=nextNumber();current=duplicate;
   for(const property of ['cloudId','cloudOwnerId','cloudVersion','cloudSyncedAt','cloudSyncPending','manualTicketNumber','autoSaveOwnerId','autoTicketNumber'])delete current[property];
   if(cloud.profile){current.employeeName=cloud.profile.display_name;current.autoSaveOwnerId=cloud.user.id;current.soldBy=cloud.profile.display_name;delete current.invoiceDisplayName;current.autoTicketNumber=true;current.business=structuredClone(db.business);current.gst=Number(db.business.gstRate??5);}
   render();persist();toast('Copy created with a new invoice number.');
 };
 $('createCompanyLogin').onclick=async()=>{
   if(busy)return;const email=$('teamEmployeeId').value,password=$('teamAccessCode').value;
   if(!email||password.length<12){tell('Enter your invited email and a password of at least 12 characters.');return}
   busy=true;$('createCompanyLogin').disabled=true;
   try{await cloud.signUp(email,password);$('teamAccessCode').value='';tell('Check your email to verify your account. Then return here and sign in. Your administrator must have invited this address.')}
   catch(error){tell(error.message)}
   finally{busy=false;$('createCompanyLogin').disabled=false}
 };
 $('teamLogin').onsubmit=async e=>{
   e.preventDefault();if(busy)return;busy=true;
   const button=$('teamLogin').querySelector('button[type=submit]');button.disabled=true;
   tell('Checking your email and password…');
   try{await cloud.signInWithEmployeeId($('teamEmployeeId').value,$('teamAccessCode').value);$('teamAccessCode').value='';setup();await refresh();window.SteelRockAutoSave.changed();toast('Signed in to your company invoices.')}
   catch(error){tell('Sign-in failed: '+error.message)}
   finally{button.disabled=false;busy=false}
 };
 $('teamSelectInvoice').onclick=()=>{
   if(deletingTicket||pdfBusy||selectingPDF)return;
   selectingTicket=!selectingTicket;selectedTicketIds.clear();showTeam();
 };
 $('teamSelectAllDelete').onclick=()=>{
   if(!selectingTicket||deletingTicket)return;
   const all=visibleDeleteRows.every(row=>selectedTicketIds.has(row.id));
   for(const row of visibleDeleteRows){if(all)selectedTicketIds.delete(row.id);else selectedTicketIds.add(row.id)}
   showTeam();
 };
 $('teamDeleteSelected').onclick=async()=>{
   if(!selectingTicket||deletingTicket||!selectedTicketIds.size)return;
   const targets=teamRows.filter(r=>selectedTicketIds.has(r.id)&&r.created_by===cloud.user?.id).map(r=>({key:r.id,cloudId:r.id,number:r.invoice_number}));
   await deleteInvoiceBatch(targets);
   if(!selectedTicketIds.size)selectingTicket=false;
   showTeam();
 };
 $('teamSelectPDF').onclick=()=>{
   if(pdfBusy||deletingTicket)return;
   selectingPDF=!selectingPDF;selectedPDFIds.clear();selectingTicket=false;selectedTicketIds.clear();showTeam();
 };
 $('teamSelectAllPDF').onclick=()=>{
   if(!selectingPDF||pdfBusy)return;
   const all=visiblePDFRows.every(row=>selectedPDFIds.has(row.id));
   for(const row of visiblePDFRows){if(all)selectedPDFIds.delete(row.id);else selectedPDFIds.add(row.id)}
   showTeam();
 };
 $('teamSaveSelectedPDF').onclick=async()=>{
   if(!selectingPDF||pdfBusy||!selectedPDFIds.size||!cloud.profile?.active)return;
   const ids=[...selectedPDFIds],account=cloud.user?.id;
   pdfBusy=true;showTeam();
   const button=$('teamSaveSelectedPDF');button.textContent='Loading invoices…';
   try{
     if(!(await leaveInvoice()))throw Error('Save or retain the current invoice before exporting.');
     const invoices=[];
     for(const id of ids){
       if(cloud.user?.id!==account||!cloud.profile?.active)throw Error('Your sign-in changed. Please select invoices again.');
       const row=await cloud.getInvoice(id);
       if(row.id!==id||(!isAdmin()&&row.created_by!==account))throw Error('Invoice access changed. Please select invoices again.');
       invoices.push(row);
     }
     if(cloud.user?.id!==account||!cloud.profile?.active)throw Error('Your sign-in changed.');
     invoices.sort(cloud.compareInvoiceDates);
     const result=await window.SteelRockInvoiceExport.saveSelectedPDF(invoices.map(row=>cloud.normalize(row)),(i,n)=>button.textContent='Preparing '+i+' / '+n+'…');
     selectingPDF=false;selectedPDFIds.clear();
     toast(result.count+' invoices exported · '+result.pages+' PDF pages');
   }catch(error){toast('Could not save selected PDF: '+error.message)}
   finally{pdfBusy=false;showTeam()}
 };
 window.SteelRockOpenLocal=async id=>{
   const inv=db.invoices.find(i=>i.id===id),account=cloud.user?.id;
   if(!inv||!cloud.profile?.active||!ownLocal(inv)){toast('This ticket is not available for this account.');return}
   if(inv.cloudId&&!inv.cloudSyncPending){
     try{const row=await cloud.getInvoice(inv.cloudId);if(cloud.user?.id!==account)return;await openTeam(row);return}
     catch(error){if(error.status||/not available|sign in|access|changed/i.test(error.message)){toast('This shared ticket is no longer available. Refresh the invoice folder.');return}}
   }
   if(!(await leaveInvoice())||cloud.user?.id!==account||!ownLocal(inv))return;
   current=structuredClone(db.invoices.find(i=>i.id===id)||inv);
   current.business={...db.business,...(current.business||{})};window.SteelRockUI?.workspace();render();persist();lockEditor();
 };
 window.SteelRockCancelSelection=()=>{selectingTicket=false;selectedTicketIds.clear();if(!pdfBusy){selectingPDF=false;selectedPDFIds.clear()}if(cloud.profile)showTeam()};
 $('teamRefresh').onclick=()=>refresh();
 $('refreshCompanyTotals').onclick=()=>refresh();
 const refreshVisibleCompany=()=>{if(isAdmin()&&navigator.onLine!==false&&document.visibilityState==='visible'&&document.body.classList.contains('view-home'))void refresh({quiet:true})};
 window.addEventListener('pageshow',refreshVisibleCompany);
 window.addEventListener('focus',refreshVisibleCompany);
 window.addEventListener('online',refreshVisibleCompany);
 document.addEventListener('visibilitychange',refreshVisibleCompany);
 setInterval(refreshVisibleCompany,15000);
 window.SteelRockDashboard.refreshOnline=refreshVisibleCompany;
 $('teamSearch').oninput=()=>showTeam();
 for(const id of ['teamDateFrom','teamDateTo'])$(id).onchange=()=>showTeam();
 $('teamClearFilters').onclick=()=>{$('teamSearch').value='';$('teamDateFrom').value='';$('teamDateTo').value='';showTeam()};
 function eligiblePending(inv,manual=false){
   if(!inv||!inv.id||!String(inv.number||'').trim()||!meaningful(inv)||!ownLocal(inv)||!(inv.cloudSyncPending||!inv.cloudId))return false;
   // Do not claim unassigned legacy records, or another employee's pending edits.
   if(inv.pendingEditorId&&inv.pendingEditorId!==cloud.user?.id)return false;
   return belongsToAccount(inv)||(inv.cloudId&&inv.pendingEditorId===cloud.user?.id&&isAdmin())||(manual&&inv.cloudId&&isAdmin()&&!inv.pendingEditorId);
 }
 function updatePendingUploadLabel(){
   const label=$('pendingUploadStatus');if(!label)return;
   const pending=db.invoices.filter(inv=>eligiblePending(inv)).length;
   label.textContent=pendingUploadPromise?'Automatically uploading local invoices…':pending?pending+' local invoice(s) waiting to upload. Upload resumes automatically.':'All your saved invoices are uploaded.';
   $('teamUpload').disabled=Boolean(pendingUploadPromise)||!cloud.profile?.active;
 }
 function schedulePendingUpload(){
   if(!cloud.profile?.active||navigator.onLine===false||pendingUploadPromise||pendingUploadTimer)return;
   if(!db.invoices.some(inv=>eligiblePending(inv)&&inv.id!==current.id))return;
   pendingUploadTimer=setTimeout(()=>{pendingUploadTimer=null;void uploadLocalQueue(false)},2600);
 }
 async function uploadLocalQueue(manual=false){
   if(pendingUploadPromise)return pendingUploadPromise;
   if(!cloud.profile?.active||navigator.onLine===false||deletingTicket)return;
   clearTimeout(pendingUploadTimer);pendingUploadTimer=null;
   const account=cloud.user?.id,stillCurrent=()=>cloud.profile?.active&&cloud.user?.id===account;
   pendingUploadPromise=Promise.resolve().then(async()=>{
     let done=0,failed=0;
     const ids=[...new Set(db.invoices.filter(inv=>eligiblePending(inv,manual)).map(inv=>inv.id))];
     if(manual)uploadBackoff.clear();
     for(const id of ids){
       if(!stillCurrent()||deletingTicket||navigator.onLine===false)break;
       if(savePromise)await savePromise.catch(()=>false);
       if(!stillCurrent()||deletingTicket)break;
       let inv=db.invoices.find(i=>i.id===id);
       if(!eligiblePending(inv,manual))continue;
       const key=fingerprint(inv),prior=uploadBackoff.get(id);
       if(!manual&&prior?.fingerprint===key&&Date.now()<prior.retryAt)continue;
       if(current.id===id){
         if(!manual&&blockedFingerprint===fingerprint(current))blockedFingerprint=null;
         const ok=await flushSave(manual);
         if(ok&&!current.cloudSyncPending&&current.cloudId){done++;uploadBackoff.delete(id)}
         else{failed++;uploadBackoff.set(id,{fingerprint:fingerprint(current),retryAt:Date.now()+60000})}
         continue;
       }
       const snapshot=structuredClone(inv);
       if(!snapshot.cloudId||mine(snapshot))snapshot.employeeName=cloud.profile.display_name;
       // Serialize with editor saves and deletion; never replace another open draft.
       const job=(async()=>{
         try{
           const row=await uploadSnapshot(snapshot,false);
           if(!row?.id)throw Error('Server did not return the uploaded invoice.');
           if(!stillCurrent())return false;
           const synced=cloud.normalize(row);if(!synced.id)synced.id=id;
           for(const k of ['autoSaveOwnerId','autoTicketNumber','pendingEditorId','uploadError'])delete synced[k];
           const index=db.invoices.findIndex(i=>i.id===id||i.cloudId===row.id);
           const live=current.id===id?current:db.invoices[index];
           const changed=live&&fingerprint(live)!==key;
           if(changed){
             const next=structuredClone(live);
             if(next.number===snapshot.number)next.number=synced.number;
             for(const k of ['cloudId','cloudOwnerId','cloudVersion','cloudSyncedAt'])next[k]=synced[k];
             next.cloudSyncPending=true;next.pendingEditorId=account;
             if(index>=0)db.invoices[index]=next;else db.invoices.unshift(next);
             if(current.id===id){current=structuredClone(next);const field=document.querySelector('[data-f="number"]');if(field&&field!==document.activeElement)field.value=current.number}
           }else{
             if(index>=0)db.invoices[index]=synced;else db.invoices.unshift(synced);
             if(current.id===id){current=structuredClone(synced);render()}
           }
           const rowAt=teamRows.findIndex(i=>i.id===row.id);libraryRevision++;if(rowAt>=0)teamRows[rowAt]=row;else teamRows.unshift(row);
           uploadBackoff.delete(id);done++;persist();savedList();showTeam();return true;
         }catch(error){
           if(!stillCurrent())return false;
           failed++;uploadBackoff.set(id,{fingerprint:key,retryAt:Date.now()+60000});
           const local=db.invoices.find(i=>i.id===id);if(local){local.cloudSyncPending=true;local.uploadError=error.message;persist()}
           tell('Local ticket '+snapshot.number+' is retained: '+error.message);
           return false;
         }
       })();
       savePromise=job;
       try{await job}finally{if(savePromise===job)savePromise=null}
     }
     if(stillCurrent()){
       if(done){tell(done+' local invoice(s) uploaded automatically.');await refresh()}
       if(failed)tell(failed+' local invoice(s) still pending. Check Saved on this device for details.');
       if(manual)toast(done+' uploaded'+(failed?' · '+failed+' still pending':''));
     }
   }).finally(()=>{pendingUploadPromise=null;updatePendingUploadLabel();});
   updatePendingUploadLabel();
   return pendingUploadPromise;
 }
 $('teamUpload').onclick=()=>uploadLocalQueue(true);
 setInterval(()=>{if(cloud.profile?.active&&navigator.onLine!==false&&db.invoices.some(inv=>eligiblePending(inv)))void uploadLocalQueue(false)},45000);
 $('requestAccountDeletion').onclick=async()=>{
   if(!cloud.profile?.active)return;
   if(!(await window.SteelRockQuestion('Request permanent deletion of your login and personal account data? Your company administrator will process this request. Invoices may need to be retained for legal business records.',{ok:'Request deletion'})))return;
   try{await cloud.requestAccountDeletion();toast('Account deletion request submitted to your company administrator.');tell('Your account deletion request is pending with your company administrator.')}
   catch(error){toast('Could not submit request: '+error.message)}
 };
 $('teamSignOut').onclick=async()=>{
   if(pendingUploadPromise)await pendingUploadPromise;
   if(!(await flushSave(false))&&!(await window.SteelRockQuestion('Current invoice is saved locally only. Sign out anyway?',{ok:'Sign out'})))return;
   if(db.invoices.some(i=>i.cloudSyncPending)&&!(await window.SteelRockQuestion('Some invoice changes have not uploaded. Sign out anyway?',{ok:'Sign out'})))return;
   await cloud.signOut();
   teamRows=[];linkedEmployees=[];selectedEmployee=null;selectingTicket=false;selectedTicketIds.clear();selectingPDF=false;selectedPDFIds.clear();
   list.replaceChildren();$('teamEmployeeBubbles').replaceChildren();
   $('teamDateOrder').textContent='Sorted by invoice date · newest first';
   $('teamEmployeesSummary').textContent='Select an employee to see their invoices.';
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
     window.SteelRockUI?.setAuthenticated(false);
     tell('Connect your own company database first.');
     return;
   }
   tell('Restoring your saved employee session…');
   await cloud.restore();
   setup();initializingSession=false;
   if(cloud.profile){await refresh();window.SteelRockAutoSave.changed();void uploadLocalQueue(false);}
 })().catch(err=>{tell('Team sign-in needs attention: '+err.message);console.error(err)});
})();
