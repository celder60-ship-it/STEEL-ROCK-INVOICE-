-- Steel Rock Invoice: phone-number-only, SMS OTP onboarding.
-- Apply after the base private.is_steel_rock_active() and invoice_profiles setup.
-- No real employee numbers are stored in this public source file.
create table if not exists private.steel_rock_phone_allowlist (
  phone text primary key check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  display_name text not null check(length(btrim(display_name)) between 1 and 100),
  active boolean not null default true,
  claimed_user_id uuid unique references auth.users(id) on delete set null,
  verified_at timestamptz,
  created_at timestamptz not null default now()
);
alter table private.steel_rock_phone_allowlist enable row level security;
revoke all on private.steel_rock_phone_allowlist from public, anon, authenticated;

create or replace function private.activate_steel_rock_phone_employee()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_name text;
begin
  if new.phone is null or new.phone_confirmed_at is null then return new; end if;
  select x.display_name into v_name
  from private.steel_rock_phone_allowlist x
  where x.phone=new.phone and x.active=true
    and (x.claimed_user_id is null or x.claimed_user_id=new.id)
  for update;
  if not found then return new; end if;
  update private.steel_rock_phone_allowlist
  set claimed_user_id=new.id,verified_at=coalesce(verified_at,now())
  where phone=new.phone and (claimed_user_id is null or claimed_user_id=new.id);
  insert into public.invoice_profiles(user_id,display_name,role,active)
  values(new.id,v_name,'employee',true)
  on conflict(user_id) do update set
    display_name=excluded.display_name,active=true;
  return new;
end;
$$;
revoke all on function private.activate_steel_rock_phone_employee() from public,anon,authenticated;
drop trigger if exists steel_rock_activate_invited_employee_on_auth on auth.users;
drop trigger if exists steel_rock_activate_phone_employee_on_auth on auth.users;
create trigger steel_rock_activate_phone_employee_on_auth
after insert or update of phone_confirmed_at on auth.users
for each row execute function private.activate_steel_rock_phone_employee();

-- To approve a real employee, enter their actual phone and display name in the
-- *private* table through SQL editor; never expose them in GitHub code:
--
-- insert into private.steel_rock_phone_allowlist(phone,display_name)
-- values('+15551234567','Employee Full Name')
-- on conflict(phone) do update set
--   display_name=excluded.display_name,active=true;
--
-- Do not use test phone numbers for production staff. The phone must be able
-- to receive Supabase SMS authentication codes. Auth -> Providers -> Phone must
-- be enabled and an SMS provider (Twilio/etc.) configured separately.
-- The frontend only holds a PUBLIC publishable key; it cannot send real SMS
-- until the provider is enabled in the Supabase project settings.
