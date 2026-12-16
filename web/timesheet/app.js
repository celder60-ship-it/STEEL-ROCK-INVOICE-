'use strict';
const $=id=>document.getElementById(id), key='steel-rock-timesheet-v1';
const ids=['date','job','site','start','end','travel','km','unit','notes'];
const SCHEDULE_VERSION=12;
const empty=()=>({entries:[],employee:'',signoffs:{},draft:null,scheduleVersion:SCHEDULE_VERSION});
let db=empty(),editing=null;
try{const x=JSON.parse(localStorage.getItem(key));if(x&&Array.isArray(x.entries)&&x.signoffs)db=x}catch{}
const scheduleMigrated=db.scheduleVersion!==SCHEDULE_VERSION;
if(scheduleMigrated){db.scheduleVersion=SCHEDULE_VERSION;}
const day=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
const dateObj=s=>new Date(s+'T12:00:00');
function offset(s,n){const d=dateObj(s);d.setDate(d.getDate()+n);return day(d)}
function monthStart(s){return String(s).slice(0,7)+'-01'}
function shiftMonth(s,n){const d=dateObj(monthStart(s));d.setMonth(d.getMonth()+n);return day(d)}
// Cutoff days are included in the ending period: 26th–10th, 11th–25th.
function periodStart(date){
 const d=Number(date.slice(8,10)), month=date.slice(0,7);
 if(d<=10)return shiftMonth(date,-1).slice(0,7)+'-26';
 if(d<=25)return month+'-11';
 return month+'-26';
}
function periodEnd(start){
 return start.endsWith('-11')?start.slice(0,7)+'-25':shiftMonth(start,1).slice(0,7)+'-10';
}
function selectedPeriodStart(){return periodStart($('week').value)}
function inPeriod(date,start){return date>=start&&date<=periodEnd(start)}
const today=()=>day(new Date());
const fmt=n=>Number(n).toFixed(2), nameKey=v=>String(v).trim().toLowerCase();
const mins=t=>{if(!/^\d{2}:\d{2}$/.test(t))return NaN;const [h,m]=t.split(':').map(Number);return h<24&&m<60?h*60+m:NaN};
function duration(r){const a=mins(r.start),b=mins(r.end);if(!Number.isFinite(a)||!Number.isFinite(b))return NaN;return (b-a+1440)%1440}
function work(r){return duration(r)/60}
function total(r){return work(r)+Number(r.travel)}
const uid=()=>globalThis.crypto?.randomUUID?.()||Date.now()+'-'+Math.random().toString(36).slice(2);
let toastTimer;
function toast(msg){$('toast').textContent=msg;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,3500)}
function persist(){try{localStorage.setItem(key,JSON.stringify(db));$('status').textContent='Saved on this device • No login required';return true}catch{$('status').textContent='Storage unavailable — export a backup before closing';return false}}
function fields(){return Object.fromEntries(ids.map(id=>[id,$(id).value]))}
function draft(){db.draft={...fields(),editing};persist()}
function selected(){return db.entries.filter(r=>nameKey(r.employee)===nameKey($('employee').value)&&inPeriod(r.date,selectedPeriodStart())).sort((a,b)=>(a.date+a.start).localeCompare(b.date+b.start))}
function sums(rows){return rows.reduce((a,r)=>({work:a.work+work(r),travel:a.travel+Number(r.travel),km:a.km+Number(r.km||0),total:a.total+total(r)}),{work:0,travel:0,km:0,total:0})}
function signKey(){return JSON.stringify(['semimonthly-10-25',nameKey($('employee').value),selectedPeriodStart()])}
function foldersForYear(year){
 const result=[];
 for(let month=1;month<=12;month++){
   const prefix=String(year).padStart(4,'0')+'-'+String(month).padStart(2,'0');
   for(const cutoff of ['10','25']){
     const end=prefix+'-'+cutoff;
     result.push({start:periodStart(end),end});
   }
 }
 return result.reverse();
}
function renderPeriodFolders(){
 const year=Number($('folderYear').value), container=$('periodFolders');
 if(!Number.isInteger(year)||year<1900||year>9998)return;
 const employee=nameKey($('employee').value), active=selectedPeriodStart(), current=periodStart(today());
 const grouped=new Map();
 for(const row of db.entries){
   if(nameKey(row.employee)!==employee||!validDate(row.date))continue;
   const start=periodStart(row.date);
   if(!grouped.has(start))grouped.set(start,[]);
   grouped.get(start).push(row);
 }
 container.replaceChildren();
 for(const folder of foldersForYear(year)){
   const rows=grouped.get(folder.start)||[], stats=sums(rows);
   const b=document.createElement('button');b.type='button';b.className='period-folder';
   b.setAttribute('aria-pressed',String(folder.start===active));
   const heading=document.createElement('strong');
   heading.textContent=folder.start+' — '+folder.end;
   const label=document.createElement('small');
   label.textContent=(folder.start===current?'Current period · ':'')+rows.length+' entries · '+fmt(stats.total)+' h';
   const cutoff=document.createElement('span');cutoff.className='folder-cutoff';cutoff.textContent='Cutoff '+folder.end;
   b.append(heading,label,cutoff);
   b.onclick=()=>{selectWeek(folder.end);$('selectedSheet').scrollIntoView({behavior:'smooth',block:'start'})};
   container.append(b);
 }
}
// Pay estimates are private, session-only calculations, not shared payroll records.
const REGULAR_RATE=40, OVERTIME_RATE=50, DAILY_REGULAR_LIMIT=10;
let payOwner=null, payProfile=null, payTravel=false, payOpen=false, payRequest=0;
const cad=n=>new Intl.NumberFormat('en-CA',{style:'currency',currency:'CAD'}).format(n);
function privatePayRows(entries,profile,owner){
 if(!profile?.active||!owner||!profile.display_name)return [];
 const name=nameKey(profile.display_name);
 return entries.filter(r=>valid(r)&&(r.ownerId?r.ownerId===owner:nameKey(r.employee)===name));
}
function payStats(rows,includeTravel){
 const s=sums(rows), days=new Map();
 for(const r of rows){
   const minutes=duration(r)+(includeTravel?Number(r.travel)*60:0);
   days.set(r.date,(days.get(r.date)||0)+minutes);
 }
 let regularMinutes=0,overtimeMinutes=0;
 for(const minutes of days.values()){
   regularMinutes+=Math.min(DAILY_REGULAR_LIMIT*60,minutes);
   overtimeMinutes+=Math.max(0,minutes-DAILY_REGULAR_LIMIT*60);
 }
 const regular=regularMinutes/60,overtime=overtimeMinutes/60,paid=regular+overtime;
 return {...s,regular,overtime,paid,gross:regular*REGULAR_RATE+overtime*OVERTIME_RATE};
}
function clearPrivatePay(){
 payOpen=false;payTravel=false;payOwner=null;payProfile=null;
 $('payTravel').checked=false;$('payDetails').hidden=true;
 for(const id of ['payPerson','payPeriodTitle','payPeriodHours','payPeriodRegular','payPeriodOvertime','payPeriodGross','payYearTitle','payYearHours','payYearRegular','payYearOvertime','payYearGross','payYtdHours','payYtdGross'])$(id).textContent='—';
 $('payPeriodRows').replaceChildren();
}
function currentPayIdentity(){
 const cloud=window.SteelRockCloud;
 const p=cloud?.profile,owner=cloud?.user?.id;
 if(!p?.active||!owner||p.user_id!==owner)return null;
 return {p,owner};
}
function renderPrivatePay(){
 if(!payOpen)return;
 const identity=currentPayIdentity();
 if(!identity||identity.owner!==payOwner){clearPrivatePay();$('payStatus').textContent='Sign in to your own employee account to view estimates.';return}
 const rows=privatePayRows(db.entries,identity.p,identity.owner);
 const start=selectedPeriodStart(),cutoff=periodEnd(start),year=cutoff.slice(0,4);
 const period=payStats(rows.filter(r=>inPeriod(r.date,start)),payTravel);
 const annualRows=rows.filter(r=>r.date.slice(0,4)===year);
 const annual=payStats(annualRows,payTravel);
 const ytd=payStats(annualRows.filter(r=>r.date<=today()),payTravel);
 $('payPerson').textContent=identity.p.display_name+' · Personal estimate';
 $('payPeriodTitle').textContent=start+' to '+cutoff;
 $('payPeriodHours').textContent=fmt(period.work)+' h';
 $('payPeriodRegular').textContent=fmt(period.regular)+' h';
 $('payPeriodOvertime').textContent=fmt(period.overtime)+' h';
 $('payPeriodGross').textContent=cad(period.gross);
 $('payYearTitle').textContent=year+' calendar year · recorded entries';
 $('payYearHours').textContent=fmt(annual.work)+' h';
 $('payYearRegular').textContent=fmt(annual.regular)+' h';
 $('payYearOvertime').textContent=fmt(annual.overtime)+' h';
 $('payYearGross').textContent=cad(annual.gross);
 $('payYtdHours').textContent=fmt(ytd.work)+' h';
 $('payYtdGross').textContent=cad(ytd.gross);
 const table=$('payPeriodRows');table.replaceChildren();
 for(const f of foldersForYear(Number(year))){
   const x=payStats(rows.filter(r=>inPeriod(r.date,f.start)),payTravel);
   const tr=document.createElement('tr');
   for(const value of [f.start+' to '+f.end,fmt(x.work),fmt(x.regular),fmt(x.overtime),cad(x.gross)]){
     const td=document.createElement('td');td.textContent=value;tr.append(td);
   }
   table.append(tr);
 }
}
async function openPrivatePay(){
 const request=++payRequest,cloud=window.SteelRockCloud;
 $('payStatus').textContent='Checking your employee sign-in…';$('openPrivatePay').disabled=true;
 try{
   if(!cloud?.configured)throw Error('Employee sign-in is unavailable.');
   await cloud.restore();
   if(request!==payRequest)return;
   const identity=currentPayIdentity();
   if(!identity)throw Error('Sign in to the invoice app with your own employee account first.');
   if(payOwner!==identity.owner)clearPrivatePay();
   payOwner=identity.owner;payProfile=identity.p;payOpen=true;
   $('payDetails').hidden=false;$('payStatus').textContent='Only your signed-in account is used. Estimates are not saved or exported.';
   renderPrivatePay();
 }catch(error){if(request===payRequest){clearPrivatePay();$('payStatus').textContent=error.message||'Could not verify your account.'}}
 finally{$('openPrivatePay').disabled=false}
}
function showSign(){const s=db.signoffs[signKey()]||{};$('supervisor').value=s.supervisor||'';$('signed').value=s.signed||''}
function weekRender(){const start=selectedPeriodStart(),end=periodEnd(start);const rows=selected(),s=sums(rows);$('range').textContent=start+' to '+end+' (inclusive) • '+rows.length+' entries';$('periodCutoff').textContent='Cutoff: '+end+' • '+(Math.round((Date.parse(end+'T00:00:00Z')-Date.parse(start+'T00:00:00Z'))/86400000)+1)+' calendar days';$('workTotal').textContent=fmt(s.work);$('travelTotal').textContent=fmt(s.travel);$('kmTotal').textContent=Number(s.km.toFixed(1)).toString();$('grandTotal').textContent=fmt(s.total);renderPeriodFolders();renderPrivatePay();const el=$('entries');el.replaceChildren();if(!rows.length){const p=document.createElement('p');p.className='hint';p.textContent='No entries for this employee and timesheet period.';el.append(p)}
for(const r of rows){const row=document.createElement('div');row.className='entry';const a=document.createElement('div'),h=document.createElement('h3'),p=document.createElement('p'),detail=document.createElement('p');h.textContent=r.date+' • '+(r.site||'No site entered');p.textContent=r.start+' – '+r.end+(mins(r.end)<mins(r.start)?' (+1 day)':'')+' • Travel '+fmt(r.travel)+' h';detail.textContent=[r.job?'Job: '+r.job:'',r.unit?'Unit: '+r.unit:'',Number(r.km)?r.km+' km':'',r.notes].filter(Boolean).join('\n');const controls=document.createElement('div');controls.className='buttons';for(const [label,fn] of [['Edit',()=>edit(r)],['Delete',()=>remove(r)]]){const b=document.createElement('button');b.textContent=label;b.type='button';if(label==='Delete')b.className='danger';b.onclick=fn;controls.append(b)}a.append(h,p,detail,controls);const hrs=document.createElement('div');hrs.className='hours';hrs.textContent=fmt(total(r))+' h';row.append(a,hrs);el.append(row)}}
function updateEntry(){const r=fields(),w=work(r),t=total(r);$('entryWork').textContent=Number.isFinite(w)&&w>=0?fmt(w):'—';$('entryTotal').textContent=Number.isFinite(t)&&t>=0?fmt(t):'—'}
let ticketRequest=0;
async function fillLatestTicket(){
 const request=++ticketRequest,job=$('job'),site=$('site'),employee=$('employee');
 if(editing||(job.value.trim()&&site.value.trim()))return;
 const cloud=window.SteelRockCloud;
 if(!cloud?.configured)return;
 const initialEmployee=employee.value,initialJob=job.value,initialSite=site.value;
 try{
   const profile=cloud.profile||await cloud.restore();
   if(!profile?.active||!cloud.user?.id)return;
   if(initialEmployee.trim()&&nameKey(initialEmployee)!==nameKey(profile.display_name))return;
   const latest=await cloud.latestOwnTicketDetails();
   if(!latest?.number||latest.number.length>80||request!==ticketRequest||editing||job.value!==initialJob||site.value!==initialSite||employee.value!==initialEmployee)return;
   if(initialJob.trim()&&initialJob.trim()!==latest.number)return;
   let changed=false;
   if(!initialJob.trim()){job.value=latest.number;changed=true}
   const location=[latest.customer,latest.location].map(v=>String(v??'').trim()).filter(Boolean).filter((v,i,all)=>all.indexOf(v)===i).join(' — ');
   if(!initialSite.trim()&&location){site.value=location.slice(0,250);changed=true}
   if(changed)draft();
 }catch(error){console.warn('Latest ticket details unavailable; enter them manually.',error)}
}
function reset(){ticketRequest++;editing=null;for(const id of ids)$(id).value=['travel','km'].includes(id)?'0':id==='date'?today():'';if(!inPeriod($('date').value,selectedPeriodStart()))$('date').value=selectedPeriodStart();$('editorTitle').textContent='New daily entry';$('saveEntry').textContent='Save entry';$('cancelEdit').hidden=true;$('formError').textContent='';updateEntry();draft();fillLatestTicket()}
function edit(r){ticketRequest++;editing=r.id;for(const id of ids)$(id).value=r[id]??'';$('editorTitle').textContent='Edit daily entry';$('saveEntry').textContent='Update entry';$('cancelEdit').hidden=false;updateEntry();draft();$('editor').scrollIntoView({behavior:'smooth'})}
function remove(r){if(!confirm('Delete the entry for '+r.date+'?'))return;db.entries=db.entries.filter(x=>x.id!==r.id);if(editing===r.id)reset();persist();weekRender();toast('Entry deleted')}
function validDate(v){return /^\d{4}-\d{2}-\d{2}$/.test(v)&&!isNaN(dateObj(v))&&day(dateObj(v))===v}
function valid(r){return r&&typeof r.id==='string'&&typeof r.employee==='string'&&r.employee.trim()&&validDate(r.date)&&Number.isFinite(duration(r))&&duration(r)>0&&work(r)>=0&&Number.isFinite(Number(r.travel))&&Number(r.travel)>=0&&total(r)<=24&&Number.isFinite(Number(r.km))&&Number(r.km)>=0&&['job','site','unit','notes'].every(k=>typeof r[k]==='string')}
function selectWeek(v){
 const start=periodStart(validDate(v)?v:today());
 $('week').value=periodEnd(start);$('folderYear').value=periodEnd(start).slice(0,4);db.week=start;persist();showSign();weekRender();
}
function selectDatePeriod(v){selectWeek(v)}
$('employee').value=db.employee||'';
const initialPeriod=periodStart(!scheduleMigrated&&validDate(db.week)?db.week:today());
$('week').value=periodEnd(initialPeriod);$('folderYear').value=periodEnd(initialPeriod).slice(0,4);db.week=initialPeriod;if(scheduleMigrated)persist();
$('folderYear').onchange=()=>{if(!Number.isInteger(Number($('folderYear').value))||Number($('folderYear').value)<1900||Number($('folderYear').value)>9998)$('folderYear').value=periodEnd(selectedPeriodStart()).slice(0,4);renderPeriodFolders()};
$('backToPeriods').onclick=()=>$('periodLibrary').scrollIntoView({behavior:'smooth',block:'start'});
$('openPrivatePay').onclick=openPrivatePay;
$('closePrivatePay').onclick=()=>{payRequest++;clearPrivatePay();$('payStatus').textContent='Private estimates closed.'};
$('payTravel').onchange=()=>{payTravel=$('payTravel').checked;renderPrivatePay()};
window.SteelRockCloud?.onChange(()=>{const identity=currentPayIdentity();if(payOpen&&(!identity||identity.owner!==payOwner)){payRequest++;clearPrivatePay();$('payStatus').textContent='Employee account changed. Open your own estimates again.'}});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&payOpen){payRequest++;clearPrivatePay();$('payStatus').textContent='Private estimates closed for privacy. Reopen to view.'}});
$('employee').addEventListener('input',()=>{db.employee=$('employee').value;persist();showSign();weekRender()});
$('week').onchange=()=>selectWeek($('week').value);$('prev').onclick=()=>selectWeek(offset(selectedPeriodStart(),-1));$('next').onclick=()=>selectWeek(offset(periodEnd(selectedPeriodStart()),1));$('today').onclick=()=>selectDatePeriod(today());
for(const id of ids)$(id).addEventListener('input',()=>{if(id==='job'||id==='site')ticketRequest++;updateEntry();draft()});
$('entryForm').onsubmit=e=>{e.preventDefault();const prior=db.entries.find(x=>x.id===editing);const r={...prior,...fields(),id:editing||uid(),employee:$('employee').value.trim()};r.km=r.km||'0';const own=currentPayIdentity();if(!prior&&own&&nameKey(r.employee)===nameKey(own.p.display_name))r.ownerId=own.owner;if(!valid(r)){$('formError').textContent='Enter an employee name and valid shift. Shift plus outside travel cannot exceed 24 hours.';return}
if(!inPeriod(r.date,selectedPeriodStart())&&!confirm('This entry belongs to the timesheet ending '+periodEnd(periodStart(r.date))+'. Save it in that separate pay period?'))return;
const interval=x=>{const d=dateObj(x.date);d.setHours(0,0,0,0);const a=d.getTime()+mins(x.start)*60000;return [a,a+duration(x)*60000]};const [a,b]=interval(r);if(db.entries.some(x=>x.id!==r.id&&nameKey(x.employee)===nameKey(r.employee)&&(()=>{const [c,d]=interval(x);return a<d&&b>c})())){if(!confirm('This shift overlaps another saved shift. Save anyway?'))return}
db.entries=db.entries.filter(x=>x.id!==r.id);db.entries.push(r);db.employee=r.employee;selectDatePeriod(r.date);reset();persist();weekRender();toast('Entry saved')};
$('clear').onclick=reset;$('cancelEdit').onclick=reset;
for(const id of ['supervisor','signed'])$(id).oninput=()=>{db.signoffs[signKey()]={supervisor:$('supervisor').value,signed:$('signed').value};persist()};
$('restore').onclick=()=>$('file').click();
$('file').onchange=async e=>{try{const f=e.target.files[0];if(!f)return;const x=JSON.parse(await f.text());if(!x||!Array.isArray(x.entries)||!x.entries.every(valid)||!x.signoffs||typeof x.signoffs!=='object'||Array.isArray(x.signoffs)||new Set(x.entries.map(r=>r.id)).size!==x.entries.length)throw Error('Invalid timesheet backup');if(!confirm('Replace all local timesheet records with this backup?'))return;db={...empty(),...x};db.scheduleVersion=SCHEDULE_VERSION; $('employee').value=db.employee||'';selectWeek(db.week||today());reset();persist();showSign();weekRender();toast('Backup imported')}catch(err){alert(err.message||'Could not import backup')}finally{e.target.value=''}};
if(db.draft&&ids.every(id=>typeof db.draft[id]==='string')){for(const id of ids)$(id).value=db.draft[id];editing=db.entries.some(r=>r.id===db.draft.editing)?db.draft.editing:null;if(editing){$('editorTitle').textContent='Edit daily entry';$('saveEntry').textContent='Update entry';$('cancelEdit').hidden=false}}else reset();
updateEntry();showSign();weekRender();if(!editing&&(!$('job').value.trim()||!$('site').value.trim()))fillLatestTicket();
if(!window.InvoiceAndroid&&location.protocol==='https:'&&'serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js',{scope:'./'}).catch(()=>{});
