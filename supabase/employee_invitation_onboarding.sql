-- Steel Rock team employee onboarding (applied in Supabase).
-- This migration contains no personal employee information. Invitation
-- approvals are private data, not source code.
--
-- ADMIN WORKFLOW:
--   1. Add approved address/name in private.steel_rock_employee_invites using SQL.
--   2. Supabase Auth -> Users -> Add user -> Send invitation to that address.
--   3. The user confirms email in their invitation and sets a password in
--      the invoice app (configure Auth Site URL to the app URL first).
--   4. Only then will the trusted Auth trigger activate their team profile.
-- Public self-signup is NEVER enough to grant team read access.
create table if not exists private.steel_rock_employee_invites (
  email text primary key check (email=lower(btrim(email)) and length(email) between 5 and 254),
  display_name text not null check (length(trim(display_name)) between 1 and 100),
  enabled boolean not null default true,
  claimed_user_id uuid unique references auth.users(id) on delete set null,
  claimed_at timestamptz,
  created_at timestamptz not null default now()
);
alter table private.steel_rock_employee_invites enable row level security;
revoke all on private.steel_rock_employee_invites from public,anon,authenticated;
create or replace function private.steel_rock_activate_invited_employee()
returns trigger language plpgsql security definer set search_path=''
as $$
declare
  v_name text;
begin
  if new.email is null or new.invited_at is null or new.email_confirmed_at is null then
    return new;
  end if;
  select i.display_name into v_name
  from private.steel_rock_employee_invites i
  where i.email=lower(btrim(new.email))
    and i.enabled
    and (i.claimed_user_id is null or i.claimed_user_id=new.id)
  for update;
  if not found then return new; end if;
  update private.steel_rock_employee_invites
  set claimed_user_id=new.id,claimed_at=coalesce(claimed_at,now())
  where email=lower(btrim(new.email))
    and (claimed_user_id is null or claimed_user_id=new.id);
  insert into public.invoice_profiles(user_id,display_name,role,active)
  values(new.id,v_name,'employee',true)
  on conflict(user_id) do nothing;
  return new;
end;
$$;
revoke all on function private.steel_rock_activate_invited_employee() from public,anon,authenticated;
drop trigger if exists steel_rock_activate_invited_employee_on_auth on auth.users;
create trigger steel_rock_activate_invited_employee_on_auth
after insert or update of email_confirmed_at,invited_at on auth.users
for each row execute function private.steel_rock_activate_invited_employee();

-- Example only. Never put real employee names/emails in public repository files.
-- insert into private.steel_rock_employee_invites(email,display_name,enabled)
-- values('person@example.com','Employee Name',true)
-- on conflict(email) do update
-- set display_name=excluded.display_name,enabled=true;
