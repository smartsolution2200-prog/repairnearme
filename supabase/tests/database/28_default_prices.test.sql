-- Standard price list: new shops start with it for the repairs they tick, admins change it in bulk and push it. Run with: npm run db:test
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

-- Two test models, one repair, three standard prices.
insert into public.device_models (id, brand_id, device_type_id, slug, name, sort_order)
select v.id, (select id from public.brands where slug = 'apple'), (select id from public.device_types where slug = 'laptop'), v.slug, v.slug, v.s
from (values ('d7000000-0000-0000-0000-000000000001'::uuid, 'dp-test-1', -2), ('d7000000-0000-0000-0000-000000000002'::uuid, 'dp-test-2', -1)) v(id, slug, s);
create temp table _x as
  select 'd7000000-0000-0000-0000-000000000001'::uuid as m1, 'd7000000-0000-0000-0000-000000000002'::uuid as m2,
         (select id from public.service_categories where slug = 'battery-replacement') as cat;
grant all on _x to public;
delete from public.default_model_prices where true;
insert into public.default_model_prices (model_id, category_id, variant, price_ore)
select m1, cat, '', 50000 from _x union all
select m1, cat, 'Original', 100000 from _x union all
select m2, cat, '', 123400 from _x;

insert into auth.users (id, email) values
  ('d1000000-0000-0000-0000-000000000001', 'dp-admin@test.invalid'),
  ('d2000000-0000-0000-0000-000000000002', 'dp-owner@test.invalid'),
  ('d3000000-0000-0000-0000-000000000003', 'dp-other@test.invalid');
insert into public.user_roles (user_id, role_code) values ('d1000000-0000-0000-0000-000000000001', 'admin');

-- A new shop starts with the standard prices.
insert into public.partners (id, legal_name, display_name, cvr, email, contact_name)
values ('d9000000-0000-0000-0000-000000000009', 'Test ApS', 'Test shop', '99887766', 'shop@test.invalid', 'Test');
insert into public.partner_employees (partner_id, user_id, role)
values ('d9000000-0000-0000-0000-000000000009', 'd2000000-0000-0000-0000-000000000002', 'owner');
select is((select count(*)::int from public.partner_model_prices where partner_id = 'd9000000-0000-0000-0000-000000000009'), 0,
  'no prices before the shop has said what it repairs');
set local role authenticated;
set local request.jwt.claims = '{"sub": "d2000000-0000-0000-0000-000000000002", "role": "authenticated"}';
select is(public.set_application_trades('d9000000-0000-0000-0000-000000000009', array['tiling', 'battery-replacement'], 25), 2, 'the ticked repairs are saved');
reset role;
select is((select count(*)::int from public.partner_model_prices where partner_id = 'd9000000-0000-0000-0000-000000000009'), 3,
  'a new shop gets the standard prices');
select is((select price_from_ore from public.partner_services ps join _x on ps.category_id = _x.cat
           where ps.partner_id = 'd9000000-0000-0000-0000-000000000009'), 50000, 'its "from" price follows');

set local role authenticated;
-- Shop owner: can change its own price, fill missing, but not replace or touch the standard list.
set local request.jwt.claims = '{"sub": "d2000000-0000-0000-0000-000000000002", "role": "authenticated"}';
update public.partner_model_prices set price_ore = 45000
 where partner_id = 'd9000000-0000-0000-0000-000000000009' and model_id = (select m1 from _x) and variant = '';
select is((select count(*)::int from public.default_model_prices), 3, 'shops can read the standard list');
update public.default_model_prices set price_ore = 1 where true;
select is((select count(*)::int from public.default_model_prices where price_ore = 1), 0, 'shops cannot change the standard list');
select throws_ok($$select public.bulk_update_default_prices(null, null, null, 'percent', 10)$$, '42501', null, 'shops cannot bulk change');
select throws_ok($$select public.apply_default_prices('d9000000-0000-0000-0000-000000000009', 'replace')$$, '42501', null, 'shops cannot replace');
select throws_ok($$select public.apply_default_prices(null, 'missing')$$, '42501', null, 'shops cannot push to all shops');
select is(public.apply_default_prices('d9000000-0000-0000-0000-000000000009', 'missing'), 0, 'fill missing adds nothing when complete');

set local request.jwt.claims = '{"sub": "d3000000-0000-0000-0000-000000000003", "role": "authenticated"}';
select throws_ok($$select public.apply_default_prices('d9000000-0000-0000-0000-000000000009', 'missing')$$, '42501', null, 'strangers cannot fill a shop');
select is((select count(*)::int from public.default_price_list(null, null, null, null, 100, 0)), 3, 'list works for any signed-in user');

-- Admin.
set local request.jwt.claims = '{"sub": "d1000000-0000-0000-0000-000000000001", "role": "authenticated"}';
select is(public.bulk_update_default_prices(null, null, (select cat from _x), 'percent', 10), 3, '+10 % changes three prices');
select results_eq($$select price_ore from public.default_model_prices order by price_ore$$,
  $$values (55000), (110000), (135700)$$, '+10 % rounded to whole kroner');
select is(public.bulk_update_default_prices(null, null, null, 'add', -100, true), 3, '-100 kr ending in 9');
select results_eq($$select price_ore from public.default_model_prices order by price_ore$$,
  $$values (44900), (99900), (125900)$$, 'prices end in 9');
select is(public.bulk_update_default_prices(null, null, null, 'set', 600), 3, 'fixed price');
select throws_ok($$select public.bulk_update_default_prices(null, null, null, 'percent', -95)$$, '22023', null, 'refuses -95 %');

select is(public.apply_default_prices('d9000000-0000-0000-0000-000000000009', 'missing'), 0, 'missing keeps the shop prices');
select is((select price_ore from public.partner_model_prices where partner_id = 'd9000000-0000-0000-0000-000000000009'
            and model_id = (select m1 from _x) and variant = ''), 45000, 'shop override kept');
select is(public.apply_default_prices('d9000000-0000-0000-0000-000000000009', 'replace'), 3, 'replace overwrites');
select is((select count(*)::int from public.partner_model_prices where partner_id = 'd9000000-0000-0000-0000-000000000009' and price_ore = 60000), 3,
  'shop now has the standard prices');

update public.default_model_prices set price_ore = 77700 where model_id = (select m2 from _x);
select is(public.copy_partner_prices_to_default('d9000000-0000-0000-0000-000000000009'), 3, 'copy shop prices to standard');
select is((select price_ore from public.default_model_prices where model_id = (select m2 from _x)), 60000, 'standard follows the shop');

-- Another trade never gets phone repairs or prices, not even when sent to all shops.
reset role;
insert into public.partners (id, legal_name, display_name, cvr, email, contact_name)
values ('d8000000-0000-0000-0000-000000000008', 'Tiler ApS', 'Tiler', '99887755', 'tiler@test.invalid', 'Test');
insert into public.partner_employees (partner_id, user_id, role)
values ('d8000000-0000-0000-0000-000000000008', 'd3000000-0000-0000-0000-000000000003', 'owner');
set local role authenticated;
set local request.jwt.claims = '{"sub": "d3000000-0000-0000-0000-000000000003", "role": "authenticated"}';
select is(public.set_application_trades('d8000000-0000-0000-0000-000000000008', array['tiling'], 25), 1, 'the tiler ticks tiling');
set local request.jwt.claims = '{"sub": "d1000000-0000-0000-0000-000000000001", "role": "authenticated"}';
select lives_ok($$select public.apply_default_prices(null, 'missing')$$, 'admin sends missing prices to all shops');
select lives_ok($$select public.apply_default_prices(null, 'replace')$$, 'admin sends all prices to all shops');
reset role;
select is((select count(*)::int from public.partner_model_prices where partner_id = 'd8000000-0000-0000-0000-000000000008'), 0, 'the tiler has no phone prices');
select results_eq($$select c.slug from public.partner_services s join public.service_categories c on c.id = s.category_id
  where s.partner_id = 'd8000000-0000-0000-0000-000000000008' and s.active$$, $$values ('tiling'::text)$$, 'the tiler only does tiling');

select * from finish();
rollback;
