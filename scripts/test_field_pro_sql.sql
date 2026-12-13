-- Isolated PostgreSQL test environment, NOT a live customer project.
create role anon nologin;
create role authenticated nologin;
create schema auth;
create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
grant usage on schema auth to authenticated,anon;
grant execute on function auth.uid() to authenticated,anon;
\i web/field-pro/schema.sql
insert into public.fip_company(singleton,business) values(true,'{"name":"Independent Test Company","address":"100 Test Street","tax":"123456789RT0001","gstRate":13,"logo":""}');
insert into fip_private.invites(email,display_name,is_owner,role,ticket_start) values('owner@example.com','QA Owner',true,'employer',500);
insert into auth.users values
 ('11111111-1111-4111-8111-111111111111','owner@example.com',now()),
 ('22222222-2222-4222-8222-222222222222','staff@example.com',now()),
 ('33333333-3333-4333-8333-333333333333','stranger@example.com',now()),
 ('44444444-4444-4444-8444-444444444444','unverified@example.com',null),
 ('55555555-5555-4555-8555-555555555555','second@example.com',now());
set role anon;
do $check$ begin
 if public.fip_installation_identity() is distinct from '{"product":"field-invoice-pro","schema_version":2}'::jsonb then raise exception 'Wrong installation identity';end if;
 begin perform count(*) from public.fip_company;raise exception 'Anonymous read company';exception when insufficient_privilege then null;end;
end $check$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
select public.fip_activate();
select public.fip_invite_employee('staff@example.com','QA Staff');
select public.fip_invite_employee('unverified@example.com','Unverified');
select public.fip_invite_employee('second@example.com','Second Staff');
insert into public.fip_invoices(data) values('{"id":"owner-invoice","number":"00001","business":{"name":"forged"},"gst":0,"rows":[{"qty":"2","price":"100"}]}');
do $$begin
 if (select count(*) from public.fip_profiles where is_owner)<>1 then raise exception 'Owner activation failed';end if;
 if not exists(select 1 from public.fip_invoices where invoice_number='00500' and data->'business'->>'name'='Independent Test Company' and data->>'gst'='13') then raise exception 'Owner numbering/branding/tax failed';end if;
end$$;
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',false);
select public.fip_activate();
do $$begin
 if (select count(*) from public.fip_invoices)<>0 then raise exception 'Employee read another employee invoice';end if;
 begin perform public.fip_invite_employee('hacker@example.com','Unauthorized');raise exception 'Employee invited staff';exception when others then if sqlerrm='Employee invited staff' then raise;end if;end;
end$$;
insert into public.fip_invoices(data) values('{"id":"staff-invoice","rows":[{"qty":"1","price":"100"}]}');
do $$begin
 if not exists(select 1 from public.fip_invoices where invoice_number='10000') then raise exception 'Employee independent numbering failed';end if;
 if (select count(*) from public.fip_invoices)<>1 then raise exception 'Employee invoice isolation failed';end if;
end$$;
select set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
do $$begin
 begin perform public.fip_activate();raise exception 'Uninvited account activated';exception when others then if sqlerrm='Uninvited account activated' then raise;end if;end;
 if (select count(*) from public.fip_invoices)<>0 or (select count(*) from public.fip_company)<>0 then raise exception 'Uninvited account read company data';end if;
end$$;
select set_config('request.jwt.claim.sub','44444444-4444-4444-8444-444444444444',false);
do $$begin
 begin perform public.fip_activate();raise exception 'Unverified account activated';exception when others then if sqlerrm='Unverified account activated' then raise;end if;end;
end$$;
select set_config('request.jwt.claim.sub','55555555-5555-4555-8555-555555555555',false);
select public.fip_activate();
insert into public.fip_invoices(data) values('{"id":"second-invoice","rows":[]}');
do $$begin
 if (select invoice_number from public.fip_invoices) <> '30000' then raise exception 'Second employee start wrong';end if;
end$$;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
do $$begin
 if (select count(*) from public.fip_invoices)<>3 then raise exception 'Admin missing team invoices';end if;
end$$;
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',false);
select public.fip_request_account_deletion();
do $check$ begin
 begin perform public.fip_deletion_requests();raise exception 'Employee read private deletion requests';exception when others then if sqlerrm='Employee read private deletion requests' then raise;end if;end;
end $check$;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
do $check$ begin if (select count(*) from public.fip_deletion_requests())<>1 then raise exception 'Owner did not receive deletion request';end if;end $check$;
select public.fip_set_member('staff@example.com',false);
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',false);
do $$begin
 if (select count(*) from public.fip_invoices)<>0 or (select count(*) from public.fip_company)<>0 then raise exception 'Disabled member read company';end if;
 begin insert into public.fip_invoices(data) values('{"id":"blocked","rows":[]}');raise exception 'Disabled member wrote invoice';exception when others then if sqlerrm='Disabled member wrote invoice' then raise;end if;end;
end$$;
reset role;
select 'PASS: owner invitation, verified email, invoice numbering, company branding/tax, employee RLS, admin totals visibility, disable access' as result;
