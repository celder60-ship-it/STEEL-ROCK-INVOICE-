// Steel Rock employee code generator. Privileged API; never expose service key.
// Authenticated using a high-entropy manager setup code, stored SHA-256-hashed
// in a server-only, RLS-protected table. New employee passwords are shown once.
// The client app signs in with Supabase Auth using a synthetic internal username;
// normal Supabase invoice RLS stays enforced for each employee's real Auth UUID.
import { createClient } from "npm:@supabase/supabase-js@2.120.0";

const projectUrl=Deno.env.get("SUPABASE_URL")||"";
const secret=Deno.env.get("SUPABASE_SECRET_KEY")||Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
const admin=createClient(projectUrl,secret,{auth:{persistSession:false,autoRefreshToken:false}});
const allowedOrigins=new Set(["https://celder60-ship-it.github.io","https://invoice.local"]);
const alphabet="ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function randomChars(size){
  const bytes=crypto.getRandomValues(new Uint8Array(size));
  return Array.from(bytes,b=>alphabet[b%alphabet.length]).join("");
}
function generatePasscode(){const s=randomChars(20);return s.match(/.{1,4}/g).join("-")}
function generateAdminKey(){const s=randomChars(30);return s.match(/.{1,5}/g).join("-")}
function normalId(x){return String(x||"").toUpperCase().replace(/\s/g,"")}
function emailFromId(id){return id.toLowerCase().replace(/-/g,"")+"@accounts.steelrock.example"}
async function sha256(s){
  const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s));
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");
}
function safeCompare(a,b){
  if(typeof a!=="string"||typeof b!=="string"||a.length!==b.length)return false;
  let sum=0;for(let i=0;i<a.length;i++)sum|=a.charCodeAt(i)^b.charCodeAt(i);
  return sum===0;
}
function corsHeaders(origin){
  const allowed=allowedOrigins.has(origin)?origin:"https://celder60-ship-it.github.io";
  return {"Access-Control-Allow-Origin":allowed,"Vary":"Origin",
    "Access-Control-Allow-Headers":"authorization,apikey,content-type",
    "Access-Control-Allow-Methods":"POST,OPTIONS",
    "Content-Type":"application/json","Cache-Control":"no-store"};
}
function respond(data,status,origin){return new Response(JSON.stringify(data),{status,headers:corsHeaders(origin)})}
async function requireAdmin(code){
  if(typeof code!=="string"||code.length<20||code.length>128)return false;
  const {data,error}=await admin.from("steel_rock_admin_secrets").select("secret_sha256").eq("id",1).single();
  if(error||!data?.secret_sha256)throw new Error("Admin setup is unavailable.");
  return safeCompare(await sha256(code.trim().toUpperCase()),data.secret_sha256);
}
async function directory(){
  const {data,error}=await admin.from("steel_rock_employee_directory")
    .select("employee_id,display_name,enabled,created_at,updated_at")
    .order("created_at",{ascending:true});
  if(error)throw error;
  return data||[];
}
async function createStaff(name,enabled=true){
  const display=String(name||"").replace(/\s+/g," ").trim();
  if(display.length<2||display.length>100)throw new Error("Enter an employee name (2–100 characters).");
  let id="",exists=true;
  for(let i=0;i<10&&exists;i++){
    id="SR-"+randomChars(8);
    const {data,error}=await admin.from("steel_rock_employee_directory")
      .select("employee_id").eq("employee_id",id).maybeSingle();
    if(error)throw error;
    exists=Boolean(data);
  }
  if(exists)throw new Error("Could not allocate a unique ID; try again.");
  const code=generatePasscode();
  // Reserved .example TLD never represents an employee's actual email address.
  // Real employee identity is the ID and their private access code.
  const {data:created,error:authError}=await admin.auth.admin.createUser({
    email:emailFromId(id),password:code,email_confirm:true,
    app_metadata:{steel_rock_staff:true,employee_id:id}
  });
  if(authError||!created?.user?.id)throw new Error(authError?.message||"Could not create the employee login.");
  const userId=created.user.id;
  const {error:profileError}=await admin.from("invoice_profiles")
    .insert({user_id:userId,display_name:display,role:"employee",active:enabled});
  if(profileError){await admin.auth.admin.deleteUser(userId);throw new Error("Employee profile could not be saved.");}
  const {error:directoryError}=await admin.from("steel_rock_employee_directory")
    .insert({employee_id:id,auth_user_id:userId,display_name:display,enabled});
  if(directoryError){
    await admin.from("invoice_profiles").delete().eq("user_id",userId);
    await admin.auth.admin.deleteUser(userId);
    throw new Error("Employee directory could not be saved.");
  }
  return {employeeId:id,displayName:display,accessCode:code,pendingApproval:!enabled,
    appUrl:"https://celder60-ship-it.github.io/STEEL-ROCK-INVOICE-/"};
}
async function staffRecord(id){
  if(!/^SR-[A-Z2-9]{8}$/.test(id))throw new Error("Invalid employee ID.");
  const {data,error}=await admin.from("steel_rock_employee_directory")
    .select("employee_id,auth_user_id,display_name,enabled").eq("employee_id",id).single();
  if(error||!data)throw new Error("Employee ID not found.");
  return data;
}
async function setEnabled(id,enabled){
  const e=await staffRecord(id);
  if(enabled){
    const a=await admin.from("steel_rock_employee_directory").update({enabled:true,updated_at:new Date().toISOString()}).eq("employee_id",id);
    if(a.error)throw a.error;
    const b=await admin.from("invoice_profiles").update({active:true}).eq("user_id",e.auth_user_id);
    if(b.error)throw b.error;
  }else{
    const a=await admin.from("invoice_profiles").update({active:false}).eq("user_id",e.auth_user_id);
    if(a.error)throw a.error;
    const b=await admin.from("steel_rock_employee_directory").update({enabled:false,updated_at:new Date().toISOString()}).eq("employee_id",id);
    if(b.error)throw b.error;
  }
  return {employeeId:id,enabled};
}
async function resetPasscode(id){
  const staff=await staffRecord(id);
  const code=generatePasscode();
  const {error}=await admin.auth.admin.updateUserById(staff.auth_user_id,{password:code});
  if(error)throw new Error("Could not reset employee code.");
  return {employeeId:id,displayName:staff.display_name,accessCode:code,
    note:"Existing signed-in sessions may continue until expiry. Disable the account to block its invoice access."};
}

/**
 * Keep this calculation identical to web/index.html's lineCents + totals:
 * fuel is a percentage of the first non-fuel row; 5% GST rounds per invoice.
 * Missing/invalid amounts must not quietly appear as a zero-dollar invoice.
 */
function rowCents(row){
  const qty=Number(row?.qty??0),price=Number(row?.price??0);
  if(!Number.isFinite(qty)||!Number.isFinite(price))return null;
  const cents=Math.round(qty*price*100);
  return Number.isSafeInteger(cents)?cents:null;
}
function invoiceCents(invoice){
  if(!invoice||!Array.isArray(invoice.rows))return null;
  const first=invoice.rows.find(row=>row&&row.formula!=="fuel15"&&row.formula!=="fuelPct");
  const base=first?rowCents(first):0;
  if(base===null)return null;
  let subtotal=0;
  for(const row of invoice.rows){
    if(!row||typeof row!=="object")return null;
    const isFuel=row.formula==="fuel15"||row.formula==="fuelPct";
    const rate=row.formula==="fuel15"?15:Number(row.fuelPercent??15);
    const cents=isFuel?(Number.isFinite(rate)&&rate>=0&&rate<=100?Math.round(base*rate/100):null):rowCents(row);
    if(!Number.isSafeInteger(cents)||!Number.isSafeInteger(subtotal+cents))return null;
    subtotal+=cents;
  }
  const gst=Math.round(subtotal*5/100);
  return Number.isSafeInteger(subtotal+gst)?{subtotalCents:subtotal,totalCents:subtotal+gst}:null;
}
async function invoiceSummary(){
  // Query on the server under the existing verified administrator code;
  // never distribute the service-role credential or raw invoice data to the browser.
  const pageSize=500;
  let offset=0,invoiceCount=0,incompleteCount=0,subtotalCents=0,totalCents=0;
  while(true){
    const {data,error}=await admin.from("steel_rock_invoices").select("id,data")
      .order("id",{ascending:true}).range(offset,offset+pageSize-1);
    if(error)throw error;
    const invoices=data||[];
    for(const item of invoices){
      invoiceCount++;
      const amounts=invoiceCents(item.data);
      if(!amounts){incompleteCount++;continue;}
      if(!Number.isSafeInteger(subtotalCents+amounts.subtotalCents)||
         !Number.isSafeInteger(totalCents+amounts.totalCents)){
        incompleteCount++;continue;
      }
      subtotalCents+=amounts.subtotalCents;
      totalCents+=amounts.totalCents;
    }
    if(invoices.length<pageSize)break;
    offset+=pageSize;
  }
  return {invoiceCount,incompleteCount,
    subtotalCents:incompleteCount?null:subtotalCents,
    totalCents:incompleteCount?null:totalCents};
}

async function rotateAdminCode(){
  const next=generateAdminKey();
  const digest=await sha256(next);
  const {error}=await admin.from("steel_rock_admin_secrets")
    .update({secret_sha256:digest,updated_at:new Date().toISOString()}).eq("id",1);
  if(error)throw new Error("Could not rotate the admin code.");
  return {newAdminCode:next};
}
Deno.serve(async req=>{
  const origin=req.headers.get("origin")||"";
  if(origin&&!allowedOrigins.has(origin))return respond({error:"Origin not allowed."},403,origin);
  if(req.method==="OPTIONS")return new Response(null,{status:204,headers:corsHeaders(origin)});
  if(req.method!=="POST")return respond({error:"Use POST."},405,origin);
  if(!projectUrl||!secret)return respond({error:"Server is not configured."},503,origin);
  try{
    const size=Number(req.headers.get("content-length")||0);
    if(size>8192)return respond({error:"Request too large."},413,origin);
    const body=await req.json();
    if(!body||typeof body!=="object")return respond({error:"Invalid request."},400,origin);
    const action=String(body.action||"");
    // Public signup creates an inactive employee only. Company data remains inaccessible until the sole administrator enables the account.
    if(action==="self-register"){
      const name=String(body.name||"").replace(/\s+/g," ").trim();
      if(name.length<2||name.length>100)return respond({error:"Enter an employee name (2–100 characters)."},400,origin);
      const {data:allowed,error:limitError}=await admin.rpc("steel_rock_claim_registration_slot");
      if(limitError)throw limitError;
      if(!allowed)return respond({error:"Registration limit reached. Try again later or contact the administrator."},429,origin);
      return respond(await createStaff(name,false),200,origin);
    }
    if(!(await requireAdmin(body.adminCode))){
      return respond({error:"Invalid administrator code."},401,origin);
    }
    if(action==="list")return respond({employees:await directory()},200,origin);
    if(action==="summary")return respond(await invoiceSummary(),200,origin);
    if(action==="create")return respond(await createStaff(body.name),200,origin);
    if(action==="disable"||action==="enable"){
      return respond(await setEnabled(normalId(body.employeeId),action==="enable"),200,origin);
    }
    if(action==="reset")return respond(await resetPasscode(normalId(body.employeeId)),200,origin);
    if(action==="rotate")return respond(await rotateAdminCode(),200,origin);
    return respond({error:"Unknown action."},400,origin);
  }catch(e){
    const msg=e instanceof Error?e.message:"Unable to complete the request.";
    // Do not leak administrator secrets, Supabase tokens or raw DB errors.
    console.error("Staff admin operation failed:",msg);
    const safe=/^Enter an employee name|^Invalid employee ID|^Employee ID not found|^Could not/.test(msg);
    return respond({error:safe?msg:"The staff service could not finish this request."},safe?400:500,origin);
  }
});
