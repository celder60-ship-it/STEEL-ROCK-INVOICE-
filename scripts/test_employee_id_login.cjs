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
 let browser;
 try{
  browser=await chromium.launch();
  const context=await browser.newContext({viewport:{width:390,height:844}});
  let authRequests=0,invoiceReads=0,authorized=false;
  await context.route('**/cloud-config.js*',r=>r.fulfill({status:200,contentType:'application/javascript',
    body:"window.STEEL_ROCK_CLOUD={url:'https://mock-staff.supabase.co',publishableKey:'sb_publishable_test_mock'};"}));
  await context.route('https://mock-staff.supabase.co/**',route=>{
    const req=route.request(),url=new URL(req.url());
    const cors={'access-control-allow-origin':'*','access-control-allow-headers':'apikey,authorization,content-type,prefer','access-control-allow-methods':'GET,POST,OPTIONS'};
    if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
    let data={},code=200;
    if(url.pathname==='/auth/v1/token'){
      authRequests++;assert.equal(req.postDataJSON().email,'srabcdefg2@accounts.steelrock.example');
      if(!authorized){code=400;data={message:'Invalid login credentials'}}
      else data={access_token:'mock-access',refresh_token:'mock-refresh',expires_in:3600,user:{id:'11111111-1111-4111-8111-111111111111'}};
    }else if(url.pathname==='/rest/v1/invoice_profiles'){data=[]}
    else if(url.pathname==='/rest/v1/steel_rock_invoices'){invoiceReads++;data=[]}
    else {code=404;data={message:'unknown mock route'}}
    return route.fulfill({status:code,contentType:'application/json',headers:cors,body:JSON.stringify(data)});
  });
  const page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:'+server.address().port+'/');
  assert.equal(await page.locator('#teamEmail,#teamPassword,#teamPhone,#teamVerify').count(),0);
  await page.locator('#teamEmployeeId').fill('invalid');
  await page.locator('#teamAccessCode').fill('ABCD-EFGH-JKLM-NPQR-STUV');
  await page.locator('#teamLogin button').click();
  await page.waitForFunction(()=>document.querySelector('#teamStatus')?.textContent.includes('Use an employee ID'));
  assert.equal(authRequests,0);
  await page.locator('#teamEmployeeId').fill('SR-ABCDEFG2');
  await page.locator('#teamAccessCode').fill('wrong');
  await page.locator('#teamLogin button').click();
  await page.waitForFunction(()=>document.querySelector('#teamStatus')?.textContent.includes('20-character'));
  assert.equal(authRequests,0);
  await page.locator('#teamAccessCode').fill('ABCD-EFGH-JKLM-NPQR-STUV');
  await page.locator('#teamLogin button').click();
  await page.waitForFunction(()=>document.querySelector('#teamStatus')?.textContent.includes('Invalid employee ID or access code'));
  assert.equal(authRequests,1);
  authorized=true;
  await page.locator('#teamLogin button').click();
  await page.waitForFunction(()=>document.querySelector('#teamStatus')?.textContent.includes('inactive'));
  assert.equal(authRequests,2);
  assert.equal(invoiceReads,0,'Unapproved auth user cannot view invoices');
  assert.equal(await page.locator('#teamAccount').isVisible(),false);
  assert.equal(await page.evaluate(()=>localStorage.getItem('steel-rock-employee-session-v1')),null);
  assert.equal(errors.length,0,errors.join('\n'));
  console.log('Employee ID format, code length, wrong code and inactive profile access control passed.');
  await context.close();
 }finally{await browser?.close();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
