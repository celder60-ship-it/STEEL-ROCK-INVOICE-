const {chromium}=require('playwright');
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
async function main(){
 const root=path.resolve('web');
 const server=http.createServer((req,res)=>{
  let p=path.join(root,new URL(req.url,'http://localhost').pathname);
  if(fs.existsSync(p)&&fs.statSync(p).isDirectory())p=path.join(p,'index.html');
  if(!p.startsWith(root+'/')||!fs.existsSync(p)){res.writeHead(404);res.end();return}
  res.setHeader('Content-Type',p.endsWith('.js')?'application/javascript':p.endsWith('.svg')?'image/svg+xml':'text/html');
  res.end(fs.readFileSync(p));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+server.address().port;
 let browser;
 const employerUid='11111111-1111-4111-8111-111111111111';
 const firstId='22222222-2222-4222-8222-222222222222';
 const secondId='33333333-3333-4333-8333-333333333333';
 const fixture=(id,number,person,customer,price)=>({
  id,created_by:id===firstId?'44444444-4444-4444-8444-444444444444':'55555555-5555-4555-8555-555555555555',
  employee_name:person,invoice_number:number,version:1,
  created_at:'2026-12-05T20:00:00Z',updated_at:'2026-12-05T20:00:00Z',
  data:{id,business:{name:'STEEL ROCK ENERGY SERVICES LTD.',tax:'831554597RT0001',address:'',email:'',phone:''},
    number,date:'2026-12-05',customer,address:'',contact:'',location:'',po:'',soldBy:'',terms:'',fob:'',via:'',
    notes:'',employeeName:person,gst:5,pst:0,
    rows:[{qty:'1',price:String(price),unit:'hour',description:'Field service'},{qty:'1',price:String(price*.15),unit:'',description:'Fuel surcharge 15%',formula:'fuel15'}]}
 });
 const invoices=[
  fixture(firstId,'03959','Employee Alpha','First Customer',500),
  fixture(secondId,'03960','Employee Beta','Second Customer',250)
 ];
 try{
  browser=await chromium.launch({headless:true});
  const context=await browser.newContext({viewport:{width:390,height:844}});
  await context.route('**/cloud-config.js',r=>r.fulfill({status:200,contentType:'application/javascript',
   body:"window.STEEL_ROCK_CLOUD={url:'https://steelrock-demo.supabase.co',publishableKey:'sb_publishable_test_key_for_e2e_only'};"}));
  await context.route('https://steelrock-demo.supabase.co/**',async route=>{
   const req=route.request(),url=new URL(req.url());
   const cors={'access-control-allow-origin':'*','access-control-allow-headers':'apikey,authorization,content-type,prefer','access-control-allow-methods':'GET,POST,PATCH,DELETE,OPTIONS'};
   if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
   let data;
   if(url.pathname==='/auth/v1/token')data={access_token:'test-token',refresh_token:'test-refresh',expires_in:3600,user:{id:employerUid,email:'employer@example.com'}};
   else if(url.pathname==='/rest/v1/invoice_profiles')data=[{user_id:employerUid,display_name:'Employer Test',role:'employer',active:true}];
   else if(url.pathname==='/rest/v1/steel_rock_invoices'){
    if(req.method()==='GET'){
     const id=url.searchParams.get('id');
     data=id?invoices.filter(i=>i.id===id.slice(3)):invoices;
    }else if(req.method()==='PATCH'){
     const id=url.searchParams.get('id').slice(3),rec=invoices.find(i=>i.id===id);
     assert.ok(rec,'Requested cloud invoice exists');
     rec.data={...req.postDataJSON().data,number:rec.invoice_number,employeeName:rec.employee_name};
     rec.version++;
     data=[rec];
    }else data=[];
   }else if(url.pathname==='/auth/v1/logout')data={};
   else return route.fulfill({status:404,contentType:'application/json',body:'{"message":"Unknown route"}'});
   return route.fulfill({status:200,contentType:'application/json',headers:cors,body:JSON.stringify(data)});
  });
  const page=await context.newPage();
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/employer/');
  assert.match(await page.locator('#status').innerText(),/Employer sign in required/);
  await page.locator('#email').fill('employer@example.com');
  await page.locator('#password').fill('fakepassword');
  await page.locator('#login button').click();
  await page.locator('.card').first().waitFor({state:'visible',timeout:12000});
  assert.equal(await page.locator('.card').count(),2);
  assert.equal(await page.locator('#invoiceCount').innerText(),'2');
  assert.equal(await page.locator('#employeeCount').innerText(),'2');
  assert.match(await page.locator('#cards').innerText(),/Employee Alpha/);
  assert.match(await page.locator('#cards').innerText(),/Employee Beta/);
  await page.locator('#filters').fill('Employee Beta');
  assert.equal(await page.locator('.card').count(),1);
  await page.locator('#filters').fill('');
  const link=page.locator('.card').first().locator('a.action');
  await link.click();
  await page.locator('#employee-name').waitFor();
  await page.waitForFunction(()=>document.querySelector('#employee-name')?.value==='Employee Alpha' && document.querySelector('[data-f=customer]')?.value==='First Customer');
  assert.equal(await page.locator('#employee-name').inputValue(),'Employee Alpha');
  assert.equal(await page.locator('#gsttotal').innerText(),'$28.75');
  assert.equal(await page.locator('#employee-name').getAttribute('readonly')!==null,true);
  await page.locator('[data-f=customer]').fill('Edited by Employer');
  await page.locator('#save').click();
  await page.waitForFunction(()=>document.querySelector('#cloudStatus')?.textContent.includes('Cloud synced'));
  assert.equal(invoices[0].employee_name,'Employee Alpha');
  assert.equal(invoices[0].invoice_number,'03959');
  assert.equal(invoices[0].data.customer,'Edited by Employer');
  assert.match(await page.locator('#saved').innerText(),/Employee: Employee Alpha/);
  assert.equal(errors.length,0,errors.join('\n'));
  console.log('Employer role login, two employee cards, filter, authorized edit, GST, and original employee attribution passed.');
  await context.close();
 }finally{if(browser)await browser.close();server.close()}
}
main().catch(err=>{console.error(err);process.exitCode=1});
