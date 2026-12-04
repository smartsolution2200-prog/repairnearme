-- Admin dashboard numbers. Run with: npm run db:test
-- Works on a database that already has data: it compares the numbers before
-- and after adding its own bookings.
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email) values
  ('b1000000-0000-0000-0000-000000000001', 'stats-customer@test.invalid'),
  ('b3000000-0000-0000-0000-000000000003', 'stats-owner@test.invalid'),
  ('b6000000-0000-0000-0000-000000000006', 'stats-admin@test.invalid');
insert into public.user_roles (user_id, role_code) values ('b6000000-0000-0000-0000-000000000006', 'admin');

create temp table _jobs (name text primary key, id uuid);
grant all on _jobs to public;

set local role authenticated;
set local request.jwt.claims = '{"sub": "b6000000-0000-0000-0000-000000000006", "role": "authenticated"}';
create temp table _before as select * from public.admin_dashboard_stats();
reset role;

insert into public.partners (id, legal_name, display_name, cvr, email, status, offers_dropoff) values
  ('ba000000-0000-0000-0000-0000000000aa', 'Stats A ApS', 'Stats Shop A', '39000001', 'sa@test.invalid', 'approved', true),
  ('bb000000-0000-0000-0000-0000000000bb', 'Stats B ApS', 'Stats Shop B', '39000002', 'sb@test.invalid', 'pending', true);
insert into public.partner_employees (partner_id, user_id, role) values
  ('ba000000-0000-0000-0000-0000000000aa', 'b3000000-0000-0000-0000-000000000003', 'owner');
insert into public.partner_services (partner_id, category_id, price_from_ore) values
  ('ba000000-0000-0000-0000-0000000000aa', (select id from public.service_categories where slug = 'screen-replacement'), 50000);

set local role authenticated;
set local request.jwt.claims = '{"sub": "b1000000-0000-0000-0000-000000000001", "role": "authenticated"}';
insert into _jobs select 'done', job_id from public.create_repair_request(
  'ba000000-0000-0000-0000-0000000000aa', 'screen-replacement', null, null, 'Screen cracked in the corner.',
  'dropoff', null, 'Kim Kunde', '+45 12 34 56 78');
insert into _jobs select 'waiting', job_id from public.create_repair_request(
  'ba000000-0000-0000-0000-0000000000aa', 'screen-replacement', null, null, 'Screen cracked in the middle.',
  'dropoff', null, 'Kim Kunde', '+45 12 34 56 78');
insert into _jobs select 'cancelled', job_id from public.create_repair_request(
  'ba000000-0000-0000-0000-0000000000aa', 'screen-replacement', null, null, 'Screen cracked at the top.',
  'dropoff', null, 'Kim Kunde', '+45 12 34 56 78');
select public.set_repair_job_status((select id from _jobs where name = 'cancelled'), 'cancelled');

select throws_ok($$select * from public.admin_dashboard_stats()$$, '42501', null, 'a customer cannot see the numbers');
set local request.jwt.claims = '{"sub": "b3000000-0000-0000-0000-000000000003", "role": "authenticated"}';
select throws_ok($$select * from public.admin_dashboard_stats()$$, '42501', null, 'a shop cannot see the numbers');
select public.set_repair_job_status((select id from _jobs where name = 'done'), s)
  from unnest(array['accepted', 'device_received', 'in_repair', 'repair_completed', 'ready_for_collection', 'completed']::public.repair_job_status[]) s;

set local request.jwt.claims = '{"sub": "b1000000-0000-0000-0000-000000000001", "role": "authenticated"}';
select public.submit_partner_review((select id from _jobs where name = 'done'), 4);

set local request.jwt.claims = '{"sub": "b6000000-0000-0000-0000-000000000006", "role": "authenticated"}';
create temp table _after as select * from public.admin_dashboard_stats();
select results_eq(
  $$select a.accounts - b.accounts, a.customers_with_bookings - b.customers_with_bookings,
           a.partners_approved - b.partners_approved, a.partners_pending - b.partners_pending,
           a.partners_active_30d - b.partners_active_30d
      from _after a, _before b$$,
  $$values (0, 1, 1, 1, 1)$$, 'accounts and shops are counted');
select results_eq(
  $$select a.jobs_total - b.jobs_total, a.jobs_open - b.jobs_open, a.jobs_awaiting_provider - b.jobs_awaiting_provider,
           a.jobs_completed - b.jobs_completed, a.jobs_cancelled - b.jobs_cancelled, a.reviews_total - b.reviews_total
      from _after a, _before b$$,
  $$values (3, 1, 1, 1, 1, 1)$$, 'bookings are counted by outcome');
select ok((select avg_completed_price_ore is not null and avg_completion_hours is not null and avg_rating between 1 and 5 from _after),
  'averages are filled in once a repair is completed and reviewed');

set local role anon;
select throws_ok($$select * from public.admin_dashboard_stats()$$, '42501', null, 'visitors cannot call it');
reset role;
select * from finish();
rollback;
