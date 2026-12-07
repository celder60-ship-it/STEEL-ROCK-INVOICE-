-- Steel Rock Employee ID / Access-Code Generator
-- Live schema already applied to project snubtbbtvrxkpqxzydva.
-- Edge Function steel-rock-staff generates actual login credentials server-side.
-- Do not store manager setup codes or employee access codes in this public repo.
create table if not exists public.steel_rock_employee_directory(
  employee_id text primary key check(employee_id ~ '^SR-[A-Z2-9]{8}$'),
  auth_user_id uuid not null unique references auth.users(id) on delete cascade,
  display_name text not null check(length(btrim(display_name)) between 1 and 100),
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists steel_rock_staff_display_idx
on public.steel_rock_employee_directory(display_name);
alter table public.steel_rock_employee_directory enable row level security;
revoke all on public.steel_rock_employee_directory from public,anon,authenticated;
grant select,insert,update,delete on public.steel_rock_employee_directory to service_role;

create table if not exists public.steel_rock_admin_secrets(
  id smallint primary key check(id=1),
  secret_sha256 text not null check(secret_sha256 ~ '^[0-9a-f]{64}$'),
  updated_at timestamptz not null default now()
);
alter table public.steel_rock_admin_secrets enable row level security;
revoke all on public.steel_rock_admin_secrets from public,anon,authenticated;
grant select,insert,update,delete on public.steel_rock_admin_secrets to service_role;

-- Initial setup: generate a secure random manager code privately, SHA-256
-- hash it and insert (id=1, secret_sha256=...). Never publish the code
-- or its hash in a client webpage or in this repository.
--
-- The function uses service-role privileges only on the trusted server.
-- Employees authenticate to Supabase Auth with generated unique internal
-- usernames. Existing invoice_profiles and invoice RLS policies enforce
-- the same per-employee identity and creator-only edits as before.
--
-- To migrate an already-used project, review and map old Auth users and
-- invoice references. The live migration safely required zero existing
-- auth users and invoices before retiring the old SMS setup.
