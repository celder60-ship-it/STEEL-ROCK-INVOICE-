-- List active staff's names inside the team invoice app.
-- No logins, employee IDs, administrator secrets or access codes are exposed.
-- All ordinary shared invoices remain protected by existing RLS.
revoke all on public.steel_rock_employee_directory from anon, authenticated;
grant select (auth_user_id, display_name)
  on public.steel_rock_employee_directory to authenticated;
alter table public.steel_rock_employee_directory enable row level security;
drop policy if exists "team_directory_labels_for_active_staff" on public.steel_rock_employee_directory;
create policy "team_directory_labels_for_active_staff"
on public.steel_rock_employee_directory
for select to authenticated
using (enabled = true and (select private.is_steel_rock_active()));
