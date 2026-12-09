-- SMS notices: who gets which text, in which language, and who may ask. Run with: npm run db:test
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email, raw_user_meta_data) values
  ('d1000000-0000-0000-0000-000000000001', 'sms-customer@test.invalid', '{"preferred_locale": "en"}'),
  ('d2000000-0000-0000-0000-000000000002', 'sms-shop@test.invalid', '{}'),
  ('d3000000-0000-0000-0000-000000000003', 'sms-other@test.invalid', '{}'),
  ('d4000000-0000-0000-0000-000000000004', 'sms-admin@test.invalid', '{}');
insert into public.user_roles (user_id, role_code) values ('d4000000-0000-0000-0000-000000000004', 'admin');
insert into public.partners (id, legal_name, display_name, cvr, email, phone, status, offers_dropoff) values
  ('da000000-0000-0000-0000-0000000000aa', 'Sms Shop ApS', 'Sms Shop', '37000001', 'smsshop@test.invalid', '+45 70 00 00 01', 'approved', true);
insert into public.partner_employees (partner_id, user_id, role) values
  ('da000000-0000-0000-0000-0000000000aa', 'd2000000-0000-0000-0000-000000000002', 'owner');
insert into public.partner_services (partner_id, category_id, price_from_ore) values
  ('da000000-0000-0000-0000-0000000000aa', (select id from public.service_categories where slug = 'screen-replacement'), 49900);
insert into public.partner_brands (partner_id, brand_id)
  values ('da000000-0000-0000-0000-0000000000aa', (select id from public.brands where slug = 'apple'));

create temp table _ids (name text primary key, id uuid);
grant all on _ids to public;

set local role authenticated;
set local request.jwt.claims = '{"sub": "d1000000-0000-0000-0000-000000000001", "role": "authenticated"}';
insert into _ids select 'job', job_id from public.create_repair_request(
  'da000000-0000-0000-0000-0000000000aa', 'screen-replacement', 'apple', 'iPhone 13', 'Screen cracked, please fix it.',
  'dropoff', null, 'Carla Customer', '+45 12 34 56 78');
select results_eq($$select phone, locale, shop_name from public.claim_job_notification((select id from _ids where name = 'job'), 'new_job')$$,
  $$values ('+45 70 00 00 01'::text, 'da'::text, 'Sms Shop'::text)$$, 'a new booking texts the shop, in Danish');
select is_empty($$select 1 from public.claim_job_notification((select id from _ids where name = 'job'), 'new_job')$$,
  'the same notice is not sent twice');
select is_empty($$select 1 from public.claim_job_notification((select id from _ids where name = 'job'), 'accepted')$$,
  'a customer cannot trigger a customer notice');
select throws_ok($$select * from public.claim_job_notification((select id from _ids where name = 'job'), 'hello')$$,
  '22023', null, 'unknown events are refused');

set local request.jwt.claims = '{"sub": "d2000000-0000-0000-0000-000000000002", "role": "authenticated"}';
create temp table _n as select * from public.claim_job_notification((select id from _ids where name = 'job'), 'accepted');
select results_eq($$select phone, locale from _n$$,
  $$values ('+45 12 34 56 78'::text, 'en'::text)$$, 'the shop accepting texts the customer, in the customer''s language');
select is_empty($$select 1 from public.claim_job_notification((select id from _ids where name = 'job'), 'quote_approved')$$,
  'a shop cannot text itself');
select lives_ok($$select public.finish_job_notification((select notification_id from _n), 'sent', 'abc123', null)$$,
  'the sender records the result');

set local request.jwt.claims = '{"sub": "d3000000-0000-0000-0000-000000000003", "role": "authenticated"}';
select throws_ok($$select * from public.claim_job_notification((select id from _ids where name = 'job'), 'cancelled')$$,
  '42501', null, 'outsiders cannot ask for phone numbers');
select is_empty($$select 1 from public.notification_log$$, 'outsiders cannot read the log');

set local request.jwt.claims = '{"sub": "d4000000-0000-0000-0000-000000000004", "role": "authenticated"}';
select results_eq($$select event, audience, recipient, status, provider_id from public.notification_log order by id$$,
  $$values ('new_job'::text, 'shop'::text, '…0001'::text, 'pending'::text, null::text),
           ('accepted', 'customer', '…5678', 'sent', 'abc123')$$, 'admins see the log, numbers masked');
select throws_ok($$insert into public.notification_log (event, audience) values ('x', 'shop')$$, '42501', null, 'no direct writes');
set local role anon;
select throws_ok($$select * from public.claim_job_notification((select id from _ids where name = 'job'), 'new_job')$$,
  '42501', null, 'visitors cannot ask');
reset role;

select * from finish();
rollback;
