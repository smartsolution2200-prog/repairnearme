-- Webshop: private customers in other EU countries, with Danish VAT and a yearly limit.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path to public, extensions;
select plan(15);

insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a1', 'admin@test.dk'), ('00000000-0000-0000-0000-0000000000c1', 'cust@test.dk');
insert into public.user_roles (user_id, role_code) values ('00000000-0000-0000-0000-0000000000a1', 'admin');
insert into public.partners (id, legal_name, display_name, cvr, email, status)
values ('00000000-0000-0000-0000-0000000000f1', 'Shop ApS', 'Shop', '12345678', 'shop@test.dk', 'approved');
insert into public.partner_payment_settings (partner_id, mobilepay_enabled, mobilepay_msn) values ('00000000-0000-0000-0000-0000000000f1', true, '123456');
insert into public.parts_categories (id, name, selected) values ('t10', 'Test phone', true);
insert into public.parts_products (id, supplier_id, name, category_ids, cost_cents, in_stock)
values ('00000000-0000-0000-0000-00000000aa01', 't501', 'Zzqtest screen', '{t10}', 4000, true);
update public.parts_carriers set price_dk_ore = 8000, price_eu_ore = 15000 where code = 'ups';
update public.parts_carriers set active = (code = 'ups'), free_from_eur = null;

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select public.admin_save_parts_credentials('v1:a:b:c', 'ab12', true);
select public.admin_save_parts_settings(true, '00000000-0000-0000-0000-0000000000f1', 3000, null, 7.5, 2500, false, false, false, null, null, null);
select public.admin_save_parts_eu_private_limit(10000);

create function pg_temp.buy(p_country text, p_qty integer default 1, p_vat text default null) returns uuid language sql as $$
  select public.parts_place_order(jsonb_build_array(jsonb_build_object('id', '00000000-0000-0000-0000-00000000aa01', 'qty', p_qty)), 'shipping',
    'Anna Test', '+4915112345678', 'Weg 1', '10115', 'Berlin', 'cust@test.dk', 'Weg 1', '10115', 'Berlin', null, null, p_country, p_vat, 'ups');
$$;

set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select is((select eu_private_enabled from public.parts_shop_public()), true, 'offered with a limit and an EU price');
select lives_ok($$ select pg_temp.buy('DE') $$, 'a private customer in Germany can order');
select is((select count(*) from public.parts_orders where ship_country = 'DE' and vat_bp = 2500 and shipping_ore = 15000 and not reverse_charge
             and buyer_company is null and total_ore = subtotal_ore + 15000), 1::bigint, 'Danish VAT and the EU shipping price');
select throws_ok($$ select pg_temp.buy('US') $$, '22023', null, 'not outside the EU');
select throws_ok($$ select pg_temp.buy('DE', 1, 'DE123456789') $$, '22023', null, 'a company order is refused while reverse charge is off');
select throws_ok($$ select public.admin_save_parts_eu_private_limit(1) $$, '42501', null, 'customers cannot change the limit');
select throws_ok($$ select * from public.admin_parts_eu_private_sales() $$, '42501', null, 'customers cannot read the sales');

set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select is((select this_year_ore from public.admin_parts_eu_private_sales()),
          (select round(total_ore * 10000.0 / 12500)::bigint from public.parts_orders where ship_country = 'DE'), 'counted ex VAT');
select public.admin_save_parts_eu_private_limit(100);
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select throws_ok($$ select pg_temp.buy('FR', 2) $$, 'P0004', null, 'an order that passes the limit is refused');
select is((select count(*) from public.parts_orders where ship_country = 'FR'), 0::bigint, 'and leaves nothing behind');

-- An unpaid order counts for one day; a year over the limit also closes the next one.
reset role;
update public.parts_orders set created_at = now() - interval '2 days' where ship_country = 'DE';
select is(private.parts_eu_private_sales_ore(extract(year from (now() - interval '2 days') at time zone 'Europe/Copenhagen')::integer), 0::bigint, 'an old unpaid order does not count');
update public.parts_orders set status = 'paid', created_at = now() - interval '1 year', subtotal_ore = 9000000, total_ore = 9015000 where ship_country = 'DE';
set local role authenticated;
select is((select eu_private_enabled from public.parts_shop_public()), false, 'last year over the limit: not offered');

set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select public.admin_save_parts_eu_private_limit(null);
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select throws_ok($$ select pg_temp.buy('DE') $$, '22023', null, 'no limit set: no private sales abroad');
select is((select eu_private_enabled from public.parts_shop_public()), false, 'and not offered');
select lives_ok($$ select public.parts_place_order('[{"id":"00000000-0000-0000-0000-00000000aa01","qty":1}]', 'shipping', 'Test', '12345678', 'Vej 1', '2200', 'Kbh', 'cust@test.dk', 'Vej 1', '2200', 'Kbh') $$, 'Danish orders are not affected');
select * from finish();
rollback;
