-- Repair bookings and job status. Run with: npm run db:test
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email) values
  ('71000000-0000-0000-0000-000000000001', 'job-customer@test.invalid'),
  ('72000000-0000-0000-0000-000000000002', 'job-other@test.invalid'),
  ('73000000-0000-0000-0000-000000000003', 'job-owner-a@test.invalid'),
  ('74000000-0000-0000-0000-000000000004', 'job-tech-a@test.invalid'),
  ('75000000-0000-0000-0000-000000000005', 'job-owner-b@test.invalid'),
  ('76000000-0000-0000-0000-000000000006', 'job-admin@test.invalid');
insert into public.user_roles (user_id, role_code) values ('76000000-0000-0000-0000-000000000006', 'admin');
insert into public.partners (id, legal_name, display_name, cvr, email, status, offers_dropoff, offers_pickup, offers_home_visit) values
  ('7a000000-0000-0000-0000-0000000000aa', 'Job A ApS', 'Job Shop A', '35000001', 'a@test.invalid', 'approved', true, true, false),
  ('7b000000-0000-0000-0000-0000000000bb', 'Job B ApS', 'Job Shop B', '35000002', 'b@test.invalid', 'approved', true, false, false),
  ('7c000000-0000-0000-0000-0000000000cc', 'Job C ApS', 'Job Shop C', '35000003', 'c@test.invalid', 'pending', true, false, false);
insert into public.partner_employees (partner_id, user_id, role) values
  ('7a000000-0000-0000-0000-0000000000aa', '73000000-0000-0000-0000-000000000003', 'owner'),
  ('7a000000-0000-0000-0000-0000000000aa', '74000000-0000-0000-0000-000000000004', 'technician'),
  ('7b000000-0000-0000-0000-0000000000bb', '75000000-0000-0000-0000-000000000005', 'owner');
insert into public.partner_services (partner_id, category_id, price_from_ore)
  select p, (select id from public.service_categories where slug = 'screen-replacement'), 49900
  from unnest(array['7a000000-0000-0000-0000-0000000000aa', '7b000000-0000-0000-0000-0000000000bb',
                    '7c000000-0000-0000-0000-0000000000cc']::uuid[]) p;
insert into public.partner_brands (partner_id, brand_id)
  values ('7a000000-0000-0000-0000-0000000000aa', (select id from public.brands where slug = 'apple'));

create temp table _jobs (name text primary key, id uuid, ref text);
grant all on _jobs to public;

-- Booking as the customer.
set local role authenticated;
set local request.jwt.claims = '{"sub": "71000000-0000-0000-0000-000000000001", "role": "authenticated"}';
insert into _jobs select 'one', job_id, reference from public.create_repair_request(
  '7a000000-0000-0000-0000-0000000000aa', 'screen-replacement', 'apple', 'iPhone 13', 'The screen is cracked and black.',
  'dropoff', now() + interval '1 day', 'Kim Kunde', '+45 12 34 56 78');
select matches((select ref from _jobs where name = 'one'), '^RNM-20[0-9]{2}-[0-9]{6}$', 'a booking gets a reference like RNM-2026-000123');
select results_eq(
  $$select status::text, quoted_price_ore, street from public.repair_jobs where id = (select id from _jobs where name = 'one')$$,
  $$values ('requested', 49900, null::text)$$, 'the job is requested with the shop''s from-price and no address for drop-off');
select results_eq(
  $$select status::text, actor_kind from public.repair_job_status_history where job_id = (select id from _jobs where name = 'one')$$,
  $$values ('requested', 'customer')$$, 'the tracker starts with the request');
insert into _jobs select 'two', job_id, reference from public.create_repair_request(
  '7a000000-0000-0000-0000-0000000000aa', 'screen-replacement', null, null, 'Please collect my phone, screen broken.',
  'pickup', null, 'Kim Kunde', '+45 12 34 56 78', 'Nørrebrogade 1', '2200', 'København N');
select is((select count(*)::int from _jobs), 2, 'a pickup booking with an address works');

select throws_ok($$select public.create_repair_request('7c000000-0000-0000-0000-0000000000cc', 'screen-replacement', null, null,
  'Broken screen please fix', 'dropoff', null, 'Kim', '+4512345678')$$, 'P0002', null, 'a pending shop cannot be booked');
select throws_ok($$select public.create_repair_request('7a000000-0000-0000-0000-0000000000aa', 'screen-replacement', null, null,
  'Broken screen please fix', 'home_visit', null, 'Kim', '+4512345678', 'Vej 1', '2200', 'Kbh')$$, '22023', null,
  'a service type the shop does not offer is refused');
select throws_ok($$select public.create_repair_request('7a000000-0000-0000-0000-0000000000aa', 'battery-replacement', null, null,
  'Battery drains fast now', 'dropoff', null, 'Kim', '+4512345678')$$, '22023', null, 'a repair the shop does not offer is refused');
select throws_ok($$select public.create_repair_request('7a000000-0000-0000-0000-0000000000aa', 'screen-replacement', 'samsung', null,
  'Broken screen please fix', 'dropoff', null, 'Kim', '+4512345678')$$, '22023', null, 'a brand the shop does not repair is refused');
select throws_ok($$select public.create_repair_request('7a000000-0000-0000-0000-0000000000aa', 'screen-replacement', null, null,
  'Broken screen please fix', 'pickup', null, 'Kim', '+4512345678')$$, '23514', null, 'pickup without an address is refused');
select throws_ok($$select public.create_repair_request('7a000000-0000-0000-0000-0000000000aa', 'screen-replacement', null, null,
  'Broken screen please fix', 'dropoff', now() - interval '1 hour', 'Kim', '+4512345678')$$, '22023', null, 'a time in the past is refused');
select throws_ok($$insert into public.repair_jobs (reference, customer_id, partner_id, category_id, problem_description, service_type, contact_name, contact_phone)
  values ('X', '71000000-0000-0000-0000-000000000001', '7a000000-0000-0000-0000-0000000000aa',
  (select id from public.service_categories limit 1), 'direct insert test', 'dropoff', 'Kim', '+4512345678')$$,
  '42501', null, 'jobs cannot be written directly');
select throws_ok($$update public.repair_jobs set status = 'completed'$$, '42501', null, 'jobs cannot be updated directly');

-- Who can see the job.
set local request.jwt.claims = '{"sub": "72000000-0000-0000-0000-000000000002", "role": "authenticated"}';
select is_empty($$select 1 from public.repair_jobs$$, 'another customer sees no jobs');
select throws_ok($$select public.set_repair_job_status((select id from _jobs where name = 'one'), 'cancelled')$$,
  'P0002', null, 'another customer cannot cancel the job');
set local request.jwt.claims = '{"sub": "75000000-0000-0000-0000-000000000005", "role": "authenticated"}';
select is_empty($$select 1 from public.repair_jobs$$, 'another shop sees no jobs');
select throws_ok($$select public.set_repair_job_status((select id from _jobs where name = 'one'), 'accepted')$$,
  'P0002', null, 'another shop cannot accept the job');

-- The shop works the job.
set local request.jwt.claims = '{"sub": "74000000-0000-0000-0000-000000000004", "role": "authenticated"}';
select is((select count(*)::int from public.repair_jobs), 2, 'the shop''s technician sees the shop''s jobs');
select throws_ok($$select public.set_repair_job_status((select id from _jobs where name = 'one'), 'accepted')$$,
  '42501', null, 'a technician cannot accept a job');
set local request.jwt.claims = '{"sub": "73000000-0000-0000-0000-000000000003", "role": "authenticated"}';
select is(public.set_repair_job_status((select id from _jobs where name = 'one'), 'accepted')::text, 'accepted', 'the owner accepts');
select throws_ok($$select public.set_repair_job_status((select id from _jobs where name = 'one'), 'completed')$$,
  '22023', null, 'steps cannot be skipped');
set local request.jwt.claims = '{"sub": "74000000-0000-0000-0000-000000000004", "role": "authenticated"}';
select lives_ok($$select public.set_repair_job_status((select id from _jobs where name = 'one'), 'device_received')$$,
  'the technician marks the device received');
set local request.jwt.claims = '{"sub": "71000000-0000-0000-0000-000000000001", "role": "authenticated"}';
select throws_ok($$select public.set_repair_job_status((select id from _jobs where name = 'one'), 'cancelled')$$,
  '22023', null, 'the customer cannot cancel after handing in the device');
select results_eq(
  $$select status::text from public.repair_job_status_history where job_id = (select id from _jobs where name = 'one') order by id$$,
  $$values ('requested'), ('accepted'), ('device_received')$$, 'the customer sees every step');
select lives_ok($$select public.set_repair_job_status((select id from _jobs where name = 'two'), 'cancelled')$$,
  'the customer cancels a requested job');

-- Rejection and reassignment by an admin.
set local request.jwt.claims = '{"sub": "71000000-0000-0000-0000-000000000001", "role": "authenticated"}';
insert into _jobs select 'three', job_id, reference from public.create_repair_request(
  '7a000000-0000-0000-0000-0000000000aa', 'screen-replacement', null, null, 'Screen flickers when warm.',
  'dropoff', null, 'Kim Kunde', '+45 12 34 56 78');
set local request.jwt.claims = '{"sub": "73000000-0000-0000-0000-000000000003", "role": "authenticated"}';
select lives_ok($$select public.set_repair_job_status((select id from _jobs where name = 'three'), 'rejected', 'No parts in stock')$$,
  'the owner rejects with a reason');
select throws_ok($$select public.reassign_repair_job((select id from _jobs where name = 'three'), '7b000000-0000-0000-0000-0000000000bb')$$,
  '42501', null, 'a shop cannot reassign');
set local request.jwt.claims = '{"sub": "76000000-0000-0000-0000-000000000006", "role": "authenticated"}';
select throws_ok($$select public.reassign_repair_job((select id from _jobs where name = 'one'), '7b000000-0000-0000-0000-0000000000bb')$$,
  '22023', null, 'an accepted job is never reassigned');
select throws_ok($$select public.reassign_repair_job((select id from _jobs where name = 'three'), '7c000000-0000-0000-0000-0000000000cc')$$,
  '22023', null, 'a job cannot go to a shop that is not approved');
select lives_ok($$select public.reassign_repair_job((select id from _jobs where name = 'three'), '7b000000-0000-0000-0000-0000000000bb')$$,
  'the admin reassigns a rejected job');
set local request.jwt.claims = '{"sub": "75000000-0000-0000-0000-000000000005", "role": "authenticated"}';
select results_eq($$select status::text from public.repair_jobs$$, $$values ('requested')$$, 'the new shop sees it as a new request');
set local request.jwt.claims = '{"sub": "73000000-0000-0000-0000-000000000003", "role": "authenticated"}';
select is((select count(*)::int from public.repair_jobs where id = (select id from _jobs where name = 'three')), 0,
  'the first shop no longer sees the reassigned job');
set local request.jwt.claims = '{"sub": "76000000-0000-0000-0000-000000000006", "role": "authenticated"}';
select lives_ok($$select public.set_repair_job_status((select id from _jobs where name = 'three'), 'cancelled', 'Customer asked by phone')$$,
  'an admin can cancel');
reset role;
select is((select count(*)::int from public.audit_logs where entity_type = 'repair_job'
  and entity_id in (select id::text from _jobs)), 9, 'every booking and change is in the audit log');

set local role anon;
select throws_ok($$select 1 from public.repair_jobs$$, '42501', null, 'visitors cannot read jobs');
reset role;
select * from finish();
rollback;
