'use strict';
const assert=require('node:assert/strict');
process.env.TZ='UTC';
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
// Quick status transitions create valid log periods across midnight.
const parts=core.quickSegments(employee,'driving','2026-12-06T23:58:00.000Z','2026-12-07T00:02:00.000Z','case');
assert.deepEqual(parts.map(r=>[r.date,r.start,r.end,r.status]),[
  ['2026-12-06','23:58','24:00','driving'],
  ['2026-12-07','00:00','00:02','driving']
]);
assert.equal(core.quickSegments(employee,'off','2026-12-06T12:00:00.000Z','2026-12-06T12:00:50.000Z').length,0,
  'Subminute periods are not falsely rounded into paid time');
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
    async function checkLayout(){
      assert.equal(await page.locator('#quickPanel, #dutyPanel').count(),0);
      for(const id of ['editor','entries','employee','week','preview','pdf','png','backup'])
        assert.equal(await page.locator('#'+id).isVisible(),true,id+' remains visible');
      assert.equal(await page.getByRole('heading',{name:'Biweekly timesheet'}).isVisible(),true);
    }
    await checkLayout();
    await page.locator('#employee').fill(employee);
    await page.locator('#date').fill(date);
    await page.locator('#start').fill('08:00');
    await page.locator('#end').fill('16:00');
    await page.locator('#notes').fill('Test work');
    await page.locator('#saveEntry').click();
    assert.equal(await page.locator('#grandTotal').textContent(),'8.00');
    await page.reload();
    await checkLayout();
    assert.equal(await page.locator('#grandTotal').textContent(),'8.00');
    await page.locator('#entries').getByRole('button',{name:'Edit'}).click();
    await page.locator('#end').fill('17:00');
    await page.locator('#saveEntry').click();
    assert.equal(await page.locator('#grandTotal').textContent(),'9.00');
    assert.equal(await page.locator('#entries .entry').count(),1);
    assert.equal(errors.length,0,errors.join('\n'));
    console.log('Simplified layout, daily edits, totals and reload persistence passed');
  }finally{if(browser)await browser.close();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
