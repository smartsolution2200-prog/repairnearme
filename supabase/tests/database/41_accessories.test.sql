-- Webshop: accessories with a fixed price, not tied to MobileSentrix.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path to public, extensions;
select plan(7);

insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a1', 'admin@test.dk'), ('00000000-0000-0000-0000-0000000000c1', 'cust@test.dk');
insert into public.user_roles (user_id, role_code) values ('00000000-0000-0000-0000-0000000000a1', 'admin');
insert into public.partners (id, legal_name, display_name, cvr, email, status)
values ('00000000-0000-0000-0000-0000000000f1', 'Shop ApS', 'Shop', '12345678', 'shop@test.dk', 'approved');
insert into public.partner_payment_settings (partner_id, mobilepay_enabled, mobilepay_msn) values ('00000000-0000-0000-0000-0000000000f1', true, '123456');
insert into public.parts_products (id, supplier_id, sku, name, category_ids, cost_cents, in_stock)
values ('00000000-0000-0000-0000-00000000aa01', 'own-test1', 'ACC-test1', 'Zzqtest cable', '{tilbehor,acc-cables}', 1000, true);
insert into public.parts_product_overrides (product_id, price_ore) values ('00000000-0000-0000-0000-00000000aa01', 12900);
insert into public.parts_categories (id, parent_id, name, depth, position, selected) values
  ('tilbehor', null, 'Tilbehør', 0, -1, true), ('acc-cables', 'tilbehor', 'Kabler', 1, 4, false) on conflict (id) do nothing;
update public.parts_carriers set price_dk_ore = 8000, active = (code = 'ups'), free_from_eur = null where true;

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000a1", "role": "authenticated"}';
select public.admin_save_parts_credentials('v1:a:b:c', 'ab12', true);
select public.admin_save_parts_settings(true, '00000000-0000-0000-0000-0000000000f1', 3000, null, 7.5, 2500, false, true, false, null, null, null);

set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000c1", "role": "authenticated"}';
select is((select price_ore from public.parts_catalog('zzqtest', 'tilbehor', null, 24, 0)), 12900, 'listed under accessories at its own price');
select is((select count(*)::int from public.parts_browse_level('tilbehor') where id = 'acc-cables'), 1, 'the menu shows the accessory categories');
select lives_ok($$ select public.parts_place_order('[{"id": "00000000-0000-0000-0000-00000000aa01", "qty": 2}]', 'shipping',
  'Anna Test', '+4512345678', 'Vej 1', '2200', 'København', 'cust@test.dk', 'Vej 1', '2200', 'København', null, null, 'DK', null, 'ups') $$, 'a customer can order it');
select throws_ok($$ update public.parts_products set cost_cents = 100 $$, '42501', null, 'customers cannot change the price');
reset role;
select is((select total_ore from public.parts_orders where customer_id = '00000000-0000-0000-0000-0000000000c1'), 2 * 12900 + 8000, 'price times quantity plus shipping');
select is((select direct from public.parts_order_items where supplier_id = 'own-test1'), false, 'not marked to ship from MobileSentrix');
update public.parts_order_items set direct = true where supplier_id = 'own-test1';
select is((select direct from public.parts_order_items where supplier_id = 'own-test1'), false, 'and cannot be switched to it');

select * from finish();
rollback;
