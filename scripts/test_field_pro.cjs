const {webkit,chromium,firefox,devices}=require('playwright');
const engine=process.env.QA_ENGINE||'chromium';
const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve('web/field-pro');
const server=http.createServer((req,res)=>{
 let p=path.join(root,new URL(req.url,'http://localhost').pathname);
 if(fs.existsSync(p)&&fs.statSync(p).isDirectory())p=path.join(p,'index.html');
 if(!p.startsWith(root+'/')||!fs.existsSync(p)){res.writeHead(404);return res.end()}
 res.setHeader('Content-Type',({'.js':'application/javascript','.svg':'image/svg+xml','.png':'image/png','.webmanifest':'application/manifest+json'})[path.extname(p)]||'text/html');
 res.end(fs.readFileSync(p));
});
const uid='11111111-1111-4111-8111-111111111111',name='Virtual Test Employee';
const local={id:'test-local-a',number:'09001',employeeName:name,date:'2026-12-13',customer:'QA Customer',location:'QA Site',business:{name:'Independent QA Company',tax:'123456789RT0001',address:'100 Example Street, Calgary',email:'qa@example.com',phone:'',logo:'',gstRate:5,terms:'',fuelRate:15,hotelRate:150,subRate:50},address:'',contact:'',po:'',soldBy:name,terms:'',fob:'',via:'',notes:'',gst:5,pst:0,rows:[{qty:'2',description:'Test field work',price:'100',unit:'hr'},{qty:'1',description:'Fuel surcharge @ 15%',price:'30',unit:'',formula:'fuelPct',fuelPercent:15}],autoSaveOwnerId:uid,manualTicketNumber:true,cloudSyncPending:true};
async function run(browser,profile){
 const {device,standalone=false,viewport,desktop=false,admin=false,landscape=false,legacy=false}=profile;
 const config=devices[device]||(device.startsWith('iPhone')?devices['iPhone 13']:!desktop?devices['Pixel 7']:devices['Desktop Chrome'])||{};
 const touch=!desktop&&engine!=='firefox';
 const key=engine+'-'+device.replace(/[^a-z0-9]/gi,'-')+(standalone?'-installed':'')+(landscape?'-landscape':'')+(admin?'-admin':'');
 const opts={...config,viewport:viewport||config.viewport||{width:1280,height:800},hasTouch:touch,isMobile:touch,acceptDownloads:true,serviceWorkers:'block'};delete opts.defaultBrowserType;if(engine==='firefox')delete opts.isMobile;
 const context=await browser.newContext(opts);
 const press=locator=>touch?locator.tap():locator.click();
 let rows=[],writes=0,online=true,numberCounter=9001;
 const errs=[];let p;
 try{
  await context.addInitScript(({standalone,uid,local,legacy})=>{
    Object.defineProperty(navigator,'standalone',{configurable:true,value:standalone});
    if(legacy){Object.defineProperty(window,'structuredClone',{configurable:true,value:undefined});Object.defineProperty(HTMLDialogElement.prototype,'showModal',{configurable:true,value:undefined});}
    Object.defineProperty(navigator,'canShare',{configurable:true,value:()=>{if(legacy)throw Error('Share capability unavailable');return true}});
    Object.defineProperty(navigator,'share',{configurable:true,value:async ({files})=>{window.__qaShare={name:files[0].name,type:files[0].type,size:files[0].size}}});
    if(!localStorage.getItem('qa-initialized')){
      localStorage.setItem('qa-initialized','1');
      localStorage.setItem('field-invoice-pro-connection-v1',JSON.stringify({url:'https://virtual-qa.supabase.co',publishableKey:'sb_publishable_mock_test_only'}));
      localStorage.setItem('fip-v1:virtual-qa:workspace:'+uid,JSON.stringify({business:local.business,invoices:[local],draft:null,employeeName:local.employeeName}));
      localStorage.setItem('field-invoice-v1',JSON.stringify({invoices:[{id:'PRODUCTION_SENTINEL'}]}));
    }
  },{standalone,uid,local,legacy});

  await context.route('https://**/*',async route=>{
   const req=route.request(),url=new URL(req.url()),method=req.method();
   if(url.hostname!=='virtual-qa.supabase.co')return route.abort();
   if(!online)return route.abort('internetdisconnected');
   const headers={'access-control-allow-origin':'*','access-control-allow-headers':'authorization,apikey,content-type,prefer','access-control-allow-methods':'GET,POST,PATCH,DELETE,OPTIONS'};
   if(method==='OPTIONS')return route.fulfill({status:204,headers});
   let response,status=200;
   if(url.pathname==='/rest/v1/rpc/fip_installation_identity')response={product:'field-invoice-pro',schema_version:2};
   else if(url.pathname==='/rest/v1/rpc/fip_deletion_requests')response=[];
   else if(url.pathname==='/rest/v1/rpc/fip_request_account_deletion')response=null;
   else if(url.pathname==='/auth/v1/token')response={access_token:'qa-access',refresh_token:'qa-refresh',expires_in:3600,user:{id:uid}};
   else if(url.pathname==='/rest/v1/fip_profiles')response=[{user_id:uid,auth_user_id:uid,display_name:name,role:admin?'employer':'employee',is_owner:admin,active:true,ticket_start:9001,next_ticket_number:numberCounter}];
   else if(url.pathname==='/rest/v1/fip_company')response=[{business:local.business}];
   else if(url.pathname==='/rest/v1/rpc/fip_members')response=[{display_name:name,email:'owner@example.com',role:'employer',active:true,is_owner:true,claimed:true,ticket_start:9001}];
   else if(url.pathname==='/rest/v1/rpc/fip_invite_employee'){assert.equal(req.postDataJSON().p_email,'employee@example.com');response=null;}
   else if(url.pathname==='/rest/v1/steel_rock_employee_directory')response=[{auth_user_id:uid,display_name:name}];
   else if(url.pathname==='/rest/v1/fip_invoices'){
     if(method==='GET'){const id=url.searchParams.get('id')?.slice(3);response=id?rows.filter(r=>r.id===id):rows}
     else if(method==='POST'){const data=req.postDataJSON().data;const number=data.manualTicketNumber?data.number:String(numberCounter).padStart(5,'0');numberCounter=Math.max(numberCounter,Number(number)+1);delete data.manualTicketNumber;const row={id:crypto.randomUUID(),created_by:uid,employee_name:name,invoice_number:number,version:1,data:{...data,employeeName:name,number},created_at:new Date().toISOString(),updated_at:new Date().toISOString()};rows.push(row);writes++;response=[row]}
     else if(method==='PATCH'){const id=url.searchParams.get('id')?.slice(3);const row=rows.find(r=>r.id===id);if(!row||row.version!==Number(url.searchParams.get('version')?.slice(3)))response=[];else{row.data=req.postDataJSON().data;row.invoice_number=row.data.number;row.version++;writes++;response=[row]}}
     else if(method==='DELETE'){const id=url.searchParams.get('id')?.slice(3);const version=Number(url.searchParams.get('version')?.slice(3));const row=rows.find(r=>r.id===id&&r.created_by===uid&&r.version===version);response=row?[row]:[];if(row)rows=rows.filter(r=>r.id!==id)}
     else {status=405;response={message:'Mock write refused'}}
   }else{status=404;response={message:'Unexpected QA endpoint'}}
   return route.fulfill({status,headers,contentType:'application/json',body:JSON.stringify(response)});
  });
  p=await context.newPage();p.setDefaultTimeout(18000);p.on('pageerror',e=>errs.push(e.message));
  p.on('dialog',d=>{errs.push('Unexpected native dialog: '+d.type()+' '+d.message());return d.dismiss()});
  const base='http://127.0.0.1:'+server.address().port;
  await p.goto(base+'/');await p.locator('#teamLogin').waitFor({state:'visible'});
  await p.locator('#teamEmployeeId').fill('owner@example.com');await p.locator('#teamAccessCode').fill('mock-test-password');await press(p.locator('#teamLogin button[type=submit]'));
  await p.locator('#welcomeTitle').waitFor({state:'visible'});
  await p.waitForFunction(()=>JSON.parse(localStorage.getItem('fip-v1:virtual-qa:workspace:11111111-1111-4111-8111-111111111111')).invoices.some(i=>i.id==='test-local-a'&&i.cloudId&&!i.cloudSyncPending),null,{timeout:25000});
  assert.equal(rows.filter(r=>r.data.id==='test-local-a').length,1,'Local upload once');
  await p.reload();await p.locator('#welcomeTitle').waitFor({state:'visible'});assert.equal(await p.locator('#loginScreen').isVisible(),false);
  const geometry=await p.locator('#menuToggle').evaluate(el=>{const r=el.getBoundingClientRect();return {top:r.top,width:r.width,height:r.height,right:r.right,viewport:innerWidth,hit:el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}});
  assert.ok(geometry.top>=(standalone&&!landscape?44:0),JSON.stringify(geometry));assert.ok(geometry.height>=44);assert.ok(geometry.hit);assert.ok(geometry.right<=geometry.viewport);
  await press(p.locator('#menuToggle'));await p.waitForFunction(()=>document.body.classList.contains('menu-open'));
  await p.screenshot({path:'export-test/'+key+'-menu.png'});
  await press(p.locator('#menuClose'));await p.waitForFunction(()=>!document.body.classList.contains('menu-open'));
  await press(p.locator('#homeNew'));await p.locator('.paper').waitFor({state:'visible'});
  await p.waitForFunction(()=>document.querySelector('[data-f=customer]')?.value==='QA Customer');
  assert.match(await p.locator('#total').textContent(),/241\.50/);assert.equal(await p.locator('[data-b=name]').inputValue(),'Independent QA Company');assert.equal(await p.locator('[data-b=tax]').inputValue(),'123456789RT0001');assert.equal(await p.locator('[data-b=name]').getAttribute('readonly'),'');assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('field-invoice-v1')).invoices[0].id),'PRODUCTION_SENTINEL');
  await press(p.locator('#menuToggle'));await p.waitForFunction(()=>document.body.classList.contains('menu-open'));await press(p.locator('#menuClose'));
  await press(p.locator('#dockPreview'));await p.locator('#invoicePreview img').first().waitFor({state:'visible',timeout:30000});await press(p.locator('#invoicePreview .preview-close'));
  await press(p.locator('#dockEditorMenu'));await p.locator('#printMenu').waitFor({state:'visible'});assert.equal(await p.locator('#printSavePDF').isVisible(),true);await press(p.locator('#closePrintMenu'));
  const pngPromise=p.waitForEvent('download',{timeout:30000});await press(p.locator('#dockShareImage'));await p.locator('#steelRockImageSave').waitFor({state:'visible',timeout:30000});const png=await pngPromise;assert.match(png.suggestedFilename(),/\.png$/);assert.equal(fs.readFileSync(await png.path()).subarray(0,8).toString('hex'),'89504e470d0a1a0a');await png.saveAs('export-test/'+key+'-invoice.png');
  if(legacy){assert.equal(await p.locator('#steelRockImageSave .save-photo').isVisible(),false);await press(p.locator('#steelRockImageSave .close-photo'))}else{await press(p.locator('#steelRockImageSave .save-photo'));await p.waitForFunction(()=>window.__qaShare?.type==='image/png');assert.ok((await p.evaluate(()=>window.__qaShare.size))>1000)}
  await p.screenshot({path:'export-test/'+key+'-editor.png'});
  // Validate actual PDF bytes from the visible print menu.
  await press(p.locator('#dockEditorMenu'));const downloadPromise=p.waitForEvent('download',{timeout:30000});await press(p.locator('#printSavePDF'));const download=await downloadPromise;assert.match(download.suggestedFilename(),/\.pdf$/);const file=await download.path();assert.equal(fs.readFileSync(file).subarray(0,5).toString(),'%PDF-');await download.saveAs('export-test/'+key+'-invoice.pdf');
  // New in-app line confirmation must work without native popups. Cancel preserves the row.
  await press(p.locator('[data-remove="0"]'));await p.locator('#steelRockQuestion').waitFor({state:'visible'});await press(p.locator('#steelRockQuestion button').filter({hasText:'Cancel'}));assert.equal(await p.locator('[data-i="0"][data-r=description]').inputValue(),'Test field work');
  // Next ticket works even while the network is unavailable.
  online=false;await p.evaluate(()=>{Object.defineProperty(navigator,'onLine',{configurable:true,value:false})});
  await press(p.locator('#floatingNextInvoice'));await p.waitForFunction(()=>document.querySelector('[data-f=number]')?.value==='09002');
  assert.equal(await p.locator('[data-f=customer]').inputValue(),'QA Customer');assert.equal(await p.locator('[data-i="0"][data-r=qty]').inputValue(),'');assert.equal(await p.locator('[data-i="0"][data-r=price]').inputValue(),'100');
  await p.locator('[data-i="0"][data-r=qty]').fill('3');
  online=true;await p.evaluate(()=>{Object.defineProperty(navigator,'onLine',{configurable:true,value:true});window.dispatchEvent(new Event('online'))});
  await p.waitForFunction(()=>JSON.parse(localStorage.getItem('fip-v1:virtual-qa:workspace:11111111-1111-4111-8111-111111111111')).invoices.some(i=>i.number==='09002'&&i.cloudId&&!i.cloudSyncPending),null,{timeout:25000});
  assert.equal(rows.filter(r=>r.invoice_number==='09002').length,1);
  // Admin sees other employees' uploaded money; employees cannot see company totals.
  if(admin){const row={...rows[0],id:crypto.randomUUID(),created_by:'22222222-2222-4222-8222-222222222222',employee_name:'Other QA Employee',invoice_number:'20000',data:{...rows[0].data,id:'other-qa',number:'20000',rows:[{qty:'1',price:'500',description:'Other employee work',unit:'hr'}]}};rows.push(row);await press(p.locator('#menuToggle'));await press(p.locator('#menuHome'));await p.locator('#refreshCompanyTotals').waitFor({state:'visible'});await p.waitForFunction(()=>document.querySelector('#myInvoicedTotal')?.textContent.includes('1,075.00'),null,{timeout:25000});}else assert.equal(await p.locator('.dashboard-revenue').isVisible(),false);
  // Multi-select, cancel, and delete the two mock tickets only.
  if(!admin){await press(p.locator('#menuToggle'));await press(p.locator('#menuHome'))}
  await press(p.locator('#homeMine'));await p.locator('#teamList button').first().waitFor({state:'visible'});await press(p.locator('#teamSelectInvoice'));await press(p.locator('#teamSelectAllDelete'));await p.waitForFunction(()=>document.querySelector('#teamDeleteSelected')?.textContent.includes('(2)'));
  await press(p.locator('#teamDeleteSelected'));await p.locator('#deleteInvoiceDialog').waitFor({state:'visible'});await press(p.locator('#cancelDeleteInvoices'));assert.equal(rows.filter(r=>r.created_by===uid).length,2);
  await press(p.locator('#teamDeleteSelected'));await press(p.locator('#confirmDeleteInvoices'));await p.waitForFunction(()=>document.querySelector('#deleteResult')?.textContent.includes('2 of 2'),null,{timeout:25000});assert.equal(rows.filter(r=>r.created_by===uid).length,0);if(admin)assert.equal(rows.length,1);
  await p.screenshot({path:'export-test/'+key+'-delete.png'});
  await press(p.locator('#menuClose'));await press(p.locator('#homeBlank'));await p.locator('.paper').waitFor({state:'visible'});assert.equal(await p.locator('[data-f=customer]').inputValue(),'');assert.equal(rows.filter(r=>r.created_by===uid).length,0);
  if(admin){await p.goto(base+'/admin/');await p.locator('#adminArea').waitFor({state:'visible'});await p.locator('#inviteForm [name=name]').fill('QA Employee');await p.locator('#inviteForm [name=email]').fill('employee@example.com');await press(p.locator('#inviteForm button'));await p.locator('#inviteText').waitFor({state:'visible'});assert.match(await p.locator('#inviteText').inputValue(),/employee@example.com/);}
  assert.equal(errs.length,0,errs.join('\n'));
  console.log('PASS '+key+': menu hit '+JSON.stringify(geometry)+'; login restoration; local upload; total; preview; PDF and PNG bytes; share or fallback; in-app confirmations; blank invoice; offline next ticket; employee permissions; multi-delete and cancel; '+writes+' mock writes');
 }catch(error){if(p)await p.screenshot({path:'export-test/'+key+'-failure.png'}).catch(()=>{});throw error}finally{await context.close()}
}
const matrix={
 chromium:[{device:'Galaxy S9+'},{device:'Desktop Chrome',desktop:true,admin:true}],
 webkit:[{device:'iPhone 13',standalone:true}],
 firefox:[{device:'Desktop Firefox',desktop:true,admin:true}]
};
async function wrongProject(browser){
 const context=await browser.newContext({serviceWorkers:'block'});
 let authCalls=0;
 try{
  await context.addInitScript(()=>localStorage.setItem('field-invoice-pro-connection-v1',JSON.stringify({url:'https://unrelated-qa.supabase.co',publishableKey:'sb_publishable_mock_test_only'})));
  await context.route('https://**/*',route=>{if(route.request().url().includes('/auth/'))authCalls++;return route.fulfill({status:404,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'authorization,apikey,content-type'},contentType:'application/json',body:'{"message":"Not a Field Invoice Pro installation"}'})});
  const p=await context.newPage();await p.goto('http://127.0.0.1:'+server.address().port+'/');await p.locator('#teamEmployeeId').fill('owner@example.com');await p.locator('#teamAccessCode').fill('mock-test-password');await p.locator('#teamLogin button[type=submit]').click();await p.waitForFunction(()=>document.querySelector('#loginStatus')?.textContent.includes('verification failed'));assert.equal(authCalls,0);console.log('PASS wrong project rejected before credentials transmitted');
 }finally{await context.close()}
}
async function setupWizard(browser){
 const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
 const p=await context.newPage();const errors=[];p.on('pageerror',e=>errors.push(e.message));
 try{
  await p.goto('http://127.0.0.1:'+server.address().port+'/');await p.waitForURL('**/setup.html');
  await p.locator('#projectUrl').fill('https://virtual-qa.supabase.co');await p.locator('#publicKey').fill('sb_secret_mock_secret');await p.locator('#existing').click();assert.match(await p.locator('#status').innerText(),/public key/);
  await p.locator('#publicKey').fill('sb_publishable_mock_test_only');await p.locator('[name=name]').fill("O'Brien Field Services");await p.locator('[name=address]').fill('100 QA Street, Alberta');await p.locator('[name=tax]').fill('123456789RT0001');await p.locator('[name=ownerName]').fill("O'Brien Owner");await p.locator('[name=ownerEmail]').fill('owner@example.com');await p.locator('[name=start]').fill('500');await p.locator('[name=gstRate]').fill('13');await p.locator('#setupForm button[type=submit]').click();await p.locator('#installation').waitFor({state:'visible'});
  const sql=await p.locator('#sqlText').inputValue();assert.ok(sql.includes("O''Brien Field Services"));assert.ok(sql.includes("O''Brien Owner"));assert.ok(sql.includes("'owner@example.com'"));assert.ok(sql.includes('"gstRate":13'));assert.ok(sql.includes("true,'employer',500"));assert.ok(!sql.includes('sb_publishable_mock_test_only'));
  await p.screenshot({path:'export-test/'+engine+'-setup.png',fullPage:true});assert.equal(errors.length,0,errors.join(';'));console.log('PASS '+engine+' company setup wizard; rejects secret keys; generates owner-scoped installer; escapes SQL literals');
 }finally{await context.close()}
}
(async()=>{fs.mkdirSync('export-test',{recursive:true});await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;let failed=0;try{browser=await ({chromium,webkit,firefox})[engine].launch();try{await setupWizard(browser);await wrongProject(browser)}catch(e){failed++;console.error('FAIL setup: '+e.stack)}for(const profile of matrix[engine]){try{await run(browser,profile)}catch(e){failed++;console.error('FAIL '+profile.device+': '+e.stack)}}}finally{await browser?.close();server.close()}if(failed)process.exitCode=1})().catch(e=>{console.error(e);process.exitCode=1});
