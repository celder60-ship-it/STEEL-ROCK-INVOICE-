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
async function createStaff(name){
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
    .insert({user_id:userId,display_name:display,role:"employee",active:true});
  if(profileError){await admin.auth.admin.deleteUser(userId);throw new Error("Employee profile could not be saved.");}
  const {error:directoryError}=await admin.from("steel_rock_employee_directory")
    .insert({employee_id:id,auth_user_id:userId,display_name:display,enabled:true});
  if(directoryError){
    await admin.from("invoice_profiles").delete().eq("user_id",userId);
    await admin.auth.admin.deleteUser(userId);
    throw new Error("Employee directory could not be saved.");
  }
  return {employeeId:id,displayName:display,accessCode:code,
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
    if(!(await requireAdmin(body.adminCode))){
      return respond({error:"Invalid administrator code."},401,origin);
    }
    const action=String(body.action||"");
    if(action==="list")return respond({employees:await directory()},200,origin);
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
