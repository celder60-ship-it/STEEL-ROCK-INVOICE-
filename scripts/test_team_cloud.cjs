const {chromium}=require('playwright');
const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path');
(async()=>{
 const root=path.resolve('web');
 const server=http.createServer((req,res)=>{
  let p=path.join(root,new URL(req.url,'http://localhost').pathname);
  if(fs.existsSync(p)&&fs.statSync(p).isDirectory())p=path.join(p,'index.html');
  if(!p.startsWith(root+'/')||!fs.existsSync(p)){res.writeHead(404);res.end();return}
  res.setHeader('Content-Type',p.endsWith('.js')?'application/javascript':'text/html');
  res.end(fs.readFileSync(p));
 });
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 const rootUrl='http://127.0.0.1:'+server.address().port;
 const uid='11111111-1111-4111-8111-111111111111';
 const another='22222222-2222-4222-8222-222222222222';
 let version=1, next=3959, otpRequests=0;
 const invoice=(owner,employee,number,customer,id)=>({
  id,created_by:owner,employee_name:employee,invoice_number:number,created_at:'2026-12-06T20:00:00Z',
  updated_at:'2026-12-06T20:00:00Z',version:1,
  data:{id,employeeName:employee,number,date:'2026-12-06',customer,
    business:{name:'STEEL ROCK ENERGY SERVICES LTD.',tax:'',address:'',email:'',phone:''},
    gst:5,pst:0,address:'',contact:'',location:'',po:'',soldBy:'',terms:'',fob:'',via:'',notes:'',
    rows:[{qty:'1',description:'Field service',price:'100',unit:'hr'}]}
 });
 const items=[
  invoice(uid,'Employee Alpha','03959','Alpha Customer','33333333-3333-4333-8333-333333333333'),
  invoice(another,'Employee Beta','03960','Beta Customer','44444444-4444-4444-8444-444444444444')
 ];
 let browser;
 try{
  browser=await chromium.launch({headless:true});
  const context=await browser.newContext({viewport:{width:390,height:844}});
  await context.route('**/cloud-config.js*',r=>r.fulfill({status:200,contentType:'application/javascript',
    body:"window.STEEL_ROCK_CLOUD={url:'https://demo-team.supabase.co',publishableKey:'sb_publishable_test_mock_for_team_e2e'};"}));
  await context.route('https://demo-team.supabase.co/**',route=>{
   const req=route.request(),url=new URL(req.url());
   const cors={'access-control-allow-origin':'*','access-control-allow-headers':'authorization,apikey,content-type,prefer',
     'access-control-allow-methods':'GET,POST,PATCH,DELETE,OPTIONS'};
   if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
   let response=null,status=200;
   if(url.pathname==='/auth/v1/otp'){
    const body=req.postDataJSON();assert.equal(body.phone,'+14035550101');
    otpRequests++;response={};
   }else if(url.pathname==='/auth/v1/verify'){
    const body=req.postDataJSON();
    assert.deepEqual(body,{phone:'+14035550101',token:'123456',type:'sms'});
    response={access_token:'mock-token',refresh_token:'mock-refresh',expires_in:3600,user:{id:uid,phone:'+14035550101'}};
   }else if(url.pathname==='/auth/v1/token')response={access_token:'mock-token',refresh_token:'mock-refresh',expires_in:3600,user:{id:uid,phone:'+14035550101'}};
   else if(url.pathname==='/rest/v1/invoice_profiles')response=[{user_id:uid,display_name:'Employee Alpha',active:true,role:'employee'}];
   else if(url.pathname==='/rest/v1/steel_rock_invoices'){
    if(req.method()==='GET')response=items;
    if(req.method()==='POST'){
     const data=req.postDataJSON().data;
     const inv=invoice(uid,'Employee Alpha',String(++next).padStart(5,'0'),data.customer,
       '55555555-5555-4555-8555-555555555555');
     inv.data={...data,number:inv.invoice_number,employeeName:'Employee Alpha'};
     items.unshift(inv);response=[inv];
    }
    if(req.method()==='PATCH'){
     const key=url.searchParams.get('id')?.slice(3);
     const inv=items.find(x=>x.id===key);
     assert.equal(inv.created_by,uid,'Only creator invoices can be edited');
     inv.data={...req.postDataJSON().data,number:inv.invoice_number,employeeName:inv.employee_name};
     inv.version++;response=[inv];
    }
   }else if(url.pathname==='/auth/v1/logout')response={};
   else {response={message:'Unhandled mock endpoint'};status=404}
   return route.fulfill({status,headers:cors,contentType:'application/json',body:JSON.stringify(response)});
  });
  const page=await context.newPage();
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  page.on('dialog',async d=>{await d.accept()});
  await page.goto(rootUrl+'/');
  assert.equal(await page.locator('#teamLogin').isVisible(),true);
  assert.equal(await page.locator('#cloudPanel,#employerLink').count(),0);
  assert.equal(await page.locator('#teamEmail,#teamPassword,#teamInviteSetup').count(),0);
  await page.locator('#teamPhone').fill('(403) 555-0101');
  await page.locator('#teamLogin button').click();
  await page.locator('#teamVerify').waitFor({state:'visible',timeout:12000});
  assert.equal(otpRequests,1);
  await page.locator('#teamCode').fill('123456');
  await page.locator('#teamVerify button[type=submit]').click();
  await page.locator('#teamList button').first().waitFor({state:'visible',timeout:12000});
  assert.equal(await page.locator('#teamList button').count(),2);
  assert.match(await page.locator('#teamList').innerText(),/Employee Alpha/);
  assert.match(await page.locator('#teamList').innerText(),/Employee Beta/);
  await page.locator('#teamSearch').fill('Beta');
  assert.equal(await page.locator('#teamList button').count(),1);
  await page.locator('#teamList button').first().click();
  await page.waitForFunction(()=>document.querySelector('[data-f=customer]')?.value==='Beta Customer');
  assert.equal(await page.locator('#save').isDisabled(),true);
  assert.equal(await page.locator('#delete').isDisabled(),true);
  assert.equal(await page.locator('[data-f=customer]').isDisabled(),true);
  assert.equal(await page.locator('#save-pdf').isEnabled(),true);
  // Start a new invoice as Alpha; it should upload, not only save locally.
  await page.locator('#new').click();
  await page.locator('[data-f=customer]').fill('New Customer');
  await page.locator('[data-i="0"][data-r=qty]').fill('2');
  await page.locator('[data-i="0"][data-r=price]').fill('50');
  await page.locator('#save').click();
  await page.waitForFunction(()=>document.querySelector('#teamStatus')?.textContent.includes('Saved to team library'));
  assert.equal(items.length,3);
  assert.equal(items[0].employee_name,'Employee Alpha');
  assert.equal(items[0].data.customer,'New Customer');
  assert.match(await page.locator('#saved').innerText(),/Employee: Employee Alpha/);
  assert.equal(await page.locator('#save').isEnabled(),true);
  await page.locator('#teamSearch').fill('');
  assert.equal(await page.locator('#teamList button').count(),3);
  await page.locator('#teamSignOut').click();
  await page.locator('#teamLogin').waitFor({state:'visible',timeout:12000});
  assert.equal(await page.locator('#teamLogin').isVisible(),true);
  assert.equal(await page.locator('#teamList button').count(),0);
  assert.equal(errors.length,0,errors.join('\n'));
  console.log('SMS login, six-digit code, shared team list, creator-only edits and logout passed.');
  await context.close();
 }finally{if(browser)await browser.close();server.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
