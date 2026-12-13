const {webkit,devices}=require('playwright');
const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve('web');
const server=http.createServer((req,res)=>{
 let p=path.join(root,new URL(req.url,'http://localhost').pathname);
 if(fs.existsSync(p)&&fs.statSync(p).isDirectory())p=path.join(p,'index.html');
 if(!p.startsWith(root+'/')||!fs.existsSync(p)){res.writeHead(404);return res.end()}
 res.setHeader('Content-Type',({'.js':'application/javascript','.svg':'image/svg+xml','.png':'image/png','.webmanifest':'application/manifest+json'})[path.extname(p)]||'text/html');
 res.end(fs.readFileSync(p));
});
const uid='11111111-1111-4111-8111-111111111111',name='Virtual Test Employee';
const local={id:'test-local-a',number:'09001',employeeName:name,date:'2026-12-13',customer:'QA Customer',location:'QA Site',business:{name:'Steel Rock QA',tax:'',address:'',email:'',phone:''},address:'',contact:'',po:'',soldBy:name,terms:'',fob:'',via:'',notes:'',gst:5,pst:0,rows:[{qty:'2',description:'Test field work',price:'100',unit:'hr'},{qty:'1',description:'Fuel surcharge @ 15%',price:'30',unit:'',formula:'fuelPct',fuelPercent:15}],autoSaveOwnerId:uid,manualTicketNumber:true,cloudSyncPending:true};
async function run(browser,device,standalone){
 const key=device.replace(/[^a-z0-9]/gi,'-')+(standalone?'-installed':'-safari');
 const context=await browser.newContext({...devices[device],acceptDownloads:true,serviceWorkers:'block'});
 let rows=[],writes=0;
 const errs=[];
 try{
  await context.addInitScript(({standalone,uid,local})=>{
    Object.defineProperty(navigator,'standalone',{configurable:true,value:standalone});
    Object.defineProperty(navigator,'canShare',{configurable:true,value:()=>true});
    Object.defineProperty(navigator,'share',{configurable:true,value:async ({files})=>{window.__qaShare={name:files[0].name,type:files[0].type,size:files[0].size}}});
    if(!localStorage.getItem('qa-initialized')){
      localStorage.setItem('qa-initialized','1');
      localStorage.setItem('field-invoice-v1',JSON.stringify({business:local.business,invoices:[local],draft:null,employeeName:local.employeeName}));
    }
  },{standalone,uid,local});
  await context.route('**/cloud-config.js*',r=>r.fulfill({contentType:'application/javascript',body:"window.STEEL_ROCK_CLOUD={url:'https://virtual-qa.supabase.co',publishableKey:'sb_publishable_mock_test_only'};"}));
  await context.route('https://**/*',async route=>{
   const req=route.request(),url=new URL(req.url()),method=req.method();
   if(url.hostname!=='virtual-qa.supabase.co')return route.abort();
   const headers={'access-control-allow-origin':'*','access-control-allow-headers':'authorization,apikey,content-type,prefer','access-control-allow-methods':'GET,POST,PATCH,DELETE,OPTIONS'};
   if(method==='OPTIONS')return route.fulfill({status:204,headers});
   let response,status=200;
   if(url.pathname==='/auth/v1/token')response={access_token:'qa-access',refresh_token:'qa-refresh',expires_in:3600,user:{id:uid}};
   else if(url.pathname==='/rest/v1/invoice_profiles')response=[{user_id:uid,display_name:name,role:'employee',active:true}];
   else if(url.pathname==='/rest/v1/steel_rock_employee_directory')response=[{auth_user_id:uid,display_name:name}];
   else if(url.pathname==='/rest/v1/steel_rock_invoices'){
     if(method==='GET'){const id=url.searchParams.get('id')?.slice(3);response=id?rows.filter(r=>r.id===id):rows}
     else if(method==='POST'){const data=req.postDataJSON().data;const number=data.number;const row={id:crypto.randomUUID(),created_by:uid,employee_name:name,invoice_number:number,version:1,data:{...data,employeeName:name,number},created_at:new Date().toISOString(),updated_at:new Date().toISOString()};rows.push(row);writes++;response=[row]}
     else if(method==='PATCH'){const id=url.searchParams.get('id')?.slice(3);const row=rows.find(r=>r.id===id);if(!row||row.version!==Number(url.searchParams.get('version')?.slice(3)))response=[];else{row.data=req.postDataJSON().data;row.invoice_number=row.data.number;row.version++;writes++;response=[row]}}
     else {status=405;response={message:'Mock write refused'}}
   }else{status=404;response={message:'Unexpected QA endpoint'}}
   return route.fulfill({status,headers,contentType:'application/json',body:JSON.stringify(response)});
  });
  const p=await context.newPage();p.on('pageerror',e=>errs.push(e.message));
  p.on('dialog',d=>d.type()==='alert'?d.dismiss():d.accept());
  const base='http://127.0.0.1:'+server.address().port;
  await p.goto(base+'/');await p.locator('#teamLogin').waitFor({state:'visible'});
  await p.locator('#teamEmployeeId').fill('SR-ABCDEFG2');await p.locator('#teamAccessCode').fill('ABCD-EFGH-JKLM-NPQR-STUV');await p.locator('#teamLogin button').tap();
  await p.locator('#welcomeTitle').waitFor({state:'visible'});
  await p.waitForFunction(()=>JSON.parse(localStorage.getItem('field-invoice-v1')).invoices.some(i=>i.id==='test-local-a'&&i.cloudId&&!i.cloudSyncPending),null,{timeout:25000});
  assert.equal(rows.filter(r=>r.data.id==='test-local-a').length,1,'Local upload once');
  await p.reload();await p.locator('#welcomeTitle').waitFor({state:'visible'});assert.equal(await p.locator('#loginScreen').isVisible(),false);
  const geometry=await p.locator('#menuToggle').evaluate(el=>{const r=el.getBoundingClientRect();return {top:r.top,width:r.width,height:r.height,right:r.right,viewport:innerWidth,hit:el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}});
  assert.ok(geometry.top>=(standalone?44:0),JSON.stringify(geometry));assert.ok(geometry.height>=44);assert.ok(geometry.hit);assert.ok(geometry.right<=geometry.viewport);
  await p.locator('#menuToggle').tap();await p.waitForFunction(()=>document.body.classList.contains('menu-open'));
  await p.screenshot({path:'iphone-test/'+key+'-menu.png'});
  await p.locator('#menuClose').tap();await p.waitForFunction(()=>!document.body.classList.contains('menu-open'));
  await p.locator('#homeNew').tap();await p.locator('.paper').waitFor({state:'visible'});
  await p.waitForFunction(()=>document.querySelector('[data-f=customer]')?.value==='QA Customer');
  assert.match(await p.locator('#total').textContent(),/241\.50/);
  await p.locator('#menuToggle').tap();await p.waitForFunction(()=>document.body.classList.contains('menu-open'));await p.locator('#menuClose').tap();
  await p.locator('#dockPreview').tap();await p.locator('#invoicePreview img').first().waitFor({state:'visible',timeout:30000});await p.locator('#invoicePreview .preview-close').tap();
  await p.locator('#dockEditorMenu').tap();await p.locator('#printMenu').waitFor({state:'visible'});assert.equal(await p.locator('#printSavePDF').isVisible(),true);await p.locator('#closePrintMenu').tap();
  await p.locator('#dockShareImage').tap();await p.locator('#steelRockImageSave .save-photo').waitFor({state:'visible',timeout:30000});await p.locator('#steelRockImageSave .save-photo').tap();
  await p.waitForFunction(()=>window.__qaShare?.type==='image/png');assert.ok((await p.evaluate(()=>window.__qaShare.size))>1000);
  await p.screenshot({path:'iphone-test/'+key+'-editor.png'});
  assert.equal(errs.length,0,errs.join('\n'));
  console.log('PASS '+key+': menu hit '+JSON.stringify(geometry)+'; login restoration; local upload; total; preview; print menu; PNG share mock; '+writes+' mock writes');
 }finally{await context.close()}
}
(async()=>{fs.mkdirSync('iphone-test',{recursive:true});await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;let failed=0;try{browser=await webkit.launch();for(const [d,s] of [['iPhone SE',false],['iPhone 13',true],['iPhone 15 Pro Max',true]]){try{await run(browser,d,s)}catch(e){failed++;console.error('FAIL '+d+' '+s+': '+e.stack)}}}finally{await browser?.close();server.close()}if(failed)process.exitCode=1})().catch(e=>{console.error(e);process.exitCode=1});
