-- FIELD INVOICE PRO: install in a NEW, customer-owned Supabase project only.
-- This installer fails rather than reuses existing product tables.
-- Never run against Steel Rock's live project. Configure Auth email verification first.
begin;
do $guard$ begin if to_regclass('public.steel_rock_invoices') is not null then raise exception 'Use a new independent project, not an existing Steel Rock database';end if;end $guard$;
create schema fip_private;
revoke all on schema fip_private from public,anon,authenticated;
create sequence fip_private.employee_start start with 10000 increment by 10000 minvalue 10000 maxvalue 9000000000;
create table public.fip_company(
 singleton boolean primary key default true check(singleton),
 business jsonb not null check(jsonb_typeof(business)='object' and octet_length(business::text)<=260000)
);
create table fip_private.invites(
 email text primary key check(email=lower(btrim(email)) and length(email)<=254 and position('@' in email)>1),
 display_name text not null check(length(btrim(display_name)) between 2 and 100),
 is_owner boolean not null default false,
 role text not null default 'employee' check(role in ('employee','employer')),
 ticket_start bigint not null unique check(ticket_start>0),
 claimed_by uuid unique references auth.users(id),
 active boolean not null default true
);
create unique index fip_one_owner on fip_private.invites(is_owner) where is_owner;
create table public.fip_profiles(
 user_id uuid primary key references auth.users(id),
 display_name text not null check(length(btrim(display_name)) between 2 and 100),
 role text not null check(role in ('employee','employer')),
 active boolean not null default true,
 is_owner boolean not null default false,
 ticket_start bigint not null unique check(ticket_start>0),
 next_ticket_number bigint not null check(next_ticket_number>=ticket_start)
);
create table public.fip_invoices(
 id uuid primary key default gen_random_uuid(),
 created_by uuid not null references auth.users(id),
 employee_name text not null,
 invoice_number text not null unique check(length(invoice_number) between 1 and 80),
 data jsonb not null check(jsonb_typeof(data)='object' and octet_length(data::text)<=2000000),
 version integer not null default 1 check(version>0),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create unique index fip_invoice_client_id on public.fip_invoices(created_by,(data->>'id'));
create index fip_invoice_owner on public.fip_invoices(created_by,updated_at desc);
alter table public.fip_company enable row level security;
alter table public.fip_profiles enable row level security;
alter table public.fip_invoices enable row level security;
alter table fip_private.invites enable row level security;
revoke all on public.fip_company,public.fip_profiles,public.fip_invoices from public,anon,authenticated;
grant select on public.fip_company,public.fip_profiles to authenticated;
grant select,insert,update,delete on public.fip_invoices to authenticated;
create function fip_private.active() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.fip_profiles p where p.user_id=(select auth.uid()) and p.active)
$$;
create function fip_private.admin() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.fip_profiles p where p.user_id=(select auth.uid()) and p.active and p.role='employer')
$$;
revoke all on function fip_private.active(),fip_private.admin() from public,anon,authenticated;
grant usage on schema fip_private to authenticated;
grant execute on function fip_private.active(),fip_private.admin() to authenticated;
create policy fip_company_read on public.fip_company for select to authenticated using ((select fip_private.active()));
create policy fip_profile_read on public.fip_profiles for select to authenticated using (user_id=(select auth.uid()) or (select fip_private.admin()));
create policy fip_invoice_read on public.fip_invoices for select to authenticated using ((select fip_private.active()) and (created_by=(select auth.uid()) or (select fip_private.admin())));
create policy fip_invoice_insert on public.fip_invoices for insert to authenticated with check ((select fip_private.active()) and created_by=(select auth.uid()));
create policy fip_invoice_update on public.fip_invoices for update to authenticated using ((select fip_private.active()) and (created_by=(select auth.uid()) or (select fip_private.admin()))) with check ((select fip_private.active()) and (created_by=(select auth.uid()) or (select fip_private.admin())));
create policy fip_invoice_delete on public.fip_invoices for delete to authenticated using ((select fip_private.active()) and created_by=(select auth.uid()));
-- A verified, pre-authorized email can claim only its own invitation, once.
create function public.fip_activate() returns void language plpgsql security definer set search_path='' as $$
declare v_email text; v_inv fip_private.invites%rowtype; v_uid uuid:=auth.uid();
begin
 if v_uid is null then raise exception 'Sign in first';end if;
 if exists(select 1 from public.fip_profiles where user_id=v_uid) then return;end if;
 select lower(email) into v_email from auth.users where id=v_uid and email_confirmed_at is not null;
 if v_email is null then raise exception 'Verify your email first';end if;
 select * into v_inv from fip_private.invites where email=v_email and active for update;
 if not found or (v_inv.claimed_by is not null and v_inv.claimed_by<>v_uid) then raise exception 'Your administrator must invite this email address first';end if;
 insert into public.fip_profiles(user_id,display_name,role,is_owner,ticket_start,next_ticket_number)
 values(v_uid,v_inv.display_name,v_inv.role,v_inv.is_owner,v_inv.ticket_start,v_inv.ticket_start) on conflict(user_id) do nothing;
 update fip_private.invites set claimed_by=v_uid where email=v_email;
end $$;
create function public.fip_invite_employee(p_email text,p_name text,p_role text default 'employee') returns void language plpgsql security definer set search_path='' as $$
begin
 if not fip_private.admin() then raise exception 'Administrator access required';end if;
 if p_role not in ('employee','employer') or (p_role='employer' and not exists(select 1 from public.fip_profiles where user_id=auth.uid() and is_owner and active)) then raise exception 'Only the owner can invite administrators';end if;
 insert into fip_private.invites(email,display_name,role,ticket_start) values(lower(btrim(p_email)),btrim(p_name),p_role,nextval('fip_private.employee_start'::regclass));
end $$;
create function public.fip_members() returns table(email text,display_name text,role text,active boolean,is_owner boolean,claimed boolean,ticket_start bigint) language plpgsql stable security definer set search_path='' as $$
begin
 if not fip_private.admin() then raise exception 'Administrator access required';end if;
 return query select i.email,i.display_name,i.role,i.active,i.is_owner,i.claimed_by is not null,i.ticket_start from fip_private.invites i order by i.is_owner desc,i.display_name;
end $$;
create function public.fip_set_member(p_email text,p_active boolean) returns void language plpgsql security definer set search_path='' as $$
declare v_inv fip_private.invites%rowtype;
begin
 if not fip_private.admin() then raise exception 'Administrator access required';end if;
 select * into v_inv from fip_private.invites where email=lower(btrim(p_email)) for update;
 if not found or v_inv.is_owner or v_inv.claimed_by=auth.uid() or (v_inv.role='employer' and not exists(select 1 from public.fip_profiles where user_id=auth.uid() and is_owner and active)) then raise exception 'This account cannot be changed by you';end if;
 update fip_private.invites set active=p_active where email=v_inv.email;
 update public.fip_profiles set active=p_active where user_id=v_inv.claimed_by;
end $$;
create function public.fip_update_company(p_business jsonb) returns void language plpgsql security definer set search_path='' as $$
begin
 if not fip_private.admin() then raise exception 'Administrator access required';end if;
 if jsonb_typeof(p_business)<>'object' or length(btrim(coalesce(p_business->>'name','')))<2 or length(btrim(coalesce(p_business->>'address','')))<3 or octet_length(p_business::text)>260000 then raise exception 'Enter valid company details';end if;
 if coalesce(p_business->>'logo','')<>'' and coalesce(p_business->>'logo','') !~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$' then raise exception 'Invalid company logo';end if;
 if coalesce(p_business->>'gstRate','') !~ '^[0-9]+(\.[0-9]+)?$' or (p_business->>'gstRate')::numeric not between 0 and 100 then raise exception 'Invalid tax rate';end if;
 update public.fip_company set business=p_business where singleton;
end $$;
revoke all on function public.fip_activate(),public.fip_invite_employee(text,text,text),public.fip_members(),public.fip_set_member(text,boolean),public.fip_update_company(jsonb) from public,anon,authenticated;
grant execute on function public.fip_activate(),public.fip_invite_employee(text,text,text),public.fip_members(),public.fip_set_member(text,boolean),public.fip_update_company(jsonb) to authenticated;
create function fip_private.stamp_invoice() returns trigger language plpgsql security definer set search_path='' as $$
declare v_name text; v_requested text; v_candidate text; v_next bigint; v_start bigint; v_number bigint; v_business jsonb;
begin
 if auth.uid() is null or not fip_private.active() then raise exception 'Active sign-in required';end if;
 v_requested:=nullif(btrim(new.data->>'number'),'');
 if tg_op='INSERT' then
  new.created_by:=auth.uid();
  select p.display_name,p.ticket_start,p.next_ticket_number into v_name,v_start,v_next from public.fip_profiles p where p.user_id=new.created_by and p.active for update;
  if not found then raise exception 'Employee profile unavailable';end if;
  new.employee_name:=v_name;
  perform pg_catalog.pg_advisory_xact_lock(8261931);
  if new.data->>'manualTicketNumber'='true' then
   if v_requested is null or length(v_requested)>80 then raise exception 'Invalid ticket number';end if;
   new.invoice_number:=v_requested;
  else
   loop
    v_candidate:=lpad(v_next::text,greatest(5,length(v_next::text)),'0');
    exit when not exists(select 1 from public.fip_invoices i where i.invoice_number=v_candidate);
    v_next:=v_next+1;
   end loop;
   new.invoice_number:=v_candidate;
  end if;
  select business into v_business from public.fip_company where singleton;
  if v_business is null then raise exception 'Company setup incomplete';end if;
  new.version:=1;new.created_at:=now();
  new.data:=new.data||jsonb_build_object('business',v_business,'gst',(v_business->>'gstRate')::numeric,'pst',0);
 else
  if old.created_by<>auth.uid() and not fip_private.admin() then raise exception 'Invoice access denied';end if;
  if v_requested is null or length(v_requested)>80 then raise exception 'Invalid ticket number';end if;
  new.id:=old.id;new.created_by:=old.created_by;new.employee_name:=old.employee_name;
  new.invoice_number:=v_requested;new.version:=old.version+1;new.created_at:=old.created_at;
  new.data:=new.data||jsonb_build_object('business',old.data->'business','gst',old.data->'gst','pst',0,'id',old.data->'id');
 end if;
 if coalesce(new.data->>'id','')='' or jsonb_typeof(new.data->'rows') is distinct from 'array' then raise exception 'Invalid invoice record';end if;
 if new.invoice_number~'^[0-9]{1,12}$' then
  v_number:=new.invoice_number::bigint;
  update public.fip_profiles set next_ticket_number=greatest(next_ticket_number,v_number+1) where user_id=new.created_by and v_number>=ticket_start;
 end if;
 new.updated_at:=now();
 new.data:=(new.data-'cloudId'-'cloudVersion'-'cloudSyncedAt'-'cloudSyncPending'-'manualTicketNumber'-'autoSaveOwnerId'-'pendingEditorId'-'uploadError')||jsonb_build_object('number',new.invoice_number,'employeeName',new.employee_name);
 return new;
end $$;
revoke all on function fip_private.stamp_invoice() from public,anon,authenticated;
create trigger fip_invoice_stamp before insert or update on public.fip_invoices for each row execute function fip_private.stamp_invoice();
-- Public handshake contains no company or account data.
create function public.fip_installation_identity() returns jsonb
language sql stable security definer set search_path='' as $identity$
 select jsonb_build_object('product','field-invoice-pro','schema_version',2)
 where exists(select 1 from public.fip_company where singleton)
$identity$;
revoke all on function public.fip_installation_identity() from public,anon,authenticated;
grant execute on function public.fip_installation_identity() to anon,authenticated;

create table fip_private.account_deletion_requests(
 user_id uuid primary key references auth.users(id) on delete cascade,
 requested_at timestamptz not null default now(),
 requested_email text not null,
 status text not null default 'pending' check(status in ('pending','processing','completed'))
);
alter table fip_private.account_deletion_requests enable row level security;
create function public.fip_request_account_deletion() returns void
language plpgsql security definer set search_path='' as $request$
declare v_id uuid:=auth.uid();v_email text;
begin
 if v_id is null then raise exception 'Sign in first';end if;
 if not exists(select 1 from public.fip_profiles p where p.user_id=v_id and p.active) then raise exception 'Active account required';end if;
 select email into v_email from auth.users where id=v_id;
 if v_email is null then raise exception 'Account email unavailable';end if;
 insert into fip_private.account_deletion_requests(user_id,requested_email) values(v_id,v_email) on conflict(user_id) do nothing;
end $request$;
create function public.fip_deletion_requests() returns table(user_id uuid,requested_at timestamptz,requested_email text,status text)
language plpgsql stable security definer set search_path='' as $requests$
begin
 if not fip_private.admin() then raise exception 'Administrator access required';end if;
 return query select r.user_id,r.requested_at,r.requested_email,r.status from fip_private.account_deletion_requests r order by r.requested_at;
end $requests$;
revoke all on function public.fip_request_account_deletion(),public.fip_deletion_requests() from public,anon,authenticated;
grant execute on function public.fip_request_account_deletion(),public.fip_deletion_requests() to authenticated;
-- The setup wizard adds the initial company and its verified owner invitation here.
-- __FIELD_PRO_INITIAL_DATA__
commit;
