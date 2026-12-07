-- Steel Rock Energy Services — secure employee/employer invoice sharing
-- Run ONCE in YOUR Supabase project's SQL editor (not in the browser).
-- Roles and names are administered here; employees cannot make themselves employers.
-- Enable email+password Auth, disable public signup, and create/invite the users.

create extension if not exists pgcrypto;

create table if not exists public.invoice_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (length(trim(display_name)) between 1 and 100),
  role text not null default 'employee' check (role in ('employee','employer')),
  active boolean not null default true
);

create sequence if not exists public.steel_rock_invoice_numbers
  as bigint start with 3959 increment by 1;

create table if not exists public.steel_rock_invoices (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references auth.users(id),
  employee_name text not null,
  invoice_number text not null unique,
  data jsonb not null check (jsonb_typeof(data)='object' and octet_length(data::text)<=2000000),
  version integer not null default 1 check (version>0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists steel_rock_invoices_created_by_idx
  on public.steel_rock_invoices(created_by);
create index if not exists steel_rock_invoices_updated_at_idx
  on public.steel_rock_invoices(updated_at desc);

-- Restrict permissions and enforce per-user profile membership.
alter table public.invoice_profiles enable row level security;
alter table public.steel_rock_invoices enable row level security;

revoke all on public.invoice_profiles from public, anon, authenticated;
revoke all on public.steel_rock_invoices from public, anon, authenticated;
revoke all on sequence public.steel_rock_invoice_numbers from public, anon, authenticated;
grant select on public.invoice_profiles to authenticated;
grant select,insert,update,delete on public.steel_rock_invoices to authenticated;

create or replace function public.is_steel_rock_employer()
returns boolean language sql stable security definer set search_path=''
as $$
  select exists(
    select 1 from public.invoice_profiles p
    where p.user_id=(select auth.uid()) and p.role='employer' and p.active=true
  );
$$;
create or replace function public.is_steel_rock_active()
returns boolean language sql stable security definer set search_path=''
as $$
  select exists(
    select 1 from public.invoice_profiles p
    where p.user_id=(select auth.uid()) and p.active=true
  );
$$;
revoke all on function public.is_steel_rock_employer() from public, anon;
revoke all on function public.is_steel_rock_active() from public, anon;
grant execute on function public.is_steel_rock_employer() to authenticated;
grant execute on function public.is_steel_rock_active() to authenticated;

drop policy if exists "profiles_self_or_employer_select" on public.invoice_profiles;
create policy "profiles_self_or_employer_select"
on public.invoice_profiles for select to authenticated
using (user_id=(select auth.uid()) or (select public.is_steel_rock_employer()));

drop policy if exists "invoice_read_self_or_employer" on public.steel_rock_invoices;
create policy "invoice_read_self_or_employer"
on public.steel_rock_invoices for select to authenticated
using (
  (select public.is_steel_rock_active()) and
  (created_by=(select auth.uid()) or (select public.is_steel_rock_employer()))
);

drop policy if exists "invoice_insert_self" on public.steel_rock_invoices;
create policy "invoice_insert_self"
on public.steel_rock_invoices for insert to authenticated
with check (created_by=(select auth.uid()) and (select public.is_steel_rock_active()));

drop policy if exists "invoice_update_self_or_employer" on public.steel_rock_invoices;
create policy "invoice_update_self_or_employer"
on public.steel_rock_invoices for update to authenticated
using (
  (select public.is_steel_rock_active()) and
  (created_by=(select auth.uid()) or (select public.is_steel_rock_employer()))
)
with check (
  (select public.is_steel_rock_active()) and
  (created_by=(select auth.uid()) or (select public.is_steel_rock_employer()))
);

drop policy if exists "invoice_delete_self_or_employer" on public.steel_rock_invoices;
create policy "invoice_delete_self_or_employer"
on public.steel_rock_invoices for delete to authenticated
using (
  (select public.is_steel_rock_active()) and
  (created_by=(select auth.uid()) or (select public.is_steel_rock_employer()))
);

-- Use an administrator-owned trigger to generate a globally unique invoice
-- number and immutable source attribution for every employee submission.
create or replace function public.steel_rock_stamp_invoice()
returns trigger language plpgsql security definer set search_path=''
as $$
declare
  v_name text;
begin
  if TG_OP='INSERT' then
    NEW.created_by := auth.uid();
    select p.display_name into v_name
      from public.invoice_profiles p
      where p.user_id=NEW.created_by and p.active=true;
    if v_name is null then
      raise exception 'Employee profile is missing or inactive';
    end if;
    NEW.employee_name := v_name;
    NEW.invoice_number := lpad(nextval('public.steel_rock_invoice_numbers'::regclass)::text,5,'0');
    NEW.version := 1;
    NEW.created_at := now();
  else
    -- An edit by the employer must not change who originally submitted it.
    NEW.created_by := OLD.created_by;
    NEW.employee_name := OLD.employee_name;
    NEW.invoice_number := OLD.invoice_number;
    NEW.created_at := OLD.created_at;
    NEW.version := OLD.version+1;
  end if;

  NEW.updated_at := now();
  NEW.data := (coalesce(NEW.data,'{}'::jsonb) - 'cloudId' - 'cloudVersion' - 'cloudSyncedAt' - 'cloudSyncPending')
    || jsonb_build_object('number',NEW.invoice_number,'employeeName',NEW.employee_name);

  return NEW;
end;
$$;
revoke all on function public.steel_rock_stamp_invoice() from public,anon,authenticated;

drop trigger if exists steel_rock_stamp_invoice_trigger on public.steel_rock_invoices;
create trigger steel_rock_stamp_invoice_trigger
before insert or update on public.steel_rock_invoices
for each row execute function public.steel_rock_stamp_invoice();

-- ADD ACCOUNTS MANUALLY after creating users in Supabase Auth -> Users:
-- Insert the employer first. Never use a public self-service "become employer" action.
-- Replace BOTH example IDs and names below with the real Auth user IDs.
--
-- insert into public.invoice_profiles (user_id, display_name, role)
-- values ('YOUR-EMPLOYER-AUTH-USER-UUID', 'Employer name', 'employer');
--
-- insert into public.invoice_profiles (user_id, display_name, role)
-- values ('YOUR-EMPLOYEE-AUTH-USER-UUID', 'Employee name', 'employee');
--
-- Security checks after setup:
-- Employee must see only their invoices; employer must see all.
-- Anonymous must see no invoice rows.
-- Employee must not be able to update their role or another employee's invoice.
-- Employer edit must preserve the original employee_name and invoice_number.
