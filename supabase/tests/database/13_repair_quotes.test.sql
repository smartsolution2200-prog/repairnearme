-- Repair quotations: shop sends a price, customer approves or declines. Run with: npm run db:test
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email) values
  ('81000000-0000-0000-0000-000000000001', 'quote-customer@test.invalid'),
  ('82000000-0000-0000-0000-000000000002', 'quote-other@test.invalid'),
  ('83000000-0000-0000-0000-000000000003', 'quote-owner@test.invalid'),
  ('84000000-0000-0000-0000-000000000004', 'quote-tech@test.invalid'),
  ('85000000-0000-0000-0000-000000000005', 'quote-owner-b@test.invalid');
insert into public.partners (id, legal_name, display_name, cvr, email, status, offers_dropoff) values
  ('8a000000-0000-0000-0000-0000000000aa', 'Quote A ApS', 'Quote Shop A', '36000001', 'qa@test.invalid', 'approved', true),
  ('8b000000-0000-0000-0000-0000000000bb', 'Quote B ApS', 'Quote Shop B', '36000002', 'qb@test.invalid', 'approved', true);
insert into public.partner_employees (partner_id, user_id, role) values
  ('8a000000-0000-0000-0000-0000000000aa', '83000000-0000-0000-0000-000000000003', 'owner'),
  ('8a000000-0000-0000-0000-0000000000aa', '84000000-0000-0000-0000-000000000004', 'technician'),
  ('8b000000-0000-0000-0000-0000000000bb', '85000000-0000-0000-0000-000000000005', 'owner');
insert into public.partner_services (partner_id, category_id, price_from_ore) values
  ('8a000000-0000-0000-0000-0000000000aa', (select id from public.service_categories where slug = 'screen-replacement'), 49900),
  ('8a000000-0000-0000-0000-0000000000aa', (select id from public.service_categories where slug = 'battery-replacement'), null);

create temp table _jobs (name text primary key, id uuid);
create temp table _q (name text primary key, id bigint);
grant all on _jobs, _q to public;

set local role authenticated;
set local request.jwt.claims = '{"sub": "81000000-0000-0000-0000-000000000001", "role": "authenticated"}';
insert into _jobs select 'onquote', job_id from public.create_repair_request(
  '8a000000-0000-0000-0000-0000000000aa', 'battery-replacement', null, null, 'Battery dies at 40 percent.',
  'dropoff', null, 'Kim Kunde', '+45 12 34 56 78');
insert into _jobs select 'listed', job_id from public.create_repair_request(
  '8a000000-0000-0000-0000-0000000000aa', 'screen-replacement', null, null, 'Screen cracked in the corner.',
  'dropoff', null, 'Kim Kunde', '+45 12 34 56 78');
insert into _jobs select 'early', job_id from public.create_repair_request(
  '8a000000-0000-0000-0000-0000000000aa', 'screen-replacement', null, null, 'Screen cracked in the middle.',
  'dropoff', null, 'Kim Kunde', '+45 12 34 56 78');

set local request.jwt.claims = '{"sub": "83000000-0000-0000-0000-000000000003", "role": "authenticated"}';
select public.set_repair_job_status(id, 'accepted') from _jobs;
select public.set_repair_job_status(id, 'device_received') from _jobs where name in ('onquote', 'listed');

select throws_ok($$select public.send_repair_quote((select id from _jobs where name = 'early'), 59900)$$,
  '22023', null, 'no price before the shop has the device');
select throws_ok($$select public.set_repair_job_status((select id from _jobs where name = 'onquote'), 'in_repair')$$,
  '22023', null, 'a "price on quote" job cannot start without an approved price');

set local request.jwt.claims = '{"sub": "84000000-0000-0000-0000-000000000004", "role": "authenticated"}';
select throws_ok($$select public.send_repair_quote((select id from _jobs where name = 'onquote'), -1)$$,
  '22023', null, 'a negative price is refused');
insert into _q select 'first', public.send_repair_quote((select id from _jobs where name = 'onquote'), 89900, 'Battery and seal');
select is((select count(*)::int from _q), 1, 'a technician sends a price');
select throws_ok($$select public.set_repair_job_status((select id from _jobs where name = 'onquote'), 'in_repair')$$,
  '22023', null, 'the repair cannot start while the price waits for the customer');
select throws_ok($$select public.answer_repair_quote((select id from _q where name = 'first'), true)$$,
  'P0002', null, 'the shop cannot approve its own price');
select throws_ok($$insert into public.repair_job_quotes (job_id, amount_ore) values ((select id from _jobs where name = 'onquote'), 1)$$,
  '42501', null, 'prices cannot be written directly');
insert into _q select 'second', public.send_repair_quote((select id from _jobs where name = 'onquote'), 79900, 'Battery only');
select results_eq($$select amount_ore, status from public.repair_job_quotes where job_id = (select id from _jobs where name = 'onquote') order by id$$,
  $$values (89900, 'withdrawn'), (79900, 'pending')$$, 'a new price replaces the open one');

set local request.jwt.claims = '{"sub": "82000000-0000-0000-0000-000000000002", "role": "authenticated"}';
select is_empty($$select 1 from public.repair_job_quotes$$, 'another customer sees no prices');
select throws_ok($$select public.answer_repair_quote((select id from _q where name = 'second'), true)$$,
  'P0002', null, 'another customer cannot approve');
set local request.jwt.claims = '{"sub": "85000000-0000-0000-0000-000000000005", "role": "authenticated"}';
select is_empty($$select 1 from public.repair_job_quotes$$, 'another shop sees no prices');
select throws_ok($$select public.send_repair_quote((select id from _jobs where name = 'onquote'), 100)$$,
  'P0002', null, 'another shop cannot send a price');

set local request.jwt.claims = '{"sub": "81000000-0000-0000-0000-000000000001", "role": "authenticated"}';
select throws_ok($$select public.answer_repair_quote((select id from _q where name = 'first'), true)$$,
  '22023', null, 'a replaced price cannot be approved');
select is(public.answer_repair_quote((select id from _q where name = 'second'), true), 'approved', 'the customer approves the price');
select is((select approved_price_ore from public.repair_jobs where id = (select id from _jobs where name = 'onquote')), 79900,
  'the approved price is on the job');
select throws_ok($$select public.answer_repair_quote((select id from _q where name = 'second'), false)$$,
  '22023', null, 'an answered price cannot be answered again');

set local request.jwt.claims = '{"sub": "84000000-0000-0000-0000-000000000004", "role": "authenticated"}';
select lives_ok($$select public.set_repair_job_status((select id from _jobs where name = 'onquote'), 'in_repair')$$,
  'with an approved price the repair starts');
select throws_ok($$select public.send_repair_quote((select id from _jobs where name = 'onquote'), 100)$$,
  '22023', null, 'no new price once the repair has started');

-- A job with a listed price may start without a price; a declined price means hand back.
insert into _q select 'decline', public.send_repair_quote((select id from _jobs where name = 'listed'), 149900, 'Frame bent too');
set local request.jwt.claims = '{"sub": "81000000-0000-0000-0000-000000000001", "role": "authenticated"}';
select is(public.answer_repair_quote((select id from _q where name = 'decline'), false), 'declined', 'the customer declines');
select is((select approved_price_ore from public.repair_jobs where id = (select id from _jobs where name = 'listed')), null::int,
  'a declined price is not on the job');
set local request.jwt.claims = '{"sub": "83000000-0000-0000-0000-000000000003", "role": "authenticated"}';
select throws_ok($$select public.set_repair_job_status((select id from _jobs where name = 'listed'), 'in_repair')$$,
  '22023', null, 'after a declined price the repair cannot start');
select lives_ok($$select public.set_repair_job_status((select id from _jobs where name = 'listed'), 'ready_for_collection', 'Not repaired')$$,
  'after a declined price the shop hands the device back');
select lives_ok($$select public.set_repair_job_status((select id from _jobs where name = 'listed'), 'completed')$$,
  'and closes the job');

set local request.jwt.claims = '{"sub": "84000000-0000-0000-0000-000000000004", "role": "authenticated"}';
select lives_ok($$select public.set_repair_job_status((select id from _jobs where name = 'early'), 'device_received')$$,
  'the third job reaches the shop');
select lives_ok($$select public.set_repair_job_status((select id from _jobs where name = 'early'), 'in_repair')$$,
  'a job with a listed price starts without a new price');

reset role;
select is((select count(*)::int from public.audit_logs where action like 'repair_job.quote_%'
  and entity_id in (select id::text from _jobs)), 5, 'prices sent and answered are in the audit log');
set local role anon;
select throws_ok($$select 1 from public.repair_job_quotes$$, '42501', null, 'visitors cannot read prices');
reset role;
select * from finish();
rollback;
