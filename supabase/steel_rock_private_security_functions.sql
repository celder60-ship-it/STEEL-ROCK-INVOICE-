-- Follow-up security migration for Steel Rock Invoice.
-- The production project already has this migration applied.
-- Keep SECURITY DEFINER functions in a schema not exposed by the Data API.
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;
create or replace function private.is_steel_rock_employer()
returns boolean language sql stable security definer set search_path=''
as $$
  select exists(select 1 from public.invoice_profiles p
    where p.user_id=(select auth.uid()) and p.role='employer' and p.active=true);
$$;
create or replace function private.is_steel_rock_active()
returns boolean language sql stable security definer set search_path=''
as $$
  select exists(select 1 from public.invoice_profiles p
    where p.user_id=(select auth.uid()) and p.active=true);
$$;
revoke all on function private.is_steel_rock_employer() from public, anon;
revoke all on function private.is_steel_rock_active() from public, anon;
grant execute on function private.is_steel_rock_employer() to authenticated;
grant execute on function private.is_steel_rock_active() to authenticated;

drop policy if exists "profiles_self_or_employer_select" on public.invoice_profiles;
create policy "profiles_self_or_employer_select"
on public.invoice_profiles for select to authenticated
using (user_id=(select auth.uid()) or (select private.is_steel_rock_employer()));

drop policy if exists "invoice_read_self_or_employer" on public.steel_rock_invoices;
create policy "invoice_read_self_or_employer"
on public.steel_rock_invoices for select to authenticated
using ((select private.is_steel_rock_active()) and
 (created_by=(select auth.uid()) or (select private.is_steel_rock_employer())));

drop policy if exists "invoice_insert_self" on public.steel_rock_invoices;
create policy "invoice_insert_self"
on public.steel_rock_invoices for insert to authenticated
with check (created_by=(select auth.uid()) and (select private.is_steel_rock_active()));

drop policy if exists "invoice_update_self_or_employer" on public.steel_rock_invoices;
create policy "invoice_update_self_or_employer"
on public.steel_rock_invoices for update to authenticated
using ((select private.is_steel_rock_active()) and
 (created_by=(select auth.uid()) or (select private.is_steel_rock_employer())))
with check ((select private.is_steel_rock_active()) and
 (created_by=(select auth.uid()) or (select private.is_steel_rock_employer())));

drop policy if exists "invoice_delete_self_or_employer" on public.steel_rock_invoices;
create policy "invoice_delete_self_or_employer"
on public.steel_rock_invoices for delete to authenticated
using ((select private.is_steel_rock_active()) and
 (created_by=(select auth.uid()) or (select private.is_steel_rock_employer())));

drop function if exists public.is_steel_rock_employer();
drop function if exists public.is_steel_rock_active();
