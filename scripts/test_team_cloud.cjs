const {chromium}=require('playwright');
const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path');
(async()=>{
 const root=path.resolve('web');
 const server=http.createServer((req,res)=>{
  let p=path.join(root,new URL(req.url,'http://localhost').pathname);
  if(fs.existsSync(p)&&fs.statSync(p).isDirectory())p=path.join(p,'index.html');
  if(!p.startsWith(root+'/')||!fs.existsSync(p)){res.writeHead(404);res.end();return}
  res.setHeader('Content-Type',p.endsWith('.js')?'application/javascript':p.endsWith('.svg')?'image/svg+xml':p.endsWith('.webmanifest')?'application/manifest+json':'text/html');
  res.end(fs.readFileSync(p));
 });
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 const rootUrl='http://127.0.0.1:'+server.address().port;
 const uid='11111111-1111-4111-8111-111111111111';
 const another='22222222-2222-4222-8222-222222222222';
 const emptyStaff='66666666-6666-4666-8666-666666666666';
 let version=1, next=3959;
 const invoice=(owner,employee,number,customer,id)=>({
  id,created_by:owner,employee_name:employee,invoice_number:number,created_at:'2026-12-06T20:00:00Z',
  updated_at:'2026-12-06T20:00:00Z',version:1,
  data:{id,employeeName:employee,number,date:'2026-12-06',customer,
    business:{name:'STEEL ROCK ENERGY SERVICES LTD.',tax:'',address:'',email:'',phone:''},
    gst:5,pst:0,address:'',contact:'',location:'',po:'',soldBy:'',terms:'',fob:'',via:'',notes:'',
    rows:[{qty:'1',description:'Field service',price:'100',unit:'hr'}]}
 });
 const items=[
  // Deliberately supplied in reverse work-date order, matching the old bug.
  invoice(another,'Employee Beta','03972','Beta Customer','44444444-4444-4444-8444-444444444444'),
  invoice(uid,'Employee Alpha','03959','Alpha Customer','33333333-3333-4333-8333-333333333333')
 ];
 items[0].data.date='2026-12-05';
 items[1].data.date='2026-11-16';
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
   if(url.pathname==='/auth/v1/token'){
     assert.equal(req.method(),'POST');
     const body=req.postDataJSON();
     assert.deepEqual(body,{email:'srabcdefg2@accounts.steelrock.example',password:'ABCD-EFGH-JKLM-NPQR-STUV'});
     response={access_token:'mock-token',refresh_token:'mock-refresh',expires_in:3600,
       user:{id:uid,email:body.email}};
   }
   else if(url.pathname==='/rest/v1/invoice_profiles')response=[{user_id:uid,display_name:'Employee Alpha',active:true,role:'employee'}];
   else if(url.pathname==='/rest/v1/steel_rock_employee_directory'){
     assert.equal(url.searchParams.get('select'),'auth_user_id,display_name');
     response=[
       {auth_user_id:uid,display_name:'Employee Alpha'},
       {auth_user_id:another,display_name:'Employee Beta'},
       {auth_user_id:emptyStaff,display_name:'Employee Gamma'}
     ];
   }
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
  page.on('dialog',async d=>{await d.accept(d.type()==='prompt'?'Boiler service':undefined)});
  await page.goto(rootUrl+'/');
  assert.equal(await page.title(),'Steel Rock');
  assert.equal(await page.locator('meta[name="application-name"]').getAttribute('content'),'Steel Rock');
  assert.equal(await page.locator('#teamLogin').isVisible(),true);
  assert.equal(await page.locator('#cloudPanel,#employerLink').count(),0);
  assert.equal(await page.locator('#teamEmail,#teamPhone,#teamCode,#teamVerify').count(),0);
  await page.locator('#teamEmployeeId').fill('SR-ABCDEFG2');
  await page.locator('#teamAccessCode').fill('ABCD-EFGH-JKLM-NPQR-STUV');
  await page.locator('#teamLogin button').click();
  await page.locator('#welcomeTitle').waitFor({state:'visible',timeout:12000});
  assert.match(await page.locator('#welcomeTitle').innerText(),/Employee Alpha/);
  assert.equal(await page.locator('#loginScreen').isVisible(),false);
  assert.equal(await page.locator('.paper').isVisible(),false,'Invoice editor must not appear on opening dashboard');
  assert.equal(await page.locator('header .brand img').getAttribute('src'),'logo-watermark.svg');
  assert.equal(await page.locator('header .brand span').textContent(),'Steel Rock');
  await page.waitForFunction(()=>document.querySelector('header .brand img')?.naturalWidth>0,undefined,{timeout:12000});
  // A saved employee session must survive a browser reload without re-entering an ID.
  await page.reload();
  await page.locator('#welcomeTitle').waitFor({state:'visible',timeout:12000});
  assert.equal(await page.locator('#loginScreen').isVisible(),false,'Session restored without another login');
  assert.match(await page.locator('#signedInName').textContent(),/Employee Alpha/);
  // The dashboard counts only the signed-in employee's invoices and excludes GST.
  await page.waitForFunction(()=>document.querySelector('#myInvoicedTotal')?.textContent.includes('100.00'));
  assert.match(await page.locator('#myInvoiceTotal').textContent(),/^1$/);
  assert.match(await page.locator('#mySharedTotal').textContent(),/^1$/);
  assert.match(await page.locator('#myInvoicedTotal').textContent(),/\$100\.00/);

  await page.locator('#menuToggle').click();
  await page.waitForFunction(()=>document.querySelector('#menuInvoiceCount')?.textContent.includes('1 shared invoice'));
  assert.match(await page.locator('#drawerIdentity').textContent(),/Employee Alpha/);
  await page.locator('#menuSettings > summary').click();
  await page.locator('#prefFuelPercent').fill('20');
  await page.locator('#prefHotelRate').fill('225.50');
  await page.locator('#prefAppearance').selectOption('dark');
  await page.locator('#savePreferences').click();
  assert.equal(await page.locator('body').evaluate(el=>el.classList.contains('theme-dark')),true);
  await page.reload();
  await page.locator('#welcomeTitle').waitFor({state:'visible',timeout:12000});
  await page.locator('#menuToggle').click();
  await page.locator('#menuSettings > summary').click();
  assert.equal(await page.locator('#prefFuelPercent').inputValue(),'20');
  assert.equal(await page.locator('#prefHotelRate').inputValue(),'225.5');
  assert.equal(await page.locator('#prefAppearance').inputValue(),'dark');
  assert.equal(await page.locator('body').evaluate(el=>el.classList.contains('theme-dark')),true,'Dark mode must survive session restoration');
  assert.equal(await page.evaluate(()=>window.lineCents({
    rows:[{qty:'2',price:'50',description:'Work'},{qty:'1',price:'15',formula:'fuel15'}]
  },1)),1500,'Older 15% invoices must not recalculate when the user changes fuel defaults');
  await page.locator('#menuFolders > summary').click();
  await page.locator('#teamList button').first().waitFor({state:'visible',timeout:12000});
  assert.equal(await page.locator('#teamList button').count(),2);
  assert.match(await page.locator('#teamList button').first().innerText(),/03972/);
  assert.match(await page.locator('#teamList button').last().innerText(),/03959/);
  assert.match(await page.locator('#teamList button').first().innerText(),/Dec 5, 2026/);
  assert.match(await page.locator('#teamList button').last().innerText(),/Nov 16, 2026/);
  assert.match(await page.locator('#teamDateOrder').innerText(),/Newest to oldest by invoice date/);
  assert.match(await page.locator('#teamList').innerText(),/Employee Alpha/);
  assert.match(await page.locator('#teamList').innerText(),/Employee Beta/);
  const bubbles=page.locator('#teamEmployeeBubbles button');
  assert.equal(await bubbles.count(),4,'All + three linked employee bubbles');
  const gamma=bubbles.filter({hasText:'Employee Gamma'});
  await gamma.click();
  assert.equal(await gamma.getAttribute('aria-pressed'),'true');
  assert.equal(await page.locator('#teamList button').count(),0);
  assert.equal(errors.length,0,'Selecting employee should not trigger a page error: '+errors.join('; '));
  await page.waitForFunction(()=>document.querySelector('#teamList')?.textContent.includes('No shared invoices saved by this employee yet.'),undefined,{timeout:12000});
  assert.match(await page.locator('#teamList').textContent(),/No shared invoices saved by this employee yet/);
  const beta=bubbles.filter({hasText:'Employee Beta'});
  await beta.click();
  assert.equal(await beta.getAttribute('aria-pressed'),'true');
  assert.equal(await page.locator('#teamList button').count(),1,'Selecting beta filters invoices by creator');
  assert.match(await page.locator('#teamList').innerText(),/Beta Customer/);
  const all=bubbles.filter({hasText:'All employees'});
  await all.click();
  assert.equal(await page.locator('#teamList button').count(),2);
  await page.locator('#teamSearch').fill('Beta');
  assert.equal(await page.locator('#teamList button').count(),1);
  await page.locator('#teamList button').first().click();
  await page.waitForFunction(()=>document.querySelector('[data-f=customer]')?.value==='Beta Customer');
  assert.equal(await page.locator('#save').isDisabled(),true);
  assert.equal(await page.locator('#delete').isDisabled(),true);
  assert.equal(await page.locator('[data-f=customer]').isDisabled(),true);
  assert.equal(await page.locator('#save-pdf').isEnabled(),true);
  // Start a new invoice as Alpha; it should upload, not only save locally.
  await page.locator('#menuToggle').click();
  await page.locator('#new').click();
  assert.match(await page.locator('[data-i="1"][data-r=description]').inputValue(),/20%/);
  assert.equal(await page.locator('[data-i="1"][data-r=price]').inputValue(),'0.00','New fuel rate starts at zero until the first line has a price');
  await page.locator('[data-f=customer]').fill('New Customer');
  // Use the browser's current month so this is a durable month-to-date test.
  await page.locator('[data-f=date]').fill(await page.evaluate(()=>{
    const d=new Date();
    return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
  }));

  await page.locator('[data-i="0"][data-r=qty]').fill('2');
  await page.locator('[data-i="0"][data-r=price]').fill('50');
  await page.locator('#save').click();
  await page.waitForFunction(()=>document.querySelector('#teamStatus')?.textContent.includes('Saved to team library'));
  assert.equal(items.length,3);
  assert.equal(items[0].employee_name,'Employee Alpha');
  assert.equal(items[0].data.customer,'New Customer');
  assert.match(await page.locator('#myInvoiceTotal').textContent(),/^2$/);
  assert.match(await page.locator('#myInvoicedTotal').textContent(),/\$220\.00/,
    'Own 100 + new invoice 100 plus 20% fuel, excluding GST');
  assert.match(await page.locator('#myMonthInvoiced').textContent(),/\$120\.00/,
    'Monthly revenue counts current month invoice before GST');
  // The newly shared invoice is also saved locally. Never count it twice.
  assert.equal(await page.locator('#myInvoiceTotal').textContent(),'2');

  assert.match(await page.locator('#saved').textContent(),/Employee: Employee Alpha/);
  assert.equal(await page.locator('#save').isEnabled(),true);
  await page.locator('#menuToggle').click();
  await page.locator('#teamSearch').fill('');
  assert.equal(await page.locator('#teamList button').count(),3);
  const alpha=page.locator('#teamEmployeeBubbles button').filter({hasText:'Employee Alpha'});
  assert.match(await alpha.innerText(),/2 invoices/);
  assert.match(await page.locator('#menuInvoiceCount').textContent(),/2 shared invoices/);
  await alpha.click();
  assert.equal(await page.locator('#teamList button').count(),2,'Alpha bubble contains her two saved invoices');
  // Server may correct imported invoice numbering after upload. Refresh must
  // update local saved cards without duplicating or losing invoice content.
  items[0].invoice_number='03973';
  items[0].data.number='03973';
  items[0].data.date='2026-12-06';
  items[0].version=2;
  await page.locator('#teamRefresh').click();
  await page.waitForFunction(()=>document.querySelector('#saved')?.textContent.includes('03973'),undefined,{timeout:12000});
  assert.match(await page.locator('#saved').textContent(),/03973/);
  assert.equal(await page.locator('#saved button').count(),1,'Cloud refresh must not create duplicate saved invoices');
  assert.match(await page.locator('#teamList button').first().innerText(),/03973/);
  assert.match(await page.locator('#teamList button').last().innerText(),/03959/);
  assert.match(await page.locator('#teamDateOrder').innerText(),/Dec 6, 2026.*Nov 16, 2026/);
  await page.locator('#menuLocal > summary').click();
  await page.locator('#saved button').filter({hasText:'03973'}).click();
  await page.waitForFunction(()=>document.querySelector('[data-f=number]')?.value==='03973');
  assert.equal(await page.locator('[data-f=customer]').inputValue(),'New Customer');
  assert.equal(await page.locator('#menuToggle').getAttribute('aria-expanded'),'false','Opening a saved invoice closes the employee folder drawer');
  // A printed name must survive a cloud round trip without moving ticket ownership.
   await page.locator('#menuToggle').click();
   if(await page.locator('#menuFolders').getAttribute('open')===null)await page.locator('#menuFolders > summary').click();
   await page.locator('#employee-name').fill('Corrected Printed Name');
   await page.locator('#saveInvoiceName').click();
   await page.waitForFunction(()=>document.querySelector('#employeeNameStatus')?.textContent.includes('Saved online: Corrected Printed Name'));
   assert.equal(items[0].data.invoiceDisplayName,'Corrected Printed Name');
   assert.equal(items[0].data.soldBy,'Corrected Printed Name');
   assert.equal(items[0].created_by,uid);
   assert.equal(items[0].employee_name,'Employee Alpha');
   await page.locator('#teamList button').filter({hasText:'03973'}).click();
   await page.locator('#menuToggle').click();
   assert.equal(await page.locator('#employee-name').inputValue(),'Corrected Printed Name');
   await page.locator('#useMyInvoiceName').click();
   await page.locator('#saveInvoiceName').click();
   await page.waitForFunction(()=>document.querySelector('#employeeNameStatus')?.textContent.includes('Saved online: Employee Alpha'));
   assert.equal(items[0].data.soldBy,'Employee Alpha');
   await page.locator('#menuClose').click();
   // Save a repeat-job template from a real invoice, then create a fresh draft.
  await page.locator('#menuToggle').click();
  await page.locator('#menuTemplates > summary').click();
  await page.locator('#templateSave').click();
  await page.waitForFunction(()=>document.querySelector('#templateChoice')?.options.length===2);
  await page.locator('#templateApply').click();
  assert.equal(await page.locator('[data-f=customer]').inputValue(),'',
    'Customer details must never be copied into job templates');
  assert.equal(await page.locator('[data-f=number]').inputValue(),'03974',
    'A template creates a new document with the next invoice number');
  assert.equal(await page.locator('[data-i="0"][data-r=price]').inputValue(),'50',
    'Job pricing is preserved in the template');
  assert.equal(await page.locator('[data-i="0"][data-r=qty]').inputValue(),'2');
  assert.match(await page.locator('[data-i="1"][data-r=description]').inputValue(),/20%/);

  await page.locator('#menuToggle').click();
  await page.locator('#new').click();
  assert.equal(await page.locator('[data-f=number]').inputValue(),'03974',
    'New draft must follow the highest shared invoice number');
  assert.match(await page.locator('[data-i="1"][data-r=description]').inputValue(),/20%/);
  await page.locator('#add-hotel').click();
  assert.equal(await page.locator('#rows tr').last().locator('[data-r=price]').inputValue(),'225.50');
  assert.equal(await page.locator('#rows tr').last().locator('[data-r=unit]').inputValue(),'night');
  await page.locator('#menuToggle').click();
  await page.locator('#teamSignOut').click();
  await page.locator('#teamLogin').waitFor({state:'visible',timeout:12000});
  assert.equal(await page.locator('#teamLogin').isVisible(),true);
  assert.equal(await page.locator('.paper').isVisible(),false);
  assert.equal(await page.locator('#teamList button').count(),0);
  assert.equal(await page.locator('#teamEmployeeBubbles button').count(),0,'Employee bubbles clear on sign-out');
  assert.equal(errors.length,0,errors.join('\n'));
  console.log('Employee bubbles including zero-invoice staff, creator-only invoice view, counts and logout passed.');
  await context.close();
 }finally{if(browser)await browser.close();server.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
