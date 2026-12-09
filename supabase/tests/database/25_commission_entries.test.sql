-- Commission on completed repairs: recorded once, read by the right people. Run with: npm run db:test
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

-- Start from no rules (a live project may already have some).
update public.commission_rules set active = false where active;

insert into auth.users (id, email) values
  ('e1000000-0000-0000-0000-000000000001', 'ce-admin@test.invalid'),
  ('e2000000-0000-0000-0000-000000000002', 'ce-shop-a@test.invalid'),
  ('e3000000-0000-0000-0000-000000000003', 'ce-shop-b@test.invalid'),
  ('e4000000-0000-0000-0000-000000000004', 'ce-tech-a@test.invalid'),
  ('e5000000-0000-0000-0000-000000000005', 'ce-customer@test.invalid');
insert into public.user_roles (user_id, role_code) values ('e1000000-0000-0000-0000-000000000001', 'admin');
insert into public.partners (id, legal_name, display_name, cvr, email, status) values
  ('ea000000-0000-0000-0000-0000000000aa', 'CE Shop A ApS', 'CE Shop A', '39100001', 'ce-a@test.invalid', 'approved'),
  ('eb000000-0000-0000-0000-0000000000bb', 'CE Shop B ApS', 'CE Shop B', '39100002', 'ce-b@test.invalid', 'approved');
insert into public.partner_employees (partner_id, user_id, role) values
  ('ea000000-0000-0000-0000-0000000000aa', 'e2000000-0000-0000-0000-000000000002', 'owner'),
  ('eb000000-0000-0000-0000-0000000000bb', 'e3000000-0000-0000-0000-000000000003', 'owner'),
  ('ea000000-0000-0000-0000-0000000000aa', 'e4000000-0000-0000-0000-000000000004', 'technician');
insert into public.commission_rules (kind, percent_bp) values ('percent', 1000);

insert into public.repair_jobs (id, reference, customer_id, partner_id, category_id, problem_description, service_type,
                                contact_name, contact_phone, quoted_price_ore, approved_price_ore, status) values
  ('ec000000-0000-0000-0000-000000000001', 'CE-TEST-1', 'e5000000-0000-0000-0000-000000000005', 'ea000000-0000-0000-0000-0000000000aa',
   (select id from public.service_categories where slug = 'screen-replacement'), 'Cracked screen glass', 'dropoff',
   'Test', '12345678', 99900, 129900, 'ready_for_collection'),
  ('ec000000-0000-0000-0000-000000000002', 'CE-TEST-2', 'e5000000-0000-0000-0000-000000000005', 'ea000000-0000-0000-0000-0000000000aa',
   (select id from public.service_categories where slug = 'screen-replacement'), 'Cracked screen glass', 'dropoff',
   'Test', '12345678', null, null, 'ready_for_collection'),
  ('ec000000-0000-0000-0000-000000000003', 'CE-TEST-3', 'e5000000-0000-0000-0000-000000000005', 'eb000000-0000-0000-0000-0000000000bb',
   (select id from public.service_categories where slug = 'screen-replacement'), 'Cracked screen glass', 'dropoff',
   'Test', '12345678', 50000, null, 'ready_for_collection');

select is((select count(*)::int from public.commission_entries where job_id::text like 'ec000000%'), 0, 'nothing is recorded before completion');
update public.repair_jobs set status = 'completed' where id::text like 'ec000000%';
select results_eq($$select base_ore, percent_bp, commission_ore from public.commission_entries where job_id = 'ec000000-0000-0000-0000-000000000001'$$,
  $$values (129900, 1000, 12990)$$, '10 % of the approved price is recorded');
select results_eq($$select base_ore, commission_ore from public.commission_entries where job_id = 'ec000000-0000-0000-0000-000000000003'$$,
  $$values (50000, 5000)$$, 'without an approved price the listed price is used');
select results_eq($$select base_ore, commission_ore from public.commission_entries where job_id = 'ec000000-0000-0000-0000-000000000002'$$,
  $$values (null::integer, null::integer)$$, 'a job without a price is kept, with no amount');
update public.commission_rules set percent_bp = 2000 where kind = 'percent' and percent_bp = 1000 and active;
update public.repair_jobs set status = 'ready_for_collection' where id = 'ec000000-0000-0000-0000-000000000001';
update public.repair_jobs set status = 'completed' where id = 'ec000000-0000-0000-0000-000000000001';
select results_eq($$select count(*)::int, max(commission_ore) from public.commission_entries where job_id = 'ec000000-0000-0000-0000-000000000001'$$,
  $$values (1, 12990)$$, 'a rule change does not alter or repeat a recorded entry');

set local role authenticated;
set local request.jwt.claims = '{"sub": "e2000000-0000-0000-0000-000000000002", "role": "authenticated"}';
select is((select count(*)::int from public.commission_entries), 2, 'a shop owner sees its own entries only');
select throws_ok($$select public.mark_commission_month('ea000000-0000-0000-0000-0000000000aa', current_date, 'paid', true)$$,
  '42501', null, 'a shop cannot mark its commission as paid');
select throws_ok($$insert into public.commission_entries (job_id, partner_id, category_id, completed_on)
  values ('ec000000-0000-0000-0000-000000000002', 'ea000000-0000-0000-0000-0000000000aa', (select category_id from public.commission_entries limit 1), current_date)$$,
  '42501', null, 'no direct writes');
set local request.jwt.claims = '{"sub": "e4000000-0000-0000-0000-000000000004", "role": "authenticated"}';
select is_empty($$select 1 from public.commission_entries$$, 'a technician sees no commission');
set local request.jwt.claims = '{"sub": "e5000000-0000-0000-0000-000000000005", "role": "authenticated"}';
select is_empty($$select 1 from public.commission_entries$$, 'a customer sees no commission');

set local request.jwt.claims = '{"sub": "e1000000-0000-0000-0000-000000000001", "role": "authenticated"}';
select is(public.mark_commission_month('ea000000-0000-0000-0000-0000000000aa', (now() at time zone 'Europe/Copenhagen')::date, 'invoiced', true), 2,
  'the admin marks shop A''s month as invoiced');
select results_eq($$select count(*)::int from public.commission_entries where invoiced_at is not null and paid_at is null and job_id::text like 'ec000000%'$$,
  $$values (2)$$, 'only shop A''s entries are invoiced');
select lives_ok($$select public.mark_commission_month('ea000000-0000-0000-0000-0000000000aa', (now() at time zone 'Europe/Copenhagen')::date, 'paid', true)$$,
  'the admin marks it as paid');
select lives_ok($$select public.mark_commission_month('ea000000-0000-0000-0000-0000000000aa', (now() at time zone 'Europe/Copenhagen')::date, 'invoiced', false)$$,
  'and can undo it');
select is_empty($$select 1 from public.commission_entries where (invoiced_at is not null or paid_at is not null) and job_id::text like 'ec000000%'$$,
  'undoing the invoice also clears paid');
select is((select count(*)::int from public.audit_logs where action like 'commission.month_%' and entity_id = 'ea000000-0000-0000-0000-0000000000aa'), 3,
  'each mark is audit logged');

select * from finish();
rollback;
