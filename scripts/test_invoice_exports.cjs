const { chromium }=require('playwright');
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
async function main(){
 const root=path.resolve('web'),out=path.resolve('export-test');
 fs.mkdirSync(out,{recursive:true});
 const server=http.createServer((req,res)=>{
  let p=path.join(root,new URL(req.url,'http://localhost').pathname);
  if(p===root||p===root+'/')p=path.join(root,'index.html');
  if(!p.startsWith(root+'/')||!fs.existsSync(p)){res.writeHead(404);res.end();return}
  res.setHeader('Content-Type',p.endsWith('.js')?'application/javascript':p.endsWith('.svg')?'image/svg+xml':p.endsWith('.webmanifest')?'application/manifest+json':'text/html');
  res.end(fs.readFileSync(p));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser;
 try{
  browser=await chromium.launch({headless:true});
  const context=await browser.newContext({acceptDownloads:true,viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  const page=await context.newPage();
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',req=>{if(req.url().includes('supabase.co'))errors.push('Unexpected cloud request: '+req.url())});
  page.on('dialog',d=>{ if(d.type()==='alert')errors.push(d.message());return d.accept(); });
  await page.goto('http://127.0.0.1:'+server.address().port+'/');
  assert.equal(await page.locator('#cloudPanel,#cloudLogin,#employerLink').count(),0);
  assert.equal(await page.evaluate(()=>typeof window.SteelRockCloud),'object');
  assert.equal(await page.locator('#teamLogin').isVisible(),true);
  // This test isolates local invoice calculations/exports; employee server
  // authorization is tested independently in test_team_cloud.cjs.
  await page.evaluate(()=>{window.SteelRockUI.setAuthenticated(true,'Test Employee');window.SteelRockUI.workspace()});
  assert.equal(await page.locator('#loginScreen').isVisible(),false);
  await page.locator('#save').click();
  assert.match(await page.locator('#toast').innerText(),/Enter the employee name/);
  assert.equal(await page.locator('#saved button').count(),0);
  await page.locator('#menuToggle').click();
  await page.locator('#menuFolders > summary').click();
  await page.locator('#employee-name').fill('Test Employee');
  await page.locator('#menuClose').click();
  await page.locator('[data-f=number]').fill('90001');
  await page.locator('[data-f=date]').fill('2026-11-18');
  await page.locator('[data-f=customer]').fill('Export Test Customer');
  await page.locator('[data-i="0"][data-r=qty]').fill('10');
  await page.locator('[data-i="0"][data-r=price]').fill('100');
  await page.locator('[data-i="0"][data-r=description]').fill('Field service test — invoice export');
  const paperGeometry=()=>page.evaluate(()=>{
    const paper=document.querySelector('.paper').getBoundingClientRect();
    const watermark=document.querySelector('.watermark').getBoundingClientRect();
    return {parent:document.querySelector('.watermark').parentElement.className,
      width:Math.round(paper.width),height:Math.round(paper.height),
      x:Math.round(watermark.x-paper.x),y:Math.round(watermark.y-paper.y),
      markWidth:Math.round(watermark.width),markHeight:Math.round(watermark.height)};
  });
  // Mobile description regression: every character must remain available and
  // the table row must grow for both explicit line breaks and long wrapping.
  const fullDescription=Array.from({length:14},(_,i)=>'Description line '+(i+1)+' — all field service details must remain visible.').join('\n');
  const description=page.locator('[data-i="0"][data-r=description]');
  await description.fill(fullDescription);
  assert.equal(await description.inputValue(),fullDescription);
  await page.waitForFunction(()=>{const t=document.querySelector('[data-i="0"][data-r=description]');return t.clientHeight>=t.scrollHeight-2});
  assert.equal(await page.locator('#dockDescriptions,#fullDescriptions').count(),0);
  await description.fill('Field service test — invoice export');
  console.log('Full mobile description layout passed.');
  const watermarkBefore=await paperGeometry();
  await page.locator('#remove-last').click();
  assert.deepEqual(await paperGeometry(),watermarkBefore,
    'Invoice page and original background must not shrink or move when a description line is removed');
  assert.equal(watermarkBefore.parent,'paper','Watermark belongs to the invoice page, not the table');
  assert.equal(await page.locator('#rows tr').count(),17);
  assert.match(await page.locator('#subtotal').innerText(),/1,150\.00/);
  assert.match(await page.locator('#gsttotal').innerText(),/57\.50/);
  assert.match(await page.locator('#total').innerText(),/1,207\.50/);
  assert.equal(await page.locator('.totals').innerText().then(x=>x.includes('GST 5%')),true);
  await page.locator('#save').click();
  assert.match(await page.locator('#saved').textContent(),/Employee: Test Employee/);
  assert.doesNotMatch(await page.locator('#saved').textContent(),/Cloud synced|Sync pending|Local only/);
  await page.reload();
  await page.waitForFunction(()=>!document.body.classList.contains('auth-pending'));
  await page.evaluate(()=>{window.SteelRockUI.setAuthenticated(true,'Test Employee');window.SteelRockUI.workspace()});
  assert.equal(await page.locator('#employee-name').inputValue(),'Test Employee');
  assert.match(await page.locator('#saved').textContent(),/Employee: Test Employee/);
  await page.locator('#dockPreview').click();
  await page.locator('#invoicePreview').waitFor({state:'visible',timeout:30000});
  assert.match(await page.locator('#invoicePreview .preview-caption').textContent(),/90001/);
  assert.equal(await page.locator('#invoicePreview img').count(),1);
  await page.waitForFunction(()=>document.querySelector('#invoicePreview img')?.naturalWidth>0);
  await page.locator('#invoicePreview .preview-close').click();
  assert.equal(await page.locator('#invoicePreview').count(),0);
  console.log('Invoice preview uses rendered export page and closes without saving.');
  for(const [id,ext] of [['save-pdf','pdf'],['save-image','png']]){
   const pending=page.waitForEvent('download',{timeout:30000});
   await page.locator('#'+id).click();
   const download=await pending;
   assert.equal(download.suggestedFilename(),'Invoice-90001.'+ext);
   await download.saveAs(path.join(out,download.suggestedFilename()));
  }
  assert.equal(errors.length,0,errors.join('\n'));
  assert.ok(fs.statSync(path.join(out,'Invoice-90001.pdf')).size>1000);
  assert.ok(fs.statSync(path.join(out,'Invoice-90001.png')).size>1000);
  // Simulate iPhone Safari. Share must be tapped AFTER PNG creation,
  // allowing the native "Save Image" action instead of a Files-only download.
  const ios=await browser.newContext({
   viewport:{width:390,height:844},isMobile:true,hasTouch:true,acceptDownloads:true,
   userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 17_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Mobile/15E148 Safari/604.1'
  });
  await ios.addInitScript(()=>{
   Object.defineProperty(navigator,'canShare',{configurable:true,value:({files})=>files?.[0]?.type==='image/png'});
   Object.defineProperty(navigator,'share',{configurable:true,value:async ({files})=>{
    window.__sharedInvoice={name:files[0].name,mime:files[0].type,size:files[0].size};
   }});
  });
  const iphone=await ios.newPage();
  const iosErrors=[];iphone.on('pageerror',e=>iosErrors.push(e.message));
  await iphone.goto('http://127.0.0.1:'+server.address().port+'/');
  await iphone.waitForFunction(()=>!document.body.classList.contains('auth-pending'));
  await iphone.evaluate(()=>{window.SteelRockUI.setAuthenticated(true,'Test Employee');window.SteelRockUI.workspace()});
  await iphone.locator('#save-image').click();
  await iphone.locator('#steelRockImageSave').waitFor({state:'visible',timeout:45000});
  assert.equal(await iphone.locator('#steelRockImageSave img').getAttribute('src').then(s=>s?.startsWith('blob:')),true);
  assert.equal(await iphone.locator('#steelRockImageSave .save-photo').isVisible(),true);
  await iphone.locator('#steelRockImageSave .save-photo').click();
  await iphone.waitForFunction(()=>Boolean(window.__sharedInvoice));
  const shared=await iphone.evaluate(()=>window.__sharedInvoice);
  assert.match(shared.name,/^Invoice-03959\.png$/);
  assert.equal(shared.mime,'image/png');
  assert.ok(shared.size>10000);
  assert.equal(iosErrors.length,0,iosErrors.join('\n'));
  await ios.close();
  console.log('iPhone share-sheet PNG file and visible Save to Photos option passed.');
  console.log('Invoice rows, fuel, tax, total and both export downloads passed.');
 }finally{if(browser)await browser.close();server.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1});
