-- Repair task board: customer posts, admin approves, shops offer, customer picks. Run with: npm run db:test
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email) values
  ('a1000000-0000-0000-0000-000000000001', 'tk-admin@test.invalid'),
  ('a2000000-0000-0000-0000-000000000002', 'tk-shop-a@test.invalid'),
  ('a3000000-0000-0000-0000-000000000003', 'tk-shop-b@test.invalid'),
  ('a4000000-0000-0000-0000-000000000004', 'tk-tech-a@test.invalid'),
  ('a5000000-0000-0000-0000-000000000005', 'tk-customer@test.invalid'),
  ('a6000000-0000-0000-0000-000000000006', 'tk-other@test.invalid'),
  ('a7000000-0000-0000-0000-000000000007', 'tk-pending-shop@test.invalid');
insert into public.user_roles (user_id, role_code) values ('a1000000-0000-0000-0000-000000000001', 'admin');
insert into public.partners (id, legal_name, display_name, cvr, email, status) values
  ('aa000000-0000-0000-0000-0000000000aa', 'TK A ApS', 'TK A', '39400001', 'tka@test.invalid', 'approved'),
  ('ab000000-0000-0000-0000-0000000000bb', 'TK B ApS', 'TK B', '39400002', 'tkb@test.invalid', 'approved'),
  ('ac000000-0000-0000-0000-0000000000cc', 'TK C ApS', 'TK C', '39400003', 'tkc@test.invalid', 'pending');
insert into public.partner_employees (partner_id, user_id, role) values
  ('aa000000-0000-0000-0000-0000000000aa', 'a2000000-0000-0000-0000-000000000002', 'owner'),
  ('ab000000-0000-0000-0000-0000000000bb', 'a3000000-0000-0000-0000-000000000003', 'owner'),
  ('aa000000-0000-0000-0000-0000000000aa', 'a4000000-0000-0000-0000-000000000004', 'technician'),
  ('ac000000-0000-0000-0000-0000000000cc', 'a7000000-0000-0000-0000-000000000007', 'owner');

-- Requests reach only professionals that offer the repair (matching is tested in 37).
update public.partners set offers_dropoff = true where cvr in ('39400001', '39400002', '39400003');
insert into public.partner_services (partner_id, category_id)
select p.id, c.id from public.partners p, public.service_categories c
 where p.cvr in ('39400001', '39400002', '39400003') and c.slug = 'screen-replacement';

create temp table ids (k text primary key, v text);
grant all on ids to authenticated, anon;

-- Customer posts a task.
set local role anon;
set local request.jwt.claims = '{}';
select throws_ok($$select public.create_repair_task('screen-replacement', null, 'iPhone 13', 'The screen is cracked and touch fails', 80000, '2200')$$,
  '42501', null, 'visitors cannot post tasks');

set local role authenticated;
set local request.jwt.claims = '{"sub": "a5000000-0000-0000-0000-000000000005", "role": "authenticated"}';
select throws_ok($$select public.create_repair_task('no-such-repair', null, 'iPhone 13', 'The screen is cracked and touch fails', 80000, '2200')$$,
  '22023', null, 'an unknown repair is refused');
insert into ids select 't1', public.create_repair_task('screen-replacement', null, 'iPhone 13', 'The screen is cracked and touch fails', 80000, '2200')::text;
insert into ids select 't2', public.create_repair_task('screen-replacement', null, 'Galaxy S21', 'The screen is black after a drop on the floor', null, null)::text;
select is((select status from public.repair_tasks where id = (select v::uuid from ids where k = 't1')), 'pending_review', 'a new task waits for review');
select lives_ok(format($$select public.set_repair_task_photos(%L, array[%L])$$, (select v from ids where k = 't1'),
  'tasks/' || (select v from ids where k = 't1') || '/p1-abc.jpg'), 'the customer records a photo');
select throws_ok(format($$select public.set_repair_task_photos(%L, array['tasks/00000000-0000-0000-0000-000000000000/x.jpg'])$$, (select v from ids where k = 't1')),
  '22023', null, 'a photo path of another task is refused');

-- Shops see nothing before review.
set local request.jwt.claims = '{"sub": "a2000000-0000-0000-0000-000000000002", "role": "authenticated"}';
select is((select count(*)::int from public.repair_tasks), 0, 'shops do not see tasks waiting for review');
select throws_ok(format($$select public.send_task_offer(%L, 'aa000000-0000-0000-0000-0000000000aa', 70000)$$, (select v from ids where k = 't1')),
  '22023', null, 'no offer before the admin approves');

-- Only admins review.
select throws_ok(format($$select public.review_repair_task(%L, true)$$, (select v from ids where k = 't1')), '42501', null, 'shops cannot approve tasks');
set local request.jwt.claims = '{"sub": "a1000000-0000-0000-0000-000000000001", "role": "authenticated"}';
select is(public.review_repair_task((select v::uuid from ids where k = 't1'), true), 'open', 'the admin approves the task');
select is(public.review_repair_task((select v::uuid from ids where k = 't2'), false, 'Not a repair'), 'rejected', 'the admin rejects another');
select ok((select open_until > now() + interval '13 days' from public.repair_tasks where id = (select v::uuid from ids where k = 't1')), 'an approved task is open for 14 days');

-- Shops: approved members see open tasks, others do not.
set local request.jwt.claims = '{"sub": "a2000000-0000-0000-0000-000000000002", "role": "authenticated"}';
select is((select count(*)::int from public.repair_tasks), 1, 'an approved shop sees the open task only');
set local request.jwt.claims = '{"sub": "a7000000-0000-0000-0000-000000000007", "role": "authenticated"}';
select is((select count(*)::int from public.repair_tasks), 0, 'a shop still waiting for approval sees no tasks');
select throws_ok(format($$select public.send_task_offer(%L, 'ac000000-0000-0000-0000-0000000000cc', 70000)$$, (select v from ids where k = 't1')),
  '22023', null, 'a shop that is not approved cannot offer');
set local request.jwt.claims = '{"sub": "a6000000-0000-0000-0000-000000000006", "role": "authenticated"}';
select is((select count(*)::int from public.repair_tasks), 0, 'another customer sees no tasks');

-- Offers.
set local request.jwt.claims = '{"sub": "a4000000-0000-0000-0000-000000000004", "role": "authenticated"}';
select throws_ok(format($$select public.send_task_offer(%L, 'aa000000-0000-0000-0000-0000000000aa', 70000)$$, (select v from ids where k = 't1')),
  '42501', null, 'a technician cannot send offers');
set local request.jwt.claims = '{"sub": "a2000000-0000-0000-0000-000000000002", "role": "authenticated"}';
select throws_ok(format($$select public.send_task_offer(%L, 'ab000000-0000-0000-0000-0000000000bb', 70000)$$, (select v from ids where k = 't1')),
  '42501', null, 'a shop cannot offer in another shop''s name');
insert into ids select 'oa1', public.send_task_offer((select v::uuid from ids where k = 't1'), 'aa000000-0000-0000-0000-0000000000aa', 80000)::text;
insert into ids select 'oa2', public.send_task_offer((select v::uuid from ids where k = 't1'), 'aa000000-0000-0000-0000-0000000000aa', 75000, 'Original screen, 1 hour')::text;
select is((select status from public.repair_task_offers where id = (select v::bigint from ids where k = 'oa1')), 'withdrawn', 'a new offer replaces the shop''s old one');
set local request.jwt.claims = '{"sub": "a3000000-0000-0000-0000-000000000003", "role": "authenticated"}';
insert into ids select 'ob', public.send_task_offer((select v::uuid from ids where k = 't1'), 'ab000000-0000-0000-0000-0000000000bb', 90000, 'Same day')::text;
select is((select count(*)::int from public.repair_task_offers), 1, 'a shop sees only its own offers');

-- The customer sees both live offers and picks one.
set local request.jwt.claims = '{"sub": "a6000000-0000-0000-0000-000000000006", "role": "authenticated"}';
select is((select count(*)::int from public.repair_task_offers), 0, 'another customer sees no offers');
select throws_ok(format($$select * from public.accept_task_offer(%s, 'X', '12345678')$$, (select v from ids where k = 'oa2')),
  'P0002', null, 'another customer cannot pick an offer');
set local request.jwt.claims = '{"sub": "a5000000-0000-0000-0000-000000000005", "role": "authenticated"}';
select is((select count(*)::int from public.repair_task_offers where status = 'pending'), 2, 'the customer sees the live offers');
select throws_ok(format($$select * from public.accept_task_offer(%s, 'Test', '12345678')$$, (select v from ids where k = 'oa1')),
  '22023', null, 'a replaced offer cannot be picked');
select throws_ok(format($$select * from public.accept_task_offer(%s, '', '12345678')$$, (select v from ids where k = 'oa2')),
  '22023', null, 'a name is needed');
insert into ids select 'job', job_id::text from public.accept_task_offer((select v::bigint from ids where k = 'oa2'), 'Test Customer', '12345678');
select results_eq(
  format($$select status::text, partner_id, approved_price_ore, quoted_price_ore, service_type::text from public.repair_jobs where id = %L$$, (select v from ids where k = 'job')),
  $$values ('accepted', 'aa000000-0000-0000-0000-0000000000aa'::uuid, 75000, 75000, 'dropoff')$$,
  'the picked offer becomes an accepted booking at the offered price');
select is((select status from public.repair_job_quotes where job_id = (select v::uuid from ids where k = 'job')), 'approved', 'the price is recorded as approved');
select results_eq(
  format($$select status, job_id::text from public.repair_tasks where id = %L$$, (select v from ids where k = 't1')),
  format($$values ('assigned', %L)$$, (select v from ids where k = 'job')),
  'the task is assigned to the booking');
select is((select status from public.repair_task_offers where id = (select v::bigint from ids where k = 'ob')), 'declined', 'other offers are declined');
select throws_ok(format($$select * from public.accept_task_offer(%s, 'Test', '12345678')$$, (select v from ids where k = 'ob')),
  '22023', null, 'a second offer cannot be picked');
select throws_ok(format($$select public.cancel_repair_task(%L)$$, (select v from ids where k = 't1')),
  'P0002', null, 'an assigned task cannot be cancelled');

-- The shop sees the booking; the other shop still sees the task it offered on, not the booking.
set local request.jwt.claims = '{"sub": "a2000000-0000-0000-0000-000000000002", "role": "authenticated"}';
select is((select count(*)::int from public.repair_jobs where id = (select v::uuid from ids where k = 'job')), 1, 'the picked shop sees the booking');
set local request.jwt.claims = '{"sub": "a3000000-0000-0000-0000-000000000003", "role": "authenticated"}';
select is((select count(*)::int from public.repair_jobs where id = (select v::uuid from ids where k = 'job')), 0, 'the other shop does not see the booking');
select is((select count(*)::int from public.repair_tasks), 1, 'the other shop still sees the task it offered on');

-- No direct writes.
select throws_ok($$update public.repair_tasks set status = 'open'$$, '42501', null, 'no direct updates on tasks');
select throws_ok($$insert into public.repair_task_offers (task_id, partner_id, amount_ore) values (gen_random_uuid(), 'ab000000-0000-0000-0000-0000000000bb', 100)$$,
  '42501', null, 'no direct inserts on offers');

-- Photos: only the customer, only while waiting for review.
set local request.jwt.claims = '{"sub": "a5000000-0000-0000-0000-000000000005", "role": "authenticated"}';
insert into ids select 't3', public.create_repair_task('screen-replacement', null, 'iPad Air', 'The charging port is loose and it will not charge', null, '2100')::text;
select lives_ok(format($$insert into storage.objects (bucket_id, name) values ('task-photos', %L)$$, 'tasks/' || (select v from ids where k = 't3') || '/a1.jpg'),
  'the customer uploads a photo for a task waiting for review');
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('task-photos', %L)$$, 'tasks/' || (select v from ids where k = 't1') || '/a2.jpg'),
  '42501', null, 'no uploads after the task left review');
set local request.jwt.claims = '{"sub": "a6000000-0000-0000-0000-000000000006", "role": "authenticated"}';
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('task-photos', %L)$$, 'tasks/' || (select v from ids where k = 't3') || '/a3.jpg'),
  '42501', null, 'another user cannot upload to the task');
select is((select count(*)::int from storage.objects where bucket_id = 'task-photos'), 0, 'another user cannot see the photos');

-- Cancel.
set local request.jwt.claims = '{"sub": "a5000000-0000-0000-0000-000000000005", "role": "authenticated"}';
select lives_ok(format($$select public.cancel_repair_task(%L)$$, (select v from ids where k = 't3')), 'the customer cancels a waiting task');

select * from finish();
rollback;
