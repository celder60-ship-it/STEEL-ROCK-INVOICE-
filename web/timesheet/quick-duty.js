/* One-tap manual duty tracker. Not GPS, telematics or a certified ELD. */
(function(){
  'use strict';
  const core=window.SteelRockDutyCore,log=window.SteelRockDutyLog;
  const get=id=>document.getElementById(id);
  if(!core||!log||!get('quickPanel'))return;
  const KEY='steel-rock-quick-duty-active-v1',DUTY_KEY='steel-rock-duty-v1';
  const input=get('quickEmployee'),employee=get('employee'),notice=get('quickMessage');
  const buttons=Array.from(document.querySelectorAll('[data-quick-status]'));
  let active=null;
  const clock=d=>String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0');
  const today=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
  const label={driving:'Driving',on:'On duty',off:'Off duty'};
  const valid=x=>x&&typeof x.employee==='string'&&x.employee.trim()&&core.STATUSES.includes(x.status)&&
    typeof x.since==='string'&&Number.isFinite(Date.parse(x.since));
  function load(){
    try{const value=JSON.parse(localStorage.getItem(KEY)||'null');return valid(value)?value:null}catch{return null}
  }
  function message(value,isError=false){
    notice.textContent=value;notice.classList.toggle('error',isError);
  }
  function duration(ms){return core.hours(Math.max(0,Math.floor(ms/60000)))}
  function recordedToday(){
    let data={entries:[]};
    try{const saved=JSON.parse(localStorage.getItem(DUTY_KEY)||'null');if(saved&&Array.isArray(saved.entries))data=saved}catch{}
    return core.daily(data.entries,input.value.trim(),today(new Date()));
  }
  function render(){
    const now=new Date(),on=valid(active)?active:null;
    const text=on?label[on.status]:'Not started';
    get('quickCurrent').textContent=text;
    get('quickCurrent').dataset.status=on?.status||'none';
    get('quickSince').textContent=on?'Started '+new Date(on.since).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'}):'Press a status button to begin recording.';
    get('quickElapsed').parentNode.querySelector('small').textContent=on?.status==='off'?'Not counted':'Current period';
    get('quickElapsed').textContent=on?.status==='off'?'—':on?duration(now.getTime()-Date.parse(on.since)):'0h 00m';
    for(const button of buttons)button.setAttribute('aria-pressed',String(!!on&&button.dataset.quickStatus===on.status));
    input.readOnly=!!on;input.title=on?'This name is fixed while the duty timer is running.':'';
    const totals=recordedToday(),midnight=new Date(now.getFullYear(),now.getMonth(),now.getDate());
    const live=on&&core.sameEmployee(on.employee,input.value)&&Date.parse(on.since)<=now.getTime()
      ? Math.max(0,Math.floor((now.getTime()-Math.max(Date.parse(on.since),midnight.getTime()))/60000)):0;
    const drive=totals.driving+(on?.status==='driving'?live:0);
    const work=totals.on+(on?.status==='on'?live:0);
    get('quickDriving').textContent=core.hours(drive);
    get('quickOn').textContent=core.hours(work);
    get('quickWorked').textContent=core.hours(drive+work);
  }
  active=load();
  input.value=active?.employee||employee.value||'';
  if(active&&!core.sameEmployee(employee.value,active.employee)){
    employee.value=active.employee;
    employee.dispatchEvent(new Event('input',{bubbles:true}));
  }
  input.addEventListener('input',()=>{
    if(active){input.value=active.employee;return}
    employee.value=input.value;
    employee.dispatchEvent(new Event('input',{bubbles:true}));
    render();
  });
  employee.addEventListener('input',()=>{
    if(!active)input.value=employee.value;
    render();
  });
  function switchTo(status){
    const person=input.value.trim();
    if(!core.STATUSES.includes(status))return;
    if(!person){
      message('Enter your employee name once before starting the duty timer.',true);
      input.focus();return;
    }
    if(active&&!core.sameEmployee(person,active.employee)){
      message('This timer belongs to '+active.employee+'. Keep the same employee name until the current period is finished.',true);return;
    }
    if(active?.status===status){
      message(label[status]+' is already running. No change was made.');return;
    }
    const now=new Date(),when=now.toISOString();
    if(active&&now.getTime()<Date.parse(active.since)){
      message('Device clock is earlier than the last status change. Check your phone clock before switching.',true);return;
    }
    let periods=[];
    try{
      if(active)periods=core.quickSegments(active.employee,active.status,active.since,when,'tap-'+now.getTime()+'-'+Math.random().toString(36).slice(2));
    }catch(err){message(err.message||'Could not close the previous duty period.',true);return}
    const next={employee:person,status,since:when};
    // Confirm that the next status can be remembered before closing the previous one.
    try{localStorage.setItem(KEY,JSON.stringify(next))}
    catch{message('Phone storage is unavailable. No status change was made.',true);return}
    const result=log.appendQuickPeriods(periods);
    if(!result.ok){
      try{if(active)localStorage.setItem(KEY,JSON.stringify(active));else localStorage.removeItem(KEY)}catch{}
      message(result.error||'Could not save the previous period.',true);return;
    }
    active=next;message('Switched to '+label[status]+' at '+clock(now)+'. Previous period saved.');
    render();
  }
  buttons.forEach(b=>b.addEventListener('click',()=>switchTo(b.dataset.quickStatus)));
  window.addEventListener('storage',e=>{
    if(e.key===KEY){active=load();if(active)input.value=active.employee;render()}
    else if(e.key===DUTY_KEY)render();
  });
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)render()});
  render();setInterval(()=>{if(!document.hidden)render()},1000);
})();
