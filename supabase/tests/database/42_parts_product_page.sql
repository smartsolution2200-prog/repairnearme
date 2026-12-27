-- Webshop: what a product page may show.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path to public, extensions;
select plan(8);

insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a1', 'admin@test.dk');
insert into public.user_roles (user_id, role_code) values ('00000000-0000-0000-0000-0000000000a1', 'admin');
insert into public.partners (id, legal_name, display_name, cvr, email, status)
values ('00000000-0000-0000-0000-0000000000f1', 'Shop ApS', 'Shop', '12345678', 'shop@test.dk', 'approved');
insert into public.partner_payment_settings (partner_id, mobilepay_enabled, mobilepay_msn) values ('00000000-0000-0000-0000-0000000000f1', true, '123456');
insert into public.parts_categories (id, parent_id, name, depth, position, selected) values
  ('zz-top', null, 'Parts', 0, 1, true), ('zz-sub', 'zz-top', 'Screens', 1, 1, false), ('zz-off', null, 'Off', 0, 2, false);
insert into public.parts_products (id, supplier_id, sku, name, category_ids, cost_cents, in_stock, description, details) values
  ('00000000-0000-0000-0000-00000000aa01', '990001', 'T1', 'Zzq screen', '{zz-top,zz-sub}', 1000, true, 'With frame', '{"color": "Black"}'),
  ('00000000-0000-0000-0000-00000000aa02', '990002', 'T2', 'Zzq off', '{zz-off}', 1000, true, 'Secret', '{}');

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000a1", "role": "authenticated"}';
select public.admin_save_parts_credentials('v1:a:b:c', 'ab12', true);
select public.admin_save_parts_settings(true, '00000000-0000-0000-0000-0000000000f1', 3000, null, 7.5, 2500, false, true, false, null, null, null);

set local role anon;
set local request.jwt.claim.sub = '';
set local request.jwt.claims = '{"role": "anon"}';
select results_eq($$ select name, description, details ->> 'color', category_id, own from public.parts_product('00000000-0000-0000-0000-00000000aa01') $$,
  $$ values ('Zzq screen'::text, 'With frame'::text, 'Black'::text, 'zz-sub'::text, false) $$, 'a visitor sees the text, details and the narrowest category');
select is((select price_ore from public.parts_product('00000000-0000-0000-0000-00000000aa01')),
  (select price_ore from public.parts_catalog(null, null, array['00000000-0000-0000-0000-00000000aa01']::uuid[], 1, 0)), 'the same price as in the list');
select is_empty($$ select 1 from public.parts_product('00000000-0000-0000-0000-00000000aa02') $$, 'nothing outside the categories we sell');
select is_empty($$ select 1 from public.parts_product(null) $$, 'nothing without an id');
select throws_ok($$ select description from public.parts_products $$, '42501', null, 'the table itself stays closed');
reset role;
insert into public.parts_product_overrides (product_id, hidden) values ('00000000-0000-0000-0000-00000000aa01', true);
set local role anon;
select is_empty($$ select 1 from public.parts_product('00000000-0000-0000-0000-00000000aa01') $$, 'nothing for a hidden item');
reset role;
delete from public.parts_product_overrides where product_id = '00000000-0000-0000-0000-00000000aa01';
update public.parts_shop_settings set enabled = false where true;
set local role anon;
select is_empty($$ select 1 from public.parts_product('00000000-0000-0000-0000-00000000aa01') $$, 'nothing while the shop is hidden');
reset role;
select throws_ok($$ update public.parts_products set description = repeat('x', 4001) where supplier_id = '990001' $$, '23514', null, 'the text has a limit');

select * from finish();
rollback;
