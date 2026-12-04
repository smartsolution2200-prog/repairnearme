-- Reviews and ratings. Run with: npm run db:test
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email) values
  ('a1000000-0000-0000-0000-000000000001', 'rev-customer@test.invalid'),
  ('a2000000-0000-0000-0000-000000000002', 'rev-other@test.invalid'),
  ('a3000000-0000-0000-0000-000000000003', 'rev-owner@test.invalid'),
  ('a6000000-0000-0000-0000-000000000006', 'rev-admin@test.invalid');
insert into public.user_roles (user_id, role_code) values ('a6000000-0000-0000-0000-000000000006', 'admin');
insert into public.partners (id, legal_name, display_name, cvr, email, status, offers_dropoff) values
  ('aa000000-0000-0000-0000-0000000000aa', 'Rev A ApS', 'Rev Shop A', '38000001', 'ra@test.invalid', 'approved', true);
insert into public.partner_employees (partner_id, user_id, role) values
  ('aa000000-0000-0000-0000-0000000000aa', 'a3000000-0000-0000-0000-000000000003', 'owner');
insert into public.partner_services (partner_id, category_id, price_from_ore) values
  ('aa000000-0000-0000-0000-0000000000aa', (select id from public.service_categories where slug = 'screen-replacement'), 49900);

create temp table _jobs (name text primary key, id uuid);
create temp table _r (name text primary key, id bigint);
grant all on _jobs, _r to public;

set local role authenticated;
set local request.jwt.claims = '{"sub": "a1000000-0000-0000-0000-000000000001", "role": "authenticated"}';
insert into _jobs select 'done', job_id from public.create_repair_request(
  'aa000000-0000-0000-0000-0000000000aa', 'screen-replacement', null, null, 'Screen cracked in the corner.',
  'dropoff', null, 'Kim Kunde', '+45 12 34 56 78');
insert into _jobs select 'open', job_id from public.create_repair_request(
  'aa000000-0000-0000-0000-0000000000aa', 'screen-replacement', null, null, 'Screen cracked in the middle.',
  'dropoff', null, 'Kim Kunde', '+45 12 34 56 78');
set local request.jwt.claims = '{"sub": "a3000000-0000-0000-0000-000000000003", "role": "authenticated"}';
select public.set_repair_job_status((select id from _jobs where name = 'done'), 'accepted');
select public.set_repair_job_status((select id from _jobs where name = 'done'), 'device_received');
select public.set_repair_job_status((select id from _jobs where name = 'done'), 'in_repair');
select public.set_repair_job_status((select id from _jobs where name = 'done'), 'repair_completed');
select public.set_repair_job_status((select id from _jobs where name = 'done'), 'ready_for_collection');
select public.set_repair_job_status((select id from _jobs where name = 'done'), 'completed');

set local request.jwt.claims = '{"sub": "a1000000-0000-0000-0000-000000000001", "role": "authenticated"}';
select throws_ok($$select public.submit_partner_review((select id from _jobs where name = 'open'), 5)$$,
  '22023', null, 'no review before the repair is completed');
select throws_ok($$select public.submit_partner_review((select id from _jobs where name = 'done'), 6)$$,
  '22023', null, 'stars must be 1 to 5');
insert into _r select 'one', public.submit_partner_review((select id from _jobs where name = 'done'), 4, '  Fast and friendly.  ');
select results_eq($$select rating::int, comment, hidden from public.partner_reviews$$, $$values (4, 'Fast and friendly.', false)$$,
  'the customer reviews a completed repair');
select throws_ok($$select public.submit_partner_review((select id from _jobs where name = 'done'), 5)$$,
  '23505', null, 'one review per booking');
select throws_ok($$update public.partner_reviews set rating = 5 where partner_id = 'aa000000-0000-0000-0000-0000000000aa'$$, '42501', null, 'a review cannot be changed');
select throws_ok($$select public.set_partner_review_hidden((select id from _r), true)$$, '42501', null, 'a customer cannot hide reviews');

set local request.jwt.claims = '{"sub": "a2000000-0000-0000-0000-000000000002", "role": "authenticated"}';
select throws_ok($$select public.submit_partner_review((select id from _jobs where name = 'done'), 1)$$,
  'P0002', null, 'another user cannot review someone else''s booking');
select is_empty($$select 1 from public.partner_reviews$$, 'another user cannot read the table');

set local request.jwt.claims = '{"sub": "a3000000-0000-0000-0000-000000000003", "role": "authenticated"}';
select is((select count(*)::int from public.partner_reviews), 1, 'the shop sees its reviews');
select throws_ok($$select public.set_partner_review_hidden((select id from _r), true)$$, '42501', null, 'a shop cannot hide reviews');

set local role anon;
select results_eq($$select rating::int, comment from public.partner_reviews_public('aa000000-0000-0000-0000-0000000000aa')$$,
  $$values (4, 'Fast and friendly.')$$, 'visitors see the review without a name');
select results_eq($$select average, review_count from public.partner_rating_summary(array['aa000000-0000-0000-0000-0000000000aa']::uuid[])$$,
  $$values (4.0::numeric, 1)$$, 'visitors see the rating summary');
select throws_ok($$select 1 from public.partner_reviews$$, '42501', null, 'visitors cannot read the table');

set local role authenticated;
set local request.jwt.claims = '{"sub": "a6000000-0000-0000-0000-000000000006", "role": "authenticated"}';
select lives_ok($$select public.set_partner_review_hidden((select id from _r), true)$$, 'an admin hides a review');
set local role anon;
select is_empty($$select 1 from public.partner_reviews_public('aa000000-0000-0000-0000-0000000000aa')$$, 'a hidden review leaves the shop page');
select is_empty($$select 1 from public.partner_rating_summary(array['aa000000-0000-0000-0000-0000000000aa']::uuid[])$$,
  'and the summary');

reset role;
select is((select count(*)::int from public.audit_logs where action in ('partner.review_created', 'partner.review_hidden')
  and entity_id = 'aa000000-0000-0000-0000-0000000000aa'), 2, 'reviews and hiding are in the audit log');
update public.partners set status = 'suspended' where id = 'aa000000-0000-0000-0000-0000000000aa';
update public.partner_reviews set hidden = false where partner_id = 'aa000000-0000-0000-0000-0000000000aa';
set local role anon;
select is_empty($$select 1 from public.partner_reviews_public('aa000000-0000-0000-0000-0000000000aa')$$,
  'a shop that is not approved shows no reviews');
reset role;
select * from finish();
rollback;
