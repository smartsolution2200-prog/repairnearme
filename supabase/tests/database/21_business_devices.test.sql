-- Company devices and company access to company repairs. Run with: npm run db:test
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email) values
  ('e1000000-0000-0000-0000-000000000001', 'dev-owner@test.invalid'),
  ('e2000000-0000-0000-0000-000000000002', 'dev-admin@test.invalid'),
  ('e3000000-0000-0000-0000-000000000003', 'dev-employee@test.invalid'),
  ('e4000000-0000-0000-0000-000000000004', 'dev-outsider@test.invalid'),
  ('e5000000-0000-0000-0000-000000000005', 'dev-shop@test.invalid');
insert into public.partners (id, legal_name, display_name, cvr, email, status, offers_dropoff) values
  ('ea000000-0000-0000-0000-0000000000aa', 'Dev Shop ApS', 'Dev Shop', '38000001', 'devshop@test.invalid', 'approved', true);
insert into public.partner_employees (partner_id, user_id, role) values
  ('ea000000-0000-0000-0000-0000000000aa', 'e5000000-0000-0000-0000-000000000005', 'owner');
insert into public.partner_services (partner_id, category_id, price_from_ore) values
  ('ea000000-0000-0000-0000-0000000000aa', (select id from public.service_categories where slug = 'screen-replacement'), 49900);
insert into public.partner_brands (partner_id, brand_id)
  values ('ea000000-0000-0000-0000-0000000000aa', (select id from public.brands where slug = 'apple'));
insert into public.business_accounts (id, name, cvr, street, postcode, city, invoice_email) values
  ('eb000000-0000-0000-0000-0000000000bb', 'Dev Firma', '22334455', 'Gade 1', '2200', 'København', 'f@dev.dk'),
  ('ec000000-0000-0000-0000-0000000000cc', 'Other Firma', '22334466', 'Gade 2', '2200', 'København', 'f@other.dk');
insert into public.business_employees (business_id, user_id, role) values
  ('eb000000-0000-0000-0000-0000000000bb', 'e1000000-0000-0000-0000-000000000001', 'owner'),
  ('eb000000-0000-0000-0000-0000000000bb', 'e2000000-0000-0000-0000-000000000002', 'admin'),
  ('eb000000-0000-0000-0000-0000000000bb', 'e3000000-0000-0000-0000-000000000003', 'employee'),
  ('ec000000-0000-0000-0000-0000000000cc', 'e4000000-0000-0000-0000-000000000004', 'owner');

create temp table _ids (name text primary key, id uuid);
grant all on _ids to public;

set local role authenticated;
set local request.jwt.claims = '{"sub": "e2000000-0000-0000-0000-000000000002", "role": "authenticated"}';
select throws_ok($$select public.save_business_device('eb000000-0000-0000-0000-0000000000bb', null, '  ', null, null, null, null, null)$$,
  '22023', null, 'a device needs a name');
select throws_ok($$select public.save_business_device('eb000000-0000-0000-0000-0000000000bb', null, 'Phone', 'no-such-brand', null, null, null, null)$$,
  '22023', null, 'an unknown brand is refused');
insert into _ids select 'phone', public.save_business_device('eb000000-0000-0000-0000-0000000000bb', null, ' Reception phone ', 'apple', 'iPhone 13', ' AB 12 ', 'Anna', null);
select results_eq($$select label, device_model, serial_number, assigned_to, active from public.business_devices$$,
  $$values ('Reception phone'::text, 'iPhone 13'::text, 'AB12'::text, 'Anna'::text, true)$$, 'the administrator adds a device, tidied up');
select throws_ok($$select public.save_business_device('eb000000-0000-0000-0000-0000000000bb', null, 'Other phone', null, null, 'ab12', null, null)$$,
  '23505', null, 'a serial number is registered once per company');
insert into _ids select 'laptop', public.save_business_device('eb000000-0000-0000-0000-0000000000bb', null, 'Laptop', null, null, null, null, null);
select lives_ok($$select public.set_business_device_active((select id from _ids where name = 'laptop'), false)$$, 'the administrator retires a device');
select throws_ok($$insert into public.business_devices (business_id, label) values ('eb000000-0000-0000-0000-0000000000bb', 'x')$$,
  '42501', null, 'no direct writes');

-- The employee sees the devices but cannot change them; books for a device.
set local request.jwt.claims = '{"sub": "e3000000-0000-0000-0000-000000000003", "role": "authenticated"}';
select is((select count(*)::int from public.business_devices), 2, 'an employee sees the company devices');
select throws_ok($$select public.save_business_device('eb000000-0000-0000-0000-0000000000bb', null, 'Mine', null, null, null, null, null)$$,
  '42501', null, 'an employee cannot add devices');
insert into _ids select 'job', job_id from public.create_repair_request(
  'ea000000-0000-0000-0000-0000000000aa', 'screen-replacement', 'apple', 'iPhone 13', 'Screen cracked on the reception phone.',
  'dropoff', null, 'Eve Employee', '+45 12 34 56 78');
select throws_ok($$select public.link_job_to_business((select id from _ids where name = 'job'), 'eb000000-0000-0000-0000-0000000000bb', (select id from _ids where name = 'laptop'))$$,
  'P0002', null, 'a retired device cannot be booked');
select lives_ok($$select public.link_job_to_business((select id from _ids where name = 'job'), 'eb000000-0000-0000-0000-0000000000bb', (select id from _ids where name = 'phone'))$$,
  'the employee books for the company device');
select lives_ok($$select public.post_repair_job_message((select id from _ids where name = 'job'), 'Please call before 12.')$$, 'the employee writes to the shop');

-- The owner opens the company repair, read only.
set local request.jwt.claims = '{"sub": "e1000000-0000-0000-0000-000000000001", "role": "authenticated"}';
select results_eq($$select reference is not null, business_device_id from public.repair_jobs$$,
  $$select true, id from _ids where name = 'phone'$$, 'the owner can read the company repair');
select is((select count(*)::int from public.repair_job_status_history), 1, 'the owner sees its status history');
select is((select count(*)::int from public.repair_job_messages), 1, 'the owner sees its messages');
select results_eq($$select device_label from public.business_jobs('eb000000-0000-0000-0000-0000000000bb')$$,
  $$values ('Reception phone'::text)$$, 'the company list shows the device');
select throws_ok($$select public.set_repair_job_status((select id from _ids where name = 'job'), 'cancelled')$$,
  null, null, 'the owner cannot change the repair');
select throws_ok($$select public.post_repair_job_message((select id from _ids where name = 'job'), 'Hello from the owner')$$,
  null, null, 'the owner cannot write in the repair');

-- The other company and the employee see nothing more than before.
set local request.jwt.claims = '{"sub": "e4000000-0000-0000-0000-000000000004", "role": "authenticated"}';
select is_empty($$select 1 from public.business_devices$$, 'another company sees no devices');
select is_empty($$select 1 from public.repair_jobs$$, 'another company sees no repairs');
select throws_ok($$select public.set_business_device_active((select id from _ids where name = 'phone'), false)$$,
  '42501', null, 'another company cannot retire the device');

-- The shop still sees the repair, but not the company's devices.
set local request.jwt.claims = '{"sub": "e5000000-0000-0000-0000-000000000005", "role": "authenticated"}';
select is((select count(*)::int from public.repair_jobs), 1, 'the shop still sees the repair');
select is_empty($$select 1 from public.business_devices$$, 'the shop does not see the device register');

set local role anon;
select throws_ok($$select 1 from public.business_devices$$, '42501', null, 'visitors cannot read devices');
reset role;
select * from finish();
rollback;
