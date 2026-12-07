'use strict';
const assert=require('node:assert/strict');
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const core=require('../web/timesheet/duty-core.js');
const employee='Test Driver',date='2026-12-06';
const rows=[
{id:'off-am',employee,date,status:'off',start:'00:00',end:'08:00',note:'Rest'},
{id:'driving',employee,date,status:'driving',start:'08:00',end:'12:00',note:'Drive to site'},
{id:'on',employee,date,status:'on',start:'12:00',end:'18:00',note:'On site'},
{id:'off-pm',employee,date,status:'off',start:'18:00',end:'24:00',note:'Off duty'},
];
assert.ok(core.validBackup(rows),'Valid 24-hour timeline');
let d=core.daily(rows,employee,date);
assert.deepEqual([d.off,d.on,d.driving,d.onDuty,d.accounted,d.unlogged],
 [840,360,240,600,1440,0]);
assert.equal(d.complete,true);
assert.equal(core.clock(1440),'24:00');
assert.equal(core.hours(61),'1h 01m');
assert.equal(core.valid({...rows[0],start:'17:00',end:'13:00'}),false,'Reject rollover in one segment');
assert.equal(core.valid({...rows[0],end:'24:30'}),false);
assert.equal(core.validDate('2026-02-30'),false);
assert.equal(core.overlap(rows[0],rows[1]),false,'Touching segments are not overlaps');
assert.equal(core.overlap(rows[1],{...rows[1],id:'duplicate',start:'11:00',end:'12:30'}),true);
assert.equal(core.validBackup([...rows,{...rows[1],id:'duplicate',start:'11:00'}]),false,'Reject overlapping backups');
assert.deepEqual(core.gaps(rows.slice(0,3),employee,date),[[1080,1440]]);
const {chromium}=require('playwright');
(async()=>{
  const root=path.resolve(__dirname,'../web/timesheet');
  const server=http.createServer((req,res)=>{
    let p=path.join(root,new URL(req.url,'http://localhost').pathname);
    if(fs.existsSync(p)&&fs.statSync(p).isDirectory())p=path.join(p,'index.html');
    if(!p.startsWith(root+'/')||!fs.existsSync(p)){res.writeHead(404);res.end();return}
    res.setHeader('Content-Type',p.endsWith('.js')?'application/javascript':p.endsWith('.svg')?'image/svg+xml':p.endsWith('.webmanifest')?'application/manifest+json':'text/html');
    res.end(fs.readFileSync(p));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try{
    browser=await chromium.launch({headless:true});
    const context=await browser.newContext({viewport:{width:390,height:844},acceptDownloads:true});
    const page=await context.newPage();
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    page.on('dialog',d=>d.accept());
    await page.goto('http://127.0.0.1:'+server.address().port+'/');
    assert.equal(await page.locator('#dutyEnd').getAttribute('type'),'time','End time uses native time picker');
    assert.equal(await page.locator('#dutyEndPick').isVisible(),true,'End time has visible picker arrow');
    assert.equal(await page.locator('#dutyEndMidnight').isVisible(),true,'Midnight remains selectable');
    assert.equal(await page.locator('#dutyPanel').isVisible(),true);
    await page.locator('#employee').fill(employee);
    await page.locator('#dutyDate').fill(date);
    async function add(status,start,end,note){
      await page.locator('#dutyStatus').selectOption(status);
      await page.locator('#dutyStart').fill(start);
      if(end==='24:00'){await page.locator('#dutyEndMidnight').check();assert.equal(await page.locator('#dutyEnd').isDisabled(),true)}
      else{await page.locator('#dutyEndMidnight').uncheck();await page.locator('#dutyEnd').fill(end)}
      await page.locator('#dutyNote').fill(note);
      await page.locator('#dutySave').click();
    }
    for(const x of rows)await add(x.status,x.start,x.end,x.note);
    await page.locator('#dutyEntries .duty-entry').last().getByRole('button',{name:'Edit'}).click();
    assert.equal(await page.locator('#dutyEndMidnight').isChecked(),true,'24:00 survives editing');
    assert.equal(await page.locator('#dutyEnd').isDisabled(),true,'Midnight mode disables the time picker');
    await page.locator('#dutyCancel').click();
    assert.equal(await page.locator('#dutyEntries .duty-entry').count(),4);
    assert.equal(await page.locator('#dutyOffTotal').textContent(),'14h 00m');
    assert.equal(await page.locator('#dutyOnTotal').textContent(),'6h 00m');
    assert.equal(await page.locator('#dutyDrivingTotal').textContent(),'4h 00m');
    assert.equal(await page.locator('#dutyUnlogged').textContent(),'0h 00m');
    assert.match(await page.locator('#dutyComplete').textContent(),/All 24 hours/);
    assert.equal(await page.locator('.duty-bar').count(),4);
    await add('driving','09:00','10:00','invalid overlapping entry');
    assert.match(await page.locator('#dutyError').textContent(),/overlaps another record/);
    assert.equal(await page.locator('#dutyEntries .duty-entry').count(),4);
    const download=page.waitForEvent('download',{timeout:10000});
    await page.locator('#dutyExport').click();
    const file=await download;
    assert.equal(file.suggestedFilename(),'Steel-Rock-Duty-'+date+'.csv');
    const filePath=path.join('/tmp','steel-rock-duty-test.csv');await file.saveAs(filePath);
    assert.match(fs.readFileSync(filePath,'utf-8'),/Driving/);
    assert.match(fs.readFileSync(filePath,'utf-8'),/Off duty/);
    await page.reload();await page.locator('#employee').fill(employee);
    await page.locator('#dutyDate').fill(date);
    assert.equal(await page.locator('#dutyEntries .duty-entry').count(),4,'Saved status log restored after reload');
    assert.equal(await page.locator('#dutyComplete').textContent(),'All 24 hours accounted for');
    assert.equal(errors.length,0,errors.join('\n'));
    console.log('24-hour duty timeline, overlap protection, status totals, mobile UI and CSV export passed');
  }finally{if(browser)await browser.close();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
