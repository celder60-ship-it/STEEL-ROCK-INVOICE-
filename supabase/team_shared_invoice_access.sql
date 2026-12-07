-- Applied to live Steel Rock Invoice project on 2026-12-07.
-- Every active, authenticated Steel Rock staff member can view all shared
-- invoices; only the original creator can update or delete one.
-- Employer-specific privileged access is not used.
-- Prerequisite: invoice_profiles, steel_rock_invoices,
-- and private.is_steel_rock_active() from the initial schema.
drop policy if exists "profiles_self_or_employer_select" on public.invoice_profiles;
create policy "profiles_self_only" on public.invoice_profiles
  for select to authenticated using (user_id=(select auth.uid()));

drop policy if exists "invoice_read_self_or_employer" on public.steel_rock_invoices;
create policy "invoice_read_active_team" on public.steel_rock_invoices
  for select to authenticated using ((select private.is_steel_rock_active()));

drop policy if exists "invoice_update_self_or_employer" on public.steel_rock_invoices;
create policy "invoice_update_own" on public.steel_rock_invoices
  for update to authenticated
  using ((select private.is_steel_rock_active()) and created_by=(select auth.uid()))
  with check ((select private.is_steel_rock_active()) and created_by=(select auth.uid()));

drop policy if exists "invoice_delete_self_or_employer" on public.steel_rock_invoices;
create policy "invoice_delete_own" on public.steel_rock_invoices
  for delete to authenticated
  using ((select private.is_steel_rock_active()) and created_by=(select auth.uid()));
-- INSERT policy already requires the active user's own account.
-- Never grant anon access or profile creation to untrusted clients.
