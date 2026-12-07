/* Manual 24-hour duty-status timesheet. Not an automatic vehicle ELD. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.SteelRockDutyCore=api;
})(typeof globalThis!=='undefined'?globalThis:null,function(){
  'use strict';
  const STATUSES=['off','on','driving'];
  const display={off:'Off duty',on:'On duty (not driving)',driving:'Driving'};
  const pad=n=>String(n).padStart(2,'0');
  function minutes(time,allowEndOfDay=false){
    if(allowEndOfDay&&time==='24:00')return 1440;
    if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(time||'')))return NaN;
    const [h,m]=time.split(':').map(Number);
    return 60*h+m;
  }
  function validDate(value){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(String(value||'')))return false;
    const dt=new Date(value+'T12:00:00Z');
    return Number.isFinite(dt.getTime())&&dt.toISOString().slice(0,10)===value;
  }
  function valid(row){
    if(!row||typeof row.id!=='string'||!row.id||
      typeof row.employee!=='string'||!row.employee.trim()||
      !validDate(row.date)||!STATUSES.includes(row.status)||
      typeof row.start!=='string'||typeof row.end!=='string'||
      (row.note!==undefined&&(typeof row.note!=='string'||row.note.length>240)))return false;
    const start=minutes(row.start),end=minutes(row.end,true);
    return Number.isFinite(start)&&Number.isFinite(end)&&start<end;
  }
  const sameEmployee=(a,b)=>String(a||'').trim().toLocaleLowerCase()===String(b||'').trim().toLocaleLowerCase();
  function overlap(a,b){
    return sameEmployee(a.employee,b.employee)&&a.date===b.date&&
      minutes(a.start)<minutes(b.end,true)&&minutes(a.end,true)>minutes(b.start);
  }
  function list(rows,employee,date){
    return (Array.isArray(rows)?rows:[]).filter(r=>valid(r)&&sameEmployee(r.employee,employee)&&r.date===date)
      .sort((a,b)=>minutes(a.start)-minutes(b.start)||minutes(a.end,true)-minutes(b.end,true));
  }
  function daily(rows,employee,date){
    const parts=list(rows,employee,date),totals={off:0,on:0,driving:0};
    for(const row of parts)totals[row.status]+=minutes(row.end,true)-minutes(row.start);
    const accounted=totals.off+totals.on+totals.driving;
    return {...totals,accounted,unlogged:Math.max(0,1440-accounted),
      onDuty:totals.on+totals.driving,complete:accounted===1440,entries:parts};
  }
  function gaps(rows,employee,date){
    const parts=list(rows,employee,date);const out=[];let cursor=0;
    for(const r of parts){const start=minutes(r.start),end=minutes(r.end,true);if(start>cursor)out.push([cursor,start]);cursor=Math.max(cursor,end)}
    if(cursor<1440)out.push([cursor,1440]);return out;
  }
  function clock(n){return n===1440?'24:00':pad(Math.floor(n/60))+':'+pad(n%60)}
  function hours(n){return Math.floor(n/60)+'h '+pad(n%60)+'m'}
  // Split a one-tap duty interval into midnight-bounded daily records.
  // Store timestamps as instants, but display and log local clock times.
  function quickSegments(employee,status,startIso,endIso,prefix='quick'){
    if(typeof employee!=='string'||!employee.trim()||!STATUSES.includes(status))throw Error('Invalid quick duty status');
    const from=new Date(startIso),to=new Date(endIso);
    if(!Number.isFinite(from.getTime())||!Number.isFinite(to.getTime())||to<from)throw Error('Invalid quick duty interval');
    if(to-from>366*86400000)throw Error('Duty interval too long; correct the active timer');
    const parts=[];let cursor=new Date(from),index=0;
    while(cursor<to){
      const midnight=new Date(cursor.getFullYear(),cursor.getMonth(),cursor.getDate()+1);
      const stop=new Date(Math.min(to.getTime(),midnight.getTime()));
      const day=cursor.getFullYear()+'-'+pad(cursor.getMonth()+1)+'-'+pad(cursor.getDate());
      const start=pad(cursor.getHours())+':'+pad(cursor.getMinutes());
      const end=stop.getTime()===midnight.getTime()?'24:00':pad(stop.getHours())+':'+pad(stop.getMinutes());
      const row={id:prefix+'-'+index++,employee:employee.trim(),date:day,status,start,end,note:'One-tap duty tracker'};
      if(row.start!==row.end){
        if(!valid(row))throw Error('Clock transition needs manual correction; check daylight saving time');
        parts.push(row);
      }
      cursor=stop;
    }
    return parts;
  }
  function validBackup(rows){
    if(!Array.isArray(rows))return false;
    const ids=new Set();
    for(let i=0;i<rows.length;i++){
      const r=rows[i];
      if(!valid(r)||ids.has(r.id))return false;
      ids.add(r.id);
      if(rows.slice(0,i).some(prior=>overlap(r,prior)))return false;
    }
    return true;
  }
  return {STATUSES,display,minutes,validDate,valid,sameEmployee,overlap,list,daily,gaps,clock,hours,quickSegments,validBackup};
});
