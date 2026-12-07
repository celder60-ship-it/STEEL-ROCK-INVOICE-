/* Steel Rock manual 24-hour duty log — local to this browser. */
(function(){
 'use strict';
 const core=window.SteelRockDutyCore, get=id=>document.getElementById(id);
 if(!core)return;
 // The old editor has been removed from the timesheet. Keep its storage adapter
 // so the one-tap tracker can continue recording and older entries remain safe.
 if(!get('dutyPanel')){
   const KEY='steel-rock-duty-v1';
   window.SteelRockDutyLog={
     appendQuickPeriods(periods){
       if(!Array.isArray(periods)||periods.some(row=>!core.valid(row)))
         return {ok:false,error:'Invalid duty period. Please review the time entered.'};
       if(!periods.length)return {ok:true};
       let saved;
       try{
         const raw=localStorage.getItem(KEY);
         saved=raw?JSON.parse(raw):{entries:[]};
         if(!saved||!core.validBackup(saved.entries))
           return {ok:false,error:'Existing duty records are invalid. No entries were changed.'};
       }catch{
         return {ok:false,error:'Existing duty records could not be read. No entries were changed.'};
       }
       const next=[...saved.entries,...periods];
       if(!core.validBackup(next))
         return {ok:false,error:'A saved duty period overlaps this timer. No entries were changed.'};
       try{
         localStorage.setItem(KEY,JSON.stringify({...saved,entries:next}));
         return {ok:true};
       }catch{
         return {ok:false,error:'Could not save the duty period. Check device storage.'};
       }
     },
     refresh(){}
   };
   return;
 }
 const KEY='steel-rock-duty-v1';
 const endTime=get('dutyEnd'),endMidnight=get('dutyEndMidnight'),endPicker=get('dutyEndPick');
 function syncEndPicker(){
   endTime.disabled=endMidnight.checked;
   endTime.required=!endMidnight.checked;
   endPicker.disabled=endMidnight.checked;
 }
 endMidnight.addEventListener('change',syncEndPicker);
 endPicker.addEventListener('click',()=>{
   if(endTime.disabled)return;
   try{if(typeof endTime.showPicker==='function'){endTime.showPicker();return}}catch(e){}
   endTime.focus();endTime.click();
 });
 let db={entries:[]},editing=null;
 try{const saved=JSON.parse(localStorage.getItem(KEY)||'null');if(saved&&core.validBackup(saved.entries))db=saved}catch(e){console.warn('Duty log storage could not be read',e)}
 const escapeHtml=v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;','"':'&quot;'}[ch]));
 const employee=()=>get('employee').value.trim();
 const date=()=>get('dutyDate').value;
 const rows=()=>core.list(db.entries,employee(),date());
 const name=()=>employee()||'Employee';
 const userTime=()=>{const d=new Date();return String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0')};
 const notify=message=>{get('dutyNotice').textContent=message};
 const save=()=>{try{localStorage.setItem(KEY,JSON.stringify(db));notify('Duty entries saved on this device. Export a backup for safekeeping.');return true}catch(e){notify('Storage unavailable: export an existing backup before closing.');return false}};
 const hours=n=>(n/60).toFixed(2);
 function totals(){
   const t=core.daily(db.entries,employee(),date());
   get('dutyOffTotal').textContent=core.hours(t.off);
   get('dutyOnTotal').textContent=core.hours(t.on);
   get('dutyDrivingTotal').textContent=core.hours(t.driving);
   get('dutyUnlogged').textContent=core.hours(t.unlogged);
   get('dutyAccounted').textContent=core.hours(t.accounted)+' / 24h';
   get('dutyComplete').textContent=t.complete?'All 24 hours accounted for':'Not complete — enter remaining duty periods';
   get('dutyComplete').classList.toggle('duty-complete',t.complete);
   get('dutyLegend').textContent='Driving and on-duty time combined: '+core.hours(t.onDuty)+' (recorded time, not an HOS compliance determination).';
   return t;
 }
 function render(){
   const t=totals();
   const timeline=get('dutyTimeline'),entries=get('dutyEntries');
   timeline.replaceChildren();entries.replaceChildren();
   timeline.setAttribute('aria-label',name()+' duty timeline for '+date());
   const track=document.createElement('div');track.className='duty-track';
   for(const row of t.entries){
      const start=core.minutes(row.start),end=core.minutes(row.end,true);
      const b=document.createElement('div');
      b.className='duty-bar duty-'+row.status;
      b.style.left=(start/1440*100)+'%';b.style.width=((end-start)/1440*100)+'%';
      b.title=core.display[row.status]+' • '+row.start+'–'+row.end;
      b.setAttribute('aria-label',b.title);
      track.append(b);
   }
   timeline.append(track);
   const ticks=document.createElement('div');ticks.className='duty-ticks';
   for(const h of ['00','06','12','18','24']){const span=document.createElement('span');span.textContent=h+':00';ticks.append(span)}
   timeline.append(ticks);
   if(!employee()){entries.textContent='Enter your employee name above to create a 24-hour log.';return}
   if(!t.entries.length){entries.textContent='No duty periods recorded for this date.';return}
   for(const row of t.entries){
     const section=document.createElement('div');section.className='duty-entry';
     const details=document.createElement('div');
     const title=document.createElement('strong');title.textContent=core.display[row.status];
     const time=document.createElement('div');time.textContent=row.start+'–'+row.end+' · '+core.hours(core.minutes(row.end,true)-core.minutes(row.start));
     details.append(title,time);
     if(row.note){const note=document.createElement('small');note.textContent=row.note;details.append(note)}
     const controls=document.createElement('div');controls.className='duty-entry-actions';
     const editButton=document.createElement('button');editButton.type='button';editButton.textContent='Edit';editButton.onclick=()=>edit(row);
     const deleteButton=document.createElement('button');deleteButton.type='button';deleteButton.textContent='Delete';deleteButton.className='danger';deleteButton.onclick=()=>{
       if(!confirm('Delete this '+core.display[row.status]+' period?'))return;
       db.entries=db.entries.filter(x=>x.id!==row.id);if(editing===row.id)reset();save();render();
     };
     controls.append(editButton,deleteButton);section.append(details,controls);entries.append(section);
   }
 }
 function reset(){
   editing=null;
   get('dutyForm').reset();get('dutyStart').value='08:00';endTime.value='17:00';endMidnight.checked=false;syncEndPicker();get('dutyStatus').value='on';
   get('dutySave').textContent='Save duty period';get('dutyCancel').hidden=true;get('dutyError').textContent='';
 }
 function edit(row){
   editing=row.id;
   get('dutyStatus').value=row.status;get('dutyStart').value=row.start;endMidnight.checked=row.end==='24:00';endTime.value=endMidnight.checked?'17:00':row.end;syncEndPicker();get('dutyNote').value=row.note||'';
   get('dutySave').textContent='Update duty period';get('dutyCancel').hidden=false;
   get('dutyPanel').scrollIntoView({behavior:'smooth',block:'start'});
 }
 get('dutyForm').onsubmit=e=>{
   e.preventDefault();const error=get('dutyError');error.textContent='';
   if(!employee()){error.textContent='Enter an employee name in the timesheet above first.';get('employee').focus();return}
   const row={id:editing||crypto.randomUUID?.()||'duty-'+Date.now()+'-'+Math.random().toString(36).slice(2),
     employee:employee(),date:date(),status:get('dutyStatus').value,
     start:get('dutyStart').value,end:endMidnight.checked?'24:00':endTime.value,note:get('dutyNote').value.trim()};
   if(!core.valid(row)){error.textContent='Enter valid times in one day (00:00–24:00). End must be later than start. Use 24:00 only for midnight at the end of this day.';return}
   if(db.entries.some(old=>old.id!==row.id&&core.overlap(old,row))){
     error.textContent='This duty period overlaps another record. Edit or remove the overlapping period first.';return;
   }
   const next=db.entries.filter(old=>old.id!==row.id);next.push(row);db.entries=next;
   if(!save()){error.textContent='Could not save duty entries on this device';return}
   reset();render();
 };
 get('dutyCancel').onclick=reset;
 get('dutyDate').onchange=()=>{reset();render()};
 get('employee').addEventListener('input',()=>{reset();render()});
 get('dutyToday').onclick=()=>{get('dutyDate').value=new Date().getFullYear()+'-'+String(new Date().getMonth()+1).padStart(2,'0')+'-'+String(new Date().getDate()).padStart(2,'0');reset();render()};
 get('dutyExport').onclick=()=>{
   const list=rows(),q=v=>'"'+String(v??'').replace(/"/g,'""').replace(/^[=+@\-]/,m=>"'"+m)+'"';
   const data=[['Employee','Date','Status','Start','End','Duration hours','Notes'],...list.map(r=>[r.employee,r.date,core.display[r.status],r.start,r.end,hours(core.minutes(r.end,true)-core.minutes(r.start)),r.note||''])];
   const text='\ufeff'+data.map(line=>line.map(q).join(',')).join('\r\n');
   const url=URL.createObjectURL(new Blob([text],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='Steel-Rock-Duty-'+date()+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),5000);
 };
 get('dutyBackup').onclick=()=>{
   const a=document.createElement('a'),url=URL.createObjectURL(new Blob([JSON.stringify(db,null,2)],{type:'application/json'}));
   a.href=url;a.download='Steel-Rock-Duty-Backup.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),5000);
 };
 get('dutyRestore').onclick=()=>get('dutyRestoreFile').click();
 get('dutyRestoreFile').onchange=async e=>{
   try{
     const file=e.target.files[0];if(!file)return;
     const candidate=JSON.parse(await file.text());
     if(!candidate||!core.validBackup(candidate.entries))throw Error('Invalid or overlapping duty periods in backup');
     if(!confirm('Replace only this device’s 24-hour duty records? Export your current duty backup first.'))return;
     db={entries:candidate.entries};if(!save())return;reset();render();
   }catch(err){get('dutyError').textContent=err.message||'Could not import the backup'}
   finally{e.target.value=''}
 };
 get('dutyPrint').onclick=()=>{
   if(!employee()){get('dutyError').textContent='Enter employee name before printing';return}
   const t=core.daily(db.entries,employee(),date());
   if(!t.complete&&!confirm('Only '+core.hours(t.accounted)+' are recorded. Print an incomplete 24-hour log?'))return;
   document.body.classList.add('duty-print');
   window.addEventListener('afterprint',()=>document.body.classList.remove('duty-print'),{once:true});
   window.print();
 };
 // Shared write path for one-tap status changes. Keep the manual editor and
 // its backups in sync rather than writing another copy of duty records.
 window.SteelRockDutyLog={
   appendQuickPeriods(periods){
     if(!Array.isArray(periods)||periods.some(r=>!core.valid(r)))
       return {ok:false,error:'Invalid duty period. Please review the times manually.'};
     if(periods.length===0)return {ok:true};
     const next=[...db.entries,...periods];
     if(!core.validBackup(next))return {ok:false,error:'A saved duty period overlaps this timer. Correct the overlapping record before switching.'};
     const old=db.entries;db.entries=next;
     if(!save()){db.entries=old;return {ok:false,error:'Could not save duty periods. Check device storage before continuing.'}}
     // Show the recorded date and refresh all original daily views.
     if(core.sameEmployee(employee(),periods[0].employee)){
       get('dutyDate').value=periods[periods.length-1].date;
       reset();render();
     }
     return {ok:true};
   },
   refresh:render
 };
 get('dutyDate').value=(()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')})();
 reset();render();
})();
