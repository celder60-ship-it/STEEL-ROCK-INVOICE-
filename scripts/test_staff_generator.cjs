const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
(async()=>{
 const root=path.resolve('web');
 const server=http.createServer((req,res)=>{
   let p=path.join(root,new URL(req.url,'http://localhost').pathname);
   if(fs.existsSync(p)&&fs.statSync(p).isDirectory())p=path.join(p,'index.html');
   if(!p.startsWith(root+'/')||!fs.existsSync(p)){res.writeHead(404);res.end();return}
   res.setHeader('Content-Type',p.endsWith('.js')?'application/javascript':'text/html');
   res.end(fs.readFileSync(p));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser;
 const staff=[],secret='ONLY-MANAGER-KNOWS-THIS-PRIVATE-CODE';
 try{
  browser=await chromium.launch();
  const context=await browser.newContext({viewport:{width:390,height:844}});
  await context.route('https://snubtbbtvrxkpqxzydva.supabase.co/functions/v1/steel-rock-staff',route=>{
    const req=route.request(),data=req.postDataJSON();
    const headers={'access-control-allow-origin':'*','access-control-allow-headers':'apikey,content-type','access-control-allow-methods':'POST,OPTIONS'};
    if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
    if(data.adminCode!==secret)return route.fulfill({status:401,headers,contentType:'application/json',body:JSON.stringify({error:'Invalid administrator code.'})});
    let result={};
    if(data.action==='list')result={employees:staff};
    if(data.action==='summary')result={invoiceCount:2,incompleteCount:0,subtotalCents:30000,totalCents:31500};
    if(data.action==='create'){
      const employee={employee_id:'SR-ABCDEFG2',display_name:data.name,enabled:true,created_at:new Date().toISOString()};
      staff.push(employee);
      result={employeeId:employee.employee_id,displayName:employee.display_name,accessCode:'ABCD-EFGH-JKLM-NPQR-STUV'};
    }
    if(data.action==='disable'){
      const emp=staff.find(x=>x.employee_id===data.employeeId);emp.enabled=false;result={employeeId:data.employeeId,enabled:false};
    }
    if(data.action==='enable'){
      const emp=staff.find(x=>x.employee_id===data.employeeId);emp.enabled=true;result={employeeId:data.employeeId,enabled:true};
    }
    if(data.action==='reset')result={employeeId:data.employeeId,displayName:'Cody Elder',accessCode:'WXYZ-ABCD-EFGH-JKLM-NPQR'};
    return route.fulfill({status:200,headers,contentType:'application/json',body:JSON.stringify(result)});
  });
  const page=await context.newPage();
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  page.on('dialog',d=>d.accept());
  await page.goto('http://127.0.0.1:'+server.address().port+'/admin/');
  assert.equal(await page.locator('#unlockForm').isVisible(),true);
  assert.equal(await page.locator('#adminArea').isVisible(),false);
  await page.locator('#managerCode').fill('INCORRECT');
  await page.locator('#unlockForm button').click();
  await page.waitForFunction(()=>document.querySelector('#status')?.textContent.includes('Unable to unlock'));
  assert.equal(await page.locator('#adminArea').isVisible(),false);
  await page.locator('#managerCode').fill(secret);
  await page.locator('#unlockForm button').click();
  await page.locator('#adminArea').waitFor({state:'visible',timeout:12000});
  await page.waitForFunction(()=>document.querySelector('#invoiceAllBilled')?.textContent.includes('$315.00'));
  assert.equal(await page.locator('#invoiceAllCount').innerText(),'2');
  assert.match(await page.locator('#invoiceAllSubtotal').innerText(),/300\.00/);
  assert.match(await page.locator('#invoiceAllBilled').innerText(),/315\.00/);
  await page.locator('#employeeName').fill('Cody Elder');
  await page.locator('#createForm button').click();
  await page.locator('#employeeResult').waitFor({state:'visible',timeout:12000});
  assert.equal(await page.locator('#resultId').innerText(),'SR-ABCDEFG2');
  assert.equal(await page.locator('#resultCode').innerText(),'ABCD-EFGH-JKLM-NPQR-STUV');
  assert.match(await page.locator('#employeeList').innerText(),/Cody Elder/);
  assert.equal(staff.length,1);
  const appLink=await page.locator('#employeeResult a').getAttribute('href');
  assert.equal(appLink,'../');
  const message=await page.evaluate(()=>{
    const e=document.querySelector('#resultId').textContent,
      code=document.querySelector('#resultCode').textContent;
    return {employeeId:e,code};
  });
  assert.equal(message.employeeId,'SR-ABCDEFG2');
  assert.equal(message.code,'ABCD-EFGH-JKLM-NPQR-STUV');
  await page.locator('#employeeList button').last().click();
  await page.waitForFunction(()=>document.querySelector('#employeeList')?.textContent.includes('Disabled'));
  assert.equal(staff[0].enabled,false);
  await page.locator('#hideLogin').click();
  assert.equal(await page.locator('#resultCode').innerText(),'');
  assert.equal(errors.length,0,errors.join('\n'));
  console.log('Admin-code authentication, employee generator, ready-to-copy credentials, disable, hide tested.');
  await context.close();
 }finally{await browser?.close();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
