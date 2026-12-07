'use strict';
(function(){
 const cloud=window.SteelRockCloud;
 const $=id=>document.getElementById(id);
 const money=n=>new Intl.NumberFormat('en-CA',{style:'currency',currency:'CAD'}).format(n);
 let rows=[],employeeFilter='';
 function status(text,error=false){$('status').textContent=text;$('status').className=error?'error':'ok'}
 function cardsVisible(show){$('dashboard').hidden=!show;$('results').hidden=!show;$('login').hidden=show}
 function displayMode(){
   if(!cloud?.configured){
     $('unconfigured').hidden=false;$('login').hidden=true;
     status('Team sync is not configured yet.',true);return false;
   }
   const p=cloud.profile;
   if(!p){cardsVisible(false);status('Employer sign in required.');return false}
   if(p.role!=='employer'){
     cardsVisible(false);$('login').hidden=true;
     status('Access denied. This account is an employee, not an authorized employer.',true);
     return false;
   }
   cardsVisible(true);$('account').textContent=p.display_name;
   return true;
 }
 function invoiceTotal(inv){
   const lines=Array.isArray(inv?.rows)?inv.rows:[];
   const base=lines.find(x=>x&&x.formula!=='fuel15');
   const baseCents=Math.round((Number(base?.qty)||0)*(Number(base?.price)||0)*100);
   const subtotal=lines.reduce((sum,r)=>{
     if(r?.formula==='fuel15')return sum+Math.round(baseCents*.15);
     return sum+Math.round((Number(r?.qty)||0)*(Number(r?.price)||0)*100);
   },0);
   return (subtotal+Math.round(subtotal*.05))/100;
 }
 function render(){
   const names=[...new Set(rows.map(r=>r.employee_name||'Unassigned'))].sort();
   $('invoiceCount').textContent=rows.length;
   $('employeeCount').textContent=names.length;
   $('amountTotal').textContent=money(rows.reduce((s,r)=>s+invoiceTotal(r.data),0));
   const selector=$('employees');selector.replaceChildren();
   for(const name of ['All employees',...names]){
     const btn=document.createElement('button');
     btn.textContent=name+' ('+(name==='All employees'?rows.length:rows.filter(r=>r.employee_name===name).length)+')';
     const chosen=name==='All employees'?'':name;
     btn.className=employeeFilter===chosen?'active':'';
     btn.onclick=()=>{employeeFilter=chosen;render()};
     selector.append(btn);
   }
   const q=$('filters').value.toLowerCase().trim();
   const filtered=rows.filter(r=>
     (!employeeFilter||employeeFilter===r.employee_name)&&
     [r.employee_name,r.invoice_number,r.data?.customer,r.data?.date,r.data?.location]
        .some(v=>String(v??'').toLowerCase().includes(q))
   );
   const box=$('cards');box.replaceChildren();
   $('empty').textContent=filtered.length?'':'No matching invoices. Employees must sign in and save their invoices to send them here.';
   for(const r of filtered){
     const item=document.createElement('article');item.className='card';
     const number=document.createElement('h3');number.textContent='Invoice #'+r.invoice_number;
     const name=document.createElement('p');name.className='employee';name.textContent='Employee: '+r.employee_name;
     const customer=document.createElement('p');customer.textContent='Customer: '+(r.data?.customer||'Not entered');
     const date=document.createElement('p');date.textContent='Invoice date: '+(r.data?.date||'Not entered');
     const amount=document.createElement('p');amount.className='total';amount.textContent=money(invoiceTotal(r.data));
     const modified=document.createElement('p');modified.className='hint';modified.textContent='Last saved: '+new Date(r.updated_at).toLocaleString();
     const edit=document.createElement('a');edit.className='action primary';edit.href='../?cloudInvoice='+encodeURIComponent(r.id);
     edit.textContent='Open & edit invoice';
     item.append(number,name,customer,date,amount,modified,edit);box.append(item);
   }
 }
 async function refresh(){
   if(!cloud.profile||cloud.profile.role!=='employer')return;
   status('Loading invoices from the shared database…');
   try{
     rows=await cloud.listInvoices();
     render();status('Updated · '+rows.length+' invoices received');
   }catch(error){status('Could not load invoices: '+error.message,true)}
 }
 $('login').onsubmit=async e=>{
   e.preventDefault();
   const btn=$('login').querySelector('button');btn.disabled=true;
   try{
     await cloud.signIn($('email').value.trim(),$('password').value);
     $('password').value='';
     if(displayMode())await refresh();
   }catch(error){status('Sign-in failed: '+error.message,true)}
   finally{btn.disabled=false}
 };
 $('refresh').onclick=refresh;
 $('filters').oninput=render;
 $('logout').onclick=async()=>{
   await cloud.signOut();rows=[];employeeFilter='';
   // Clear employer's local cloud cache when leaving the employer portal.
   try{
     const key='field-invoice-v1',db=JSON.parse(localStorage.getItem(key)||'null');
     if(db&&Array.isArray(db.invoices)){
       db.invoices=db.invoices.filter(i=>!i.cloudId);
       if(db.draft?.cloudId)db.draft=null;
       localStorage.setItem(key,JSON.stringify(db));
     }
   }catch{}
   displayMode();
 };
 async function init(){
   if(!cloud.configured){displayMode();return}
   await cloud.restore();
   if(displayMode())await refresh();
 }
 init().catch(error=>status('Connection error: '+error.message,true));
})();
