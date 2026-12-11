-- Checkout, pay first: a fixed-price booking can be paid before the shop confirms. Run with: npm run db:test
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email) values
  ('e1000000-0000-0000-0000-000000000001', 'pf-admin@test.invalid'),
  ('e5000000-0000-0000-0000-000000000005', 'pf-customer@test.invalid'),
  ('e6000000-0000-0000-0000-000000000006', 'pf-stranger@test.invalid');
insert into public.user_roles (user_id, role_code) values ('e1000000-0000-0000-0000-000000000001', 'admin');
insert into public.partners (id, legal_name, display_name, cvr, email, status) values
  ('ea000000-0000-0000-0000-0000000000aa', 'PF Shop ApS', 'PF Shop', '39300001', 'pf-a@test.invalid', 'approved'),
  ('eb000000-0000-0000-0000-0000000000bb', 'PF Off ApS', 'PF Off', '39300002', 'pf-b@test.invalid', 'approved');
insert into public.device_models (id, brand_id, device_type_id, slug, name) values
  ('ed000000-0000-0000-0000-000000000001', (select id from public.brands order by slug limit 1),
   (select id from public.device_types order by slug limit 1), 'pf-test-phone', 'PF Test Phone');
insert into public.repair_orders (id, customer_id, discount_code, discount_percent_bp)
values ('ee000000-0000-0000-0000-000000000001', 'e5000000-0000-0000-0000-000000000005', 'TEN', 1000);
insert into public.repair_jobs (id, reference, customer_id, partner_id, category_id, problem_description, service_type,
                                contact_name, contact_phone, quoted_price_ore, approved_price_ore, status, device_model_id, order_id) values
  -- Model price, waiting for the shop: payable now.
  ('ec000000-0000-0000-0000-000000000001', 'PF-TEST-1', 'e5000000-0000-0000-0000-000000000005', 'ea000000-0000-0000-0000-0000000000aa',
   (select id from public.service_categories where slug = 'screen-replacement'), 'Cracked screen glass', 'dropoff',
   'Test', '12345678', 99900, null, 'requested', 'ed000000-0000-0000-0000-000000000001', null),
  -- Only a "from" price, waiting for the shop: not yet.
  ('ec000000-0000-0000-0000-000000000002', 'PF-TEST-2', 'e5000000-0000-0000-0000-000000000005', 'ea000000-0000-0000-0000-0000000000aa',
   (select id from public.service_categories where slug = 'screen-replacement'), 'Cracked screen glass', 'dropoff',
   'Test', '12345678', 50000, null, 'requested', null, null),
  -- Model price with a 10% code.
  ('ec000000-0000-0000-0000-000000000003', 'PF-TEST-3', 'e5000000-0000-0000-0000-000000000005', 'ea000000-0000-0000-0000-0000000000aa',
   (select id from public.service_categories where slug = 'screen-replacement'), 'Cracked screen glass', 'dropoff',
   'Test', '12345678', 99900, null, 'requested', 'ed000000-0000-0000-0000-000000000001', 'ee000000-0000-0000-0000-000000000001'),
  -- Declined by the shop.
  ('ec000000-0000-0000-0000-000000000004', 'PF-TEST-4', 'e5000000-0000-0000-0000-000000000005', 'ea000000-0000-0000-0000-0000000000aa',
   (select id from public.service_categories where slug = 'screen-replacement'), 'Cracked screen glass', 'dropoff',
   'Test', '12345678', 99900, null, 'rejected', 'ed000000-0000-0000-0000-000000000001', null),
  -- Shop without MobilePay.
  ('ec000000-0000-0000-0000-000000000005', 'PF-TEST-5', 'e5000000-0000-0000-0000-000000000005', 'eb000000-0000-0000-0000-0000000000bb',
   (select id from public.service_categories where slug = 'screen-replacement'), 'Cracked screen glass', 'dropoff',
   'Test', '12345678', 99900, null, 'requested', 'ed000000-0000-0000-0000-000000000001', null),
  -- A "from" price the customer approved a new price for.
  ('ec000000-0000-0000-0000-000000000006', 'PF-TEST-6', 'e5000000-0000-0000-0000-000000000005', 'ea000000-0000-0000-0000-0000000000aa',
   (select id from public.service_categories where slug = 'screen-replacement'), 'Cracked screen glass', 'dropoff',
   'Test', '12345678', 50000, 70000, 'device_received', null, null);

set local role authenticated;
set local request.jwt.claims = '{"sub": "e1000000-0000-0000-0000-000000000001", "role": "authenticated"}';
select lives_ok($$select public.admin_save_payment_settings('ea000000-0000-0000-0000-0000000000aa', true, '2099324', 'main')$$,
  'the admin switches MobilePay on for one shop');

-- Anyone may ask whether a shop takes online payment; nothing else is shown.
set local role anon;
set local request.jwt.claims = '{}';
select is(public.shop_takes_online_payment('ea000000-0000-0000-0000-0000000000aa'), true, 'a visitor sees that the shop takes MobilePay');
select is(public.shop_takes_online_payment('eb000000-0000-0000-0000-0000000000bb'), false, 'a shop without MobilePay says no');
select throws_ok($$select public.job_amount_due('ec000000-0000-0000-0000-000000000001')$$, '42501', null, 'visitors cannot read amounts');

set local role authenticated;
set local request.jwt.claims = '{"sub": "e5000000-0000-0000-0000-000000000005", "role": "authenticated"}';
select results_eq($$select payable, reason, amount_ore from public.job_payment_quote('ec000000-0000-0000-0000-000000000001')$$,
  $$values (true, null::text, 99900)$$, 'a fixed model price can be paid before the shop confirms');
select results_eq($$select payable, reason from public.job_payment_quote('ec000000-0000-0000-0000-000000000002')$$,
  $$values (false, 'status')$$, 'a "from" price waits until the shop has confirmed the price');
select results_eq($$select payable, amount_ore from public.job_payment_quote('ec000000-0000-0000-0000-000000000003')$$,
  $$values (true, 89910)$$, 'the discount code is taken off the amount');
select results_eq($$select payable, reason from public.job_payment_quote('ec000000-0000-0000-0000-000000000004')$$,
  $$values (false, 'status')$$, 'a declined booking cannot be paid');
select results_eq($$select payable, reason from public.job_payment_quote('ec000000-0000-0000-0000-000000000005')$$,
  $$values (false, 'not_enabled')$$, 'no online payment where the shop has no MobilePay');
select results_eq($$select payable, amount_ore from public.job_payment_quote('ec000000-0000-0000-0000-000000000006')$$,
  $$values (true, 70000)$$, 'an approved price can be paid');
select throws_ok($$select public.job_amount_due('ec000000-0000-0000-0000-000000000001')$$, '42501', null, 'customers cannot call the server-only amount function');

set local request.jwt.claims = '{"sub": "e6000000-0000-0000-0000-000000000006", "role": "authenticated"}';
select results_eq($$select payable, reason from public.job_payment_quote('ec000000-0000-0000-0000-000000000001')$$,
  $$values (false, 'not_customer')$$, 'someone else cannot pay or see the amount');

set local role service_role;
select is(public.job_amount_due('ec000000-0000-0000-0000-000000000003'), 89910, 'the server reads the amount due with the discount');
select is(public.job_amount_due('ec000000-0000-0000-0000-000000000006'), 70000, 'the server reads an approved price');
select is(public.job_amount_due('ec000000-0000-0000-0000-000000000002'), 50000, 'the listed price when nothing is approved');

select * from finish();
rollback;
