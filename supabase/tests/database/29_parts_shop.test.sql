-- Parts webshop (MobileSentrix): prices, catalogue visibility, ordering, payment, admin steps.
begin;
create extension if not exists pgtap with schema extensions;
select plan(25);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'admin@test.dk'),
  ('00000000-0000-0000-0000-0000000000c1', 'cust@test.dk'),
  ('00000000-0000-0000-0000-0000000000c2', 'other@test.dk');
insert into public.user_roles (user_id, role_code) values ('00000000-0000-0000-0000-0000000000a1', 'admin');
insert into public.partners (id, legal_name, display_name, cvr, email, status)
values ('00000000-0000-0000-0000-0000000000f1', 'Shop ApS', 'Shop', '12345678', 'shop@test.dk', 'approved');
insert into public.partner_payment_settings (partner_id, mobilepay_enabled, mobilepay_msn) values ('00000000-0000-0000-0000-0000000000f1', true, '123456');
insert into public.parts_categories (id, name, selected) values ('10', 'iPhone', true), ('11', 'Hidden', false);
insert into public.parts_categories (id, parent_id, name, selected) values ('12', '10', 'iPhone 13', true);
insert into public.parts_products (id, supplier_id, sku, name, category_ids, cost_cents, in_stock) values
  ('00000000-0000-0000-0000-00000000aa01', '501', 'IP13-LCD', 'iPhone 13 LCD screen', '{12}', 4000, true),
  ('00000000-0000-0000-0000-00000000aa02', '502', 'IP13-BAT', 'iPhone 13 battery', '{12}', 1000, false),
  ('00000000-0000-0000-0000-00000000aa03', '503', 'X', 'Hidden part', '{11}', 1000, true);

-- Customers see nothing while the shop is not set up.
set local role anon;
select is((select count(*) from public.parts_catalog()), 0::bigint, 'closed shop shows nothing');
select is((select ready from public.parts_shop_public()), false, 'shop not ready');
select throws_ok($$ select * from public.parts_products $$, '42501', null, 'anon cannot read supplier prices');
reset role;

-- Admin sets it up.
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select throws_ok($$ select public.admin_save_parts_settings(true, null, 0, null, 7.5, 2500, false, true, false, null, null, null) $$, '42501', null, 'customer cannot change settings');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select lives_ok($$ select public.admin_save_parts_settings(true, '00000000-0000-0000-0000-0000000000f1', 3000, 1000, 7.46, 2500, true, true, true, 4900, null, 'ITSMARTSOLUTIONS') $$, 'admin saves settings');
select lives_ok($$ select public.admin_save_parts_credentials('v1:a:b:c', 'ab12', true) $$, 'admin saves sealed keys');
select is((select key_hint from public.admin_parts_credentials_status()), 'ab12', 'admin sees only the hint');
reset role;

-- 40.00 EUR * 7.46 * 1.30 * 1.25 = 484.90 -> 485 -> ends in 9 -> 489 kr.
select is((select price_ore from public.parts_catalog(null, null, array['00000000-0000-0000-0000-00000000aa01'::uuid])), 48900, 'price = cost x rate x markup x VAT, ending 9');
set local role anon;
select is((select ready from public.parts_shop_public()), true, 'shop ready');
select is((select count(*) from public.parts_catalog()), 2::bigint, 'only selected categories');
select is((select count(*) from public.parts_catalog('lcd 13')), 1::bigint, 'search matches every word');
select is((select count(*) from public.parts_catalog(null, '10')), 2::bigint, 'parent category includes children');
reset role;

-- Shop staff get the trade price: 40 * 7.46 * 1.10 * 1.25 = 410.30 -> 411 -> 419 kr; ex VAT 335.20.
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000b1', 'staff@test.dk');
insert into public.partner_employees (partner_id, user_id, role) values ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000b1', 'owner');
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select is((select price_ore from public.parts_catalog(null, null, array['00000000-0000-0000-0000-00000000aa01'::uuid])), 41900, 'trade buyer gets trade markup');
select is((select price_ex_vat_ore from public.parts_catalog(null, null, array['00000000-0000-0000-0000-00000000aa01'::uuid])), 33520, 'ex VAT price for trade');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select is((select trade from public.parts_catalog(null, null, array['00000000-0000-0000-0000-00000000aa01'::uuid])), false, 'normal customer is not trade');
reset role;

-- Hidden (not published): only admins see the shop.
update public.parts_shop_settings set enabled = false where id;
set local role anon;
select is((select count(*) from public.parts_catalog()), 0::bigint, 'hidden shop: customers see nothing');
reset role;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select is((select count(*) from public.parts_catalog()), 2::bigint, 'hidden shop: admin can preview');
reset role;
update public.parts_shop_settings set enabled = true where id;

-- Customer orders.
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select throws_ok($$ select public.parts_place_order('[{"id":"00000000-0000-0000-0000-00000000aa02","qty":1}]', 'pickup', 'A', '12345678') $$, 'P0003', null, 'out of stock refused');
select throws_ok($$ select public.parts_place_order('[{"id":"00000000-0000-0000-0000-00000000aa03","qty":1}]', 'pickup', 'A', '12345678') $$, 'P0002', null, 'hidden product refused');
create temp table o as select public.parts_place_order('[{"id":"00000000-0000-0000-0000-00000000aa01","qty":2}]', 'shipping', 'A', '12345678', 'Vej 1', '2200', 'København') as id;
select is((select total_ore from public.parts_orders where id = (select id from o)), 2 * 48900 + 4900, 'total = items + shipping');
select is((select payable from public.parts_payment_quote((select id from o))), true, 'customer can pay');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c2';
select is((select count(*) from public.parts_orders), 0::bigint, 'other customers do not see the order');
reset role;

-- Server records a reservation: order becomes paid. Admin cannot mark ready before capture.
insert into public.parts_order_payments (order_id, partner_id, reference, msn, credential_set, environment, amount_ore)
select id, '00000000-0000-0000-0000-0000000000f1', 'rnmp-test-1', '123456', 'main', 'test', 102700 from o;
select public.record_parts_payment_state('rnmp-test-1', 'authorized', 102700, 0, 0, 0);
select is((select status from public.parts_orders where id = (select id from o)), 'paid', 'reserved payment marks order paid');
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select lives_ok(format($$ select public.admin_update_parts_order(%L, 'ordered', 'MS-1') $$, (select id from o)), 'admin marks ordered at supplier');
select throws_ok(format($$ select public.admin_update_parts_order(%L, 'shipped') $$, (select id from o)), 'P0001', null, 'cannot ship before money is taken');
reset role;

select * from finish();
rollback;
