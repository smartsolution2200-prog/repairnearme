-- Webshop categories listed for search engines.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path to public, extensions;
select plan(6);

insert into public.partners (id, legal_name, display_name, cvr, email, status)
values ('00000000-0000-0000-0000-0000000000f1', 'Shop ApS', 'Shop', '12345678', 'shop@test.dk', 'approved');
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a1', 'admin@test.dk');
insert into public.user_roles (user_id, role_code) values ('00000000-0000-0000-0000-0000000000a1', 'admin');
insert into public.partner_payment_settings (partner_id, mobilepay_enabled, mobilepay_msn) values ('00000000-0000-0000-0000-0000000000f1', true, '123456');
insert into public.parts_categories (id, parent_id, name, depth, selected) values
  ('zz0', null, 'Replacement Parts', 0, false),
  ('zz1', 'zz0', 'Apple', 1, false),
  ('zz2', 'zz1', 'iPhone', 2, true),
  ('zz3', 'zz2', 'iPhone 13', 3, false),
  ('zz4', 'zz2', 'iPhone 14 (no parts)', 3, false),
  ('zz5', 'zz2', 'iPhone 15 (only hidden)', 3, false),
  ('zz6', 'zz1', 'iPad (not chosen)', 2, false);
insert into public.parts_products (id, supplier_id, name, category_ids, cost_cents, in_stock) values
  ('00000000-0000-0000-0000-00000000bb01', 'zzp1', 'Screen 13', '{zz2,zz3}', 4000, true),
  ('00000000-0000-0000-0000-00000000bb02', 'zzp2', 'Screen 15', '{zz2,zz5}', 4000, true),
  ('00000000-0000-0000-0000-00000000bb03', 'zzp3', 'iPad screen', '{zz6}', 4000, true);
insert into public.parts_product_overrides (product_id, hidden) values ('00000000-0000-0000-0000-00000000bb02', true);

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select public.admin_save_parts_credentials('v1:a:b:c', 'ab12', true);
select public.admin_save_parts_settings(false, '00000000-0000-0000-0000-0000000000f1', 3000, null, 7.46, 2500, false, true, false, null, null, null);

set local role anon;
set local request.jwt.claim.sub = '';
select is_empty($$ select id from public.parts_indexable_categories() $$, 'nothing while the shop is closed');

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select public.admin_save_parts_settings(true, '00000000-0000-0000-0000-0000000000f1', 3000, null, 7.46, 2500, false, true, false, null, null, null);

set local role anon;
set local request.jwt.claim.sub = '';
select ok(exists (select 1 from public.parts_indexable_categories() where id = 'zz3'), 'a model with a part is listed');
select ok(exists (select 1 from public.parts_indexable_categories() where id = 'zz2'), 'its series is listed');
select ok(not exists (select 1 from public.parts_indexable_categories() where id in ('zz4', 'zz5')), 'models without visible parts are not');
select ok(not exists (select 1 from public.parts_indexable_categories() where id = 'zz6'), 'a category the admin did not choose is not');
select ok(not exists (select 1 from public.parts_indexable_categories() where id = 'zz0'), 'the top group is not');
select * from finish();
rollback;
