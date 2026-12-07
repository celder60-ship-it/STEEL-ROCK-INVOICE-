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
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser;
 try{
  browser=await chromium.launch();
  const context=await browser.newContext();
  const userId='11111111-1111-4111-8111-111111111111';
  let passwordSet=false,seenPassword='';
  const errors=[];
  await context.route('https://snubtbbtvrxkpqxzydva.supabase.co/**',route=>{
   const req=route.request(),url=new URL(req.url());
   const headers={'access-control-allow-origin':'*','access-control-allow-headers':'apikey,authorization,content-type,prefer','access-control-allow-methods':'GET,POST,PUT,OPTIONS'};
   if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
   let payload=null,status=200;
   if(url.pathname==='/auth/v1/user'){
    if(req.method()==='PUT'){seenPassword=req.postDataJSON().password;passwordSet=true}
    payload={id:userId,email:'invited@example.com'};
   }else if(url.pathname==='/rest/v1/invoice_profiles'){
    payload=[{user_id:userId,display_name:'Invited Employee',role:'employee',active:true}];
   }else if(url.pathname==='/rest/v1/steel_rock_invoices'){
    payload=[];
   }else{status=404;payload={message:'Mock endpoint not recognized'}}
   route.fulfill({status,headers,contentType:'application/json',body:JSON.stringify(payload)});
  });
  const page=await context.newPage();
  page.on('pageerror',error=>errors.push(error.message));
  const rootUrl='http://127.0.0.1:'+server.address().port+'/';
  await page.goto(rootUrl+'#access_token=mock-access&refresh_token=mock-refresh&expires_in=3600&type=invite');
  await page.locator('#teamInviteSetup').waitFor({state:'visible',timeout:12000});
  assert.equal(await page.evaluate(()=>location.hash),'','Invitation tokens must be removed from the URL');
  assert.equal(await page.locator('#teamLogin').isVisible(),false,'First-time invite should display password setup');
  await page.locator('#teamInvitePassword').fill('VeryLongPrivatePassphrase1!');
  await page.locator('#teamInviteConfirm').fill('VeryLongPrivatePassphrase1!');
  await page.locator('#teamInviteSetup button').click();
  await page.locator('#teamAccount').waitFor({state:'visible',timeout:12000});
  assert.equal(passwordSet,true,'Auth password update must be requested');
  assert.equal(seenPassword,'VeryLongPrivatePassphrase1!');
  assert.match(await page.locator('#teamIdentity').innerText(),/Invited Employee/);
  assert.equal(await page.locator('#teamInviteSetup').isVisible(),false);
  assert.equal(await page.locator('#teamCount').innerText(),'0 team invoices · 0 shown');
  assert.equal(await page.evaluate(()=>localStorage.getItem('steel-rock-cloud-session-v1').includes('VeryLongPrivatePassphrase1!')),false);
  assert.equal(errors.length,0,errors.join('\n'));
  console.log('Email invitation token, first-time password setup, employee profile activation, no password persistence passed.');
  await context.close();
 }finally{await browser?.close();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
