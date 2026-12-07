const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
(async()=>{
 const root=path.resolve('web');
 const server=http.createServer((req,res)=>{
   let file=path.join(root,new URL(req.url,'http://localhost').pathname);
   if(fs.existsSync(file)&&fs.statSync(file).isDirectory())file=path.join(file,'index.html');
   if(!file.startsWith(root+'/')||!fs.existsSync(file)){res.writeHead(404).end();return}
   res.setHeader('Content-Type',file.endsWith('.js')?'application/javascript':'text/html');
   res.end(fs.readFileSync(file));
 });
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 let browser;
 try{
   browser=await chromium.launch();
   const context=await browser.newContext();
   let requests=0,verifyRequests=0,invoiceReads=0;
   await context.route('**/cloud-config.js*',r=>r.fulfill({status:200,contentType:'application/javascript',
     body:"window.STEEL_ROCK_CLOUD={url:'https://sms-team-test.supabase.co',publishableKey:'sb_publishable_test_key'};"}));
   await context.route('https://sms-team-test.supabase.co/**',r=>{
     const req=r.request(),url=new URL(req.url());
     const cors={'access-control-allow-origin':'*','access-control-allow-headers':'authorization,apikey,content-type,prefer','access-control-allow-methods':'GET,POST,OPTIONS'};
     if(req.method()==='OPTIONS')return r.fulfill({status:204,headers:cors});
     let data={};
     if(url.pathname==='/auth/v1/otp'){
       requests++;
       assert.equal(req.postDataJSON().phone,'+14035550102');
     }else if(url.pathname==='/auth/v1/verify'){
       verifyRequests++;
       assert.deepEqual(req.postDataJSON(),{phone:'+14035550102',token:'123456',type:'sms'});
       data={access_token:'test-token',refresh_token:'test-refresh',expires_in:3600,
         user:{id:'11111111-1111-4111-8111-111111111111',phone:'+14035550102'}};
     }else if(url.pathname==='/rest/v1/invoice_profiles'){
       data=[]; // Mobile number was verified, but never added to the private allowlist.
     }else if(url.pathname==='/rest/v1/steel_rock_invoices'){
       invoiceReads++; data=[];
     }else return r.fulfill({status:404,contentType:'application/json',headers:cors,body:'{"message":"unexpected URL"}'});
     r.fulfill({status:200,contentType:'application/json',headers:cors,body:JSON.stringify(data)});
   });
   const page=await context.newPage(),errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   await page.goto('http://127.0.0.1:'+server.address().port+'/');
   assert.equal(await page.locator('#teamEmail,#teamPassword,#teamInviteSetup').count(),0);
   await page.locator('#teamPhone').fill('123');
   await page.locator('#teamLogin button').click();
   await page.waitForFunction(()=>document.querySelector('#teamStatus')?.textContent.includes('valid mobile number'));
   assert.equal(requests,0,'Invalid number must not trigger SMS');
   await page.locator('#teamPhone').fill('403-555-0102');
   await page.locator('#teamLogin button').click();
   await page.locator('#teamVerify').waitFor({state:'visible',timeout:12000});
   assert.equal(requests,1);
   await page.locator('#teamCode').fill('123456');
   await page.locator('#teamVerify button[type=submit]').click();
   await page.waitForFunction(()=>document.querySelector('#teamStatus')?.textContent.includes('not approved'));
   assert.equal(verifyRequests,1);
   assert.equal(invoiceReads,0,'Unapproved verified phone must not access team invoices');
   assert.equal(await page.locator('#teamLogin').isVisible(),true);
   assert.equal(await page.locator('#teamAccount').isVisible(),false);
   assert.equal(await page.evaluate(()=>localStorage.getItem('steel-rock-phone-session-v1')),null);
   assert.equal(errors.length,0,errors.join('\n'));
   console.log('Phone OTP format, no SMS for invalid number and denial of unapproved phone passed.');
   await context.close();
 }finally{await browser?.close();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
