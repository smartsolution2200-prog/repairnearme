-- Admin: hidden parts and manual prices in the webshop.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path to public, extensions;
select plan(19);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'admin@test.dk'),
  ('00000000-0000-0000-0000-0000000000c1', 'cust@test.dk'),
  ('00000000-0000-0000-0000-0000000000b1', 'staff@test.dk');
insert into public.user_roles (user_id, role_code) values ('00000000-0000-0000-0000-0000000000a1', 'admin');
insert into public.partners (id, legal_name, display_name, cvr, email, status)
values ('00000000-0000-0000-0000-0000000000f1', 'Shop ApS', 'Shop', '12345678', 'shop@test.dk', 'approved');
insert into public.partner_employees (partner_id, user_id, role) values ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000b1', 'owner');
insert into public.partner_payment_settings (partner_id, mobilepay_enabled, mobilepay_msn) values ('00000000-0000-0000-0000-0000000000f1', true, '123456');
insert into public.parts_categories (id, name, selected) values ('t10', 'Test phone', true);
insert into public.parts_products (id, supplier_id, sku, name, category_ids, cost_cents, in_stock) values
  ('00000000-0000-0000-0000-00000000aa01', 't501', 'TSTA', 'Zzqtest screen one', '{t10}', 4000, true),
  ('00000000-0000-0000-0000-00000000aa02', 't502', 'TSTB', 'Zzqtest screen two', '{t10}', 4000, true);
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select public.admin_save_parts_settings(true, '00000000-0000-0000-0000-0000000000f1', 3000, null, 7.46, 2500, false, true, false, null, null, null);
select public.admin_save_parts_credentials('v1:a:b:c', 'ab12', true);

-- Only admins.
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select throws_ok($$ select public.admin_set_part_hidden('00000000-0000-0000-0000-00000000aa01', true) $$, '42501', null, 'customer cannot hide');
select throws_ok($$ select public.admin_set_part_price('00000000-0000-0000-0000-00000000aa01', 100, null) $$, '42501', null, 'customer cannot change a price');
select throws_ok($$ select * from public.admin_part_overrides(null, 'hidden') $$, '42501', null, 'customer cannot list hidden parts');
select throws_ok($$ select * from public.parts_product_overrides $$, '42501', null, 'the table itself is closed');
select is((select count(*) from public.parts_catalog('zzqtest')), 2::bigint, 'both parts for sale');

-- Hide one, price the other.
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select lives_ok($$ select public.admin_set_part_hidden('00000000-0000-0000-0000-00000000aa01', true) $$, 'admin hides');
select lives_ok($$ select public.admin_set_part_price('00000000-0000-0000-0000-00000000aa02', 19950, 10000) $$, 'admin sets a price');
select throws_ok($$ select public.admin_set_part_price('00000000-0000-0000-0000-00000000aa02', 5, null) $$, '23514', null, 'a price under 1 kr is refused');
select is((select count(*) from public.parts_catalog('zzqtest')), 2::bigint, 'admin still sees the hidden part');
select is((select count(*) from public.parts_catalog(null, null, array['00000000-0000-0000-0000-00000000aa01'::uuid])), 0::bigint, 'nobody can put it in an order');

set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select is((select array_agg(sku) from public.parts_catalog('zzqtest')), array['TSTB'], 'customer does not find the hidden part');
select throws_ok($$ select public.parts_place_order('[{"id":"00000000-0000-0000-0000-00000000aa01","qty":1}]', 'pickup', 'Test', '12345678', p_email => 'a@test.dk', p_bill_address => 'Vej 1', p_bill_postcode => '2200', p_bill_city => 'Kbh') $$, 'P0002', null, 'a hidden part cannot be ordered');
select is((select price_ore from public.parts_catalog('zzqtest')), 19950, 'customer pays the manual price');
select lives_ok($$ select public.parts_place_order('[{"id":"00000000-0000-0000-0000-00000000aa02","qty":2}]', 'pickup', 'Test', '12345678', p_email => 'a@test.dk', p_bill_address => 'Vej 1', p_bill_postcode => '2200', p_bill_city => 'Kbh') $$, 'order at the manual price');
select is((select total_ore from public.parts_orders where customer_id = '00000000-0000-0000-0000-0000000000c1'), 39900, 'the order total uses it');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select is((select price_ex_vat_ore from public.parts_catalog('zzqtest')), 10000, 'trade customers get the trade price, ex VAT');
reset role;

-- The sync rewrites the product row; hidden flag and price stay.
insert into public.parts_products (supplier_id, sku, name, category_ids, cost_cents, in_stock, active)
values ('t501', 'TSTA', 'Zzqtest screen one', '{t10}', 5000, true, true)
on conflict (supplier_id) do update set cost_cents = excluded.cost_cents, active = true, synced_at = now();
select is((select hidden from public.parts_product_overrides where product_id = '00000000-0000-0000-0000-00000000aa01'), true, 'still hidden after a sync');
select is((select count(*) from public.audit_logs where action in ('parts_product.hide', 'parts_product.price') and actor_id = '00000000-0000-0000-0000-0000000000a1'), 2::bigint, 'each change is in the audit log');

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select public.admin_set_part_price('00000000-0000-0000-0000-00000000aa02', null, null);
-- 40.00 EUR * 7.46 * 1.30 * 1.25 = 484.90 -> 485 kr.
select is((select price_ore from public.parts_catalog(null, null, array['00000000-0000-0000-0000-00000000aa02'::uuid])), 48500, 'back to the automatic price');
reset role;
select * from finish();
rollback;
