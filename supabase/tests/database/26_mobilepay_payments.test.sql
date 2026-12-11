-- MobilePay online payment: who may pay, how much, and who may change payment state. Run with: npm run db:test
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email) values
  ('f1000000-0000-0000-0000-000000000001', 'mp-admin@test.invalid'),
  ('f2000000-0000-0000-0000-000000000002', 'mp-shop@test.invalid'),
  ('f3000000-0000-0000-0000-000000000003', 'mp-other-shop@test.invalid'),
  ('f5000000-0000-0000-0000-000000000005', 'mp-customer@test.invalid'),
  ('f6000000-0000-0000-0000-000000000006', 'mp-stranger@test.invalid');
insert into public.user_roles (user_id, role_code) values ('f1000000-0000-0000-0000-000000000001', 'admin');
insert into public.partners (id, legal_name, display_name, cvr, email, status) values
  ('fa000000-0000-0000-0000-0000000000aa', 'MP Shop ApS', 'MP Shop', '39200001', 'mp-a@test.invalid', 'approved'),
  ('fb000000-0000-0000-0000-0000000000bb', 'MP Other ApS', 'MP Other', '39200002', 'mp-b@test.invalid', 'approved');
insert into public.partner_employees (partner_id, user_id, role) values
  ('fa000000-0000-0000-0000-0000000000aa', 'f2000000-0000-0000-0000-000000000002', 'owner'),
  ('fb000000-0000-0000-0000-0000000000bb', 'f3000000-0000-0000-0000-000000000003', 'owner');
insert into public.repair_orders (id, customer_id, discount_code, discount_percent_bp)
values ('fd000000-0000-0000-0000-000000000001', 'f5000000-0000-0000-0000-000000000005', 'TEN', 1000);
insert into public.repair_jobs (id, reference, customer_id, partner_id, category_id, problem_description, service_type,
                                contact_name, contact_phone, quoted_price_ore, approved_price_ore, status, order_id) values
  ('fc000000-0000-0000-0000-000000000001', 'MP-TEST-1', 'f5000000-0000-0000-0000-000000000005', 'fa000000-0000-0000-0000-0000000000aa',
   (select id from public.service_categories where slug = 'screen-replacement'), 'Cracked screen glass', 'dropoff',
   'Test', '12345678', 99900, 129900, 'accepted', null),
  ('fc000000-0000-0000-0000-000000000002', 'MP-TEST-2', 'f5000000-0000-0000-0000-000000000005', 'fa000000-0000-0000-0000-0000000000aa',
   (select id from public.service_categories where slug = 'screen-replacement'), 'Cracked screen glass', 'dropoff',
   'Test', '12345678', 50000, null, 'requested', 'fd000000-0000-0000-0000-000000000001'),
  ('fc000000-0000-0000-0000-000000000003', 'MP-TEST-3', 'f5000000-0000-0000-0000-000000000005', 'fb000000-0000-0000-0000-0000000000bb',
   (select id from public.service_categories where slug = 'screen-replacement'), 'Cracked screen glass', 'dropoff',
   'Test', '12345678', 50000, null, 'accepted', null);

-- Settings: admin only.
set local role authenticated;
set local request.jwt.claims = '{"sub": "f2000000-0000-0000-0000-000000000002", "role": "authenticated"}';
select throws_ok($$select public.admin_save_payment_settings('fa000000-0000-0000-0000-0000000000aa', true, '123456', 'main')$$,
  '42501', null, 'a shop cannot switch MobilePay on itself');
set local request.jwt.claims = '{"sub": "f5000000-0000-0000-0000-000000000005", "role": "authenticated"}';
select results_eq($$select payable, reason from public.job_payment_quote('fc000000-0000-0000-0000-000000000001')$$,
  $$values (false, 'not_enabled')$$, 'no online payment until the shop has MobilePay');
set local request.jwt.claims = '{"sub": "f1000000-0000-0000-0000-000000000001", "role": "authenticated"}';
select throws_ok($$select public.admin_save_payment_settings('fa000000-0000-0000-0000-0000000000aa', true, null, 'main')$$,
  '23514', null, 'MobilePay on needs an MSN');
select lives_ok($$select public.admin_save_payment_settings('fa000000-0000-0000-0000-0000000000aa', true, ' 123456 ', 'MAIN')$$,
  'the admin switches MobilePay on with an MSN');
select results_eq($$select mobilepay_enabled, mobilepay_msn, credential_set from public.partner_payment_settings where partner_id = 'fa000000-0000-0000-0000-0000000000aa'$$,
  $$values (true, '123456', 'main')$$, 'settings are stored trimmed and lower case');

-- Shop members see their settings; other shops and customers do not.
set local request.jwt.claims = '{"sub": "f3000000-0000-0000-0000-000000000003", "role": "authenticated"}';
select is_empty($$select 1 from public.partner_payment_settings$$, 'another shop does not see the settings');
set local request.jwt.claims = '{"sub": "f5000000-0000-0000-0000-000000000005", "role": "authenticated"}';
select is_empty($$select 1 from public.partner_payment_settings$$, 'a customer does not see the settings');

-- What the customer may pay.
select results_eq($$select payable, reason, amount_ore, msn, credential_set from public.job_payment_quote('fc000000-0000-0000-0000-000000000001')$$,
  $$values (true, null::text, 129900, '123456', 'main')$$, 'an accepted job is payable at the approved price');
select results_eq($$select payable, reason from public.job_payment_quote('fc000000-0000-0000-0000-000000000002')$$,
  $$values (false, 'status')$$, 'not before the shop accepts');
select results_eq($$select payable, reason from public.job_payment_quote('fc000000-0000-0000-0000-000000000003')$$,
  $$values (false, 'not_enabled')$$, 'not at a shop without MobilePay');
reset role;
update public.repair_jobs set status = 'accepted' where id = 'fc000000-0000-0000-0000-000000000002';
set local role authenticated;
select results_eq($$select payable, amount_ore from public.job_payment_quote('fc000000-0000-0000-0000-000000000002')$$,
  $$values (true, 45000)$$, 'an order discount is taken off the listed price');
set local request.jwt.claims = '{"sub": "f6000000-0000-0000-0000-000000000006", "role": "authenticated"}';
select results_eq($$select payable, reason, amount_ore, msn from public.job_payment_quote('fc000000-0000-0000-0000-000000000001')$$,
  $$values (false, 'not_customer', null::integer, null::text)$$, 'a stranger learns nothing');

-- Payment rows: no direct writes by users; state only through the server role.
set local request.jwt.claims = '{"sub": "f5000000-0000-0000-0000-000000000005", "role": "authenticated"}';
select throws_ok($$insert into public.repair_job_payments (job_id, partner_id, reference, msn, credential_set, environment, amount_ore)
  values ('fc000000-0000-0000-0000-000000000001', 'fa000000-0000-0000-0000-0000000000aa', 'rnm-fake-0001', '123456', 'main', 'test', 1)$$,
  '42501', null, 'a customer cannot create a payment row');
select throws_ok($$select public.record_job_payment_state('rnm-x-00000001', 'captured', 1, 1, 0, 0, null)$$,
  '42501', null, 'a customer cannot set a payment state');
reset role;
set local role service_role;
insert into public.repair_job_payments (job_id, partner_id, reference, msn, credential_set, environment, amount_ore)
values ('fc000000-0000-0000-0000-000000000001', 'fa000000-0000-0000-0000-0000000000aa', 'rnm-mp-test-1-a', '123456', 'main', 'test', 129900);
select throws_ok($$insert into public.repair_job_payments (job_id, partner_id, reference, msn, credential_set, environment, amount_ore)
  values ('fc000000-0000-0000-0000-000000000001', 'fa000000-0000-0000-0000-0000000000aa', 'rnm-mp-test-1-b', '123456', 'main', 'test', 129900)$$,
  '23505', null, 'only one live payment per repair');
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub": "f5000000-0000-0000-0000-000000000005", "role": "authenticated"}';
select results_eq($$select payable, reason from public.job_payment_quote('fc000000-0000-0000-0000-000000000001')$$,
  $$values (false, 'live_payment')$$, 'no second payment while one is live');
select is((select count(*)::int from public.repair_job_payments), 1, 'the customer sees the payment');
select is(public.can_manage_job_payment((select id from public.repair_job_payments where reference = 'rnm-mp-test-1-a')), false,
  'the customer cannot capture or refund');
set local request.jwt.claims = '{"sub": "f2000000-0000-0000-0000-000000000002", "role": "authenticated"}';
select is(public.can_manage_job_payment((select id from public.repair_job_payments where reference = 'rnm-mp-test-1-a')), true,
  'the shop may capture, cancel or refund');
set local request.jwt.claims = '{"sub": "f3000000-0000-0000-0000-000000000003", "role": "authenticated"}';
select is_empty($$select 1 from public.repair_job_payments$$, 'another shop does not see the payment');
select is(public.can_manage_job_payment((select id from public.repair_job_payments where reference = 'rnm-mp-test-1-a')), false,
  'another shop cannot manage it');
reset role;

set local role service_role;
select lives_ok($$select public.record_job_payment_state('rnm-mp-test-1-a', 'authorized', 129900, 0, 0, 0, null)$$, 'the server records an authorization');
reset role;
select results_eq($$select state, authorized_at is not null, captured_at is null from public.repair_job_payments where reference = 'rnm-mp-test-1-a'$$,
  $$values ('authorized', true, true)$$, 'authorized, not captured');
select is((select paid_at from public.repair_jobs where id = 'fc000000-0000-0000-0000-000000000001'), null, 'a reservation does not mark the repair paid');
set local role service_role;
select lives_ok($$select public.record_job_payment_state('rnm-mp-test-1-a', 'captured', 129900, 129900, 0, 0, null)$$, 'the server records the capture');
reset role;
select isnt((select paid_at from public.repair_jobs where id = 'fc000000-0000-0000-0000-000000000001'), null, 'a full capture marks the repair paid');
select is((select count(*)::int from public.audit_logs where action = 'repair_job.payment_state' and entity_id = 'fc000000-0000-0000-0000-000000000001'), 2,
  'each state change is audit logged');
set local role service_role;
select lives_ok($$select public.record_job_payment_state('rnm-mp-test-1-a', 'refunded', 129900, 129900, 129900, 0, null)$$, 'a refund is recorded');
select throws_ok($$select public.record_job_payment_state('rnm-mp-test-1-a', 'bogus', 0, 0, 0, 0, null)$$, '23514', null, 'unknown states are refused');
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub": "f5000000-0000-0000-0000-000000000005", "role": "authenticated"}';
select results_eq($$select payable, reason from public.job_payment_quote('fc000000-0000-0000-0000-000000000001')$$,
  $$values (false, 'already_paid')$$, 'a paid repair is not offered again');

-- API keys saved on the site: admin writes, nobody reads back except the server role.
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub": "f2000000-0000-0000-0000-000000000002", "role": "authenticated"}';
select throws_ok($$select public.admin_save_payment_credentials('main', 'v1:a:b:c', 'abcd')$$, '42501', null, 'a shop cannot save API keys');
select throws_ok($$select * from public.admin_payment_credentials_status()$$, '42501', null, 'a shop cannot see key status');
set local request.jwt.claims = '{"sub": "f1000000-0000-0000-0000-000000000001", "role": "authenticated"}';
select lives_ok($$select public.admin_save_payment_credentials('main', 'v1:a:b:c', 'abcd')$$, 'the admin saves sealed keys');
select throws_ok($$select public.admin_save_payment_credentials('main', 'plain-text-secret', 'abcd')$$, '23514', null, 'unsealed keys are refused');
select results_eq($$select credential_set, client_id_hint from public.admin_payment_credentials_status()$$, $$values ('main', 'abcd')$$,
  'the admin sees only the set and a hint');
select throws_ok($$select public.payment_credentials_ciphertext('main')$$, '42501', null, 'even an admin cannot read the sealed keys');
select throws_ok($$select * from private.payment_credentials$$, '42501', null, 'the keys table is closed');
reset role;
set local role service_role;
select is(public.payment_credentials_ciphertext('main'), 'v1:a:b:c', 'the server role can fetch the sealed keys');
reset role;

select * from finish();
rollback;
