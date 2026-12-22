-- Admin: own names for parts in the webshop.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path to public, extensions;
select plan(9);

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
select throws_ok($$ select public.admin_set_part_title('00000000-0000-0000-0000-00000000aa01', 'Mine') $$, '42501', null, 'customer cannot rename');

set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select throws_ok($$ select public.admin_set_part_title('00000000-0000-0000-0000-00000000aa01', 'x') $$, '22023', null, 'a one-letter name is refused');
select lives_ok($$ select public.admin_set_part_title('00000000-0000-0000-0000-00000000aa01', '  Zzqtest   iPhone 16 screen ') $$, 'admin renames');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select is((select name from public.parts_catalog(null, null, array['00000000-0000-0000-0000-00000000aa01'::uuid])), 'Zzqtest iPhone 16 screen', 'customers see the new name');
select is((select count(*) from public.parts_catalog('iphone 16 screen')), 1::bigint, 'search finds the new name');
reset role;

-- The sync writes MobileSentrix's name again; ours stays.
insert into public.parts_products (supplier_id, sku, name, category_ids, cost_cents, in_stock, active)
values ('t501', 'TSTA', 'Zzqtest screen one v2', '{t10}', 4000, true, true)
on conflict (supplier_id) do update set name = excluded.name, synced_at = now();
select is((select name from public.parts_products where id = '00000000-0000-0000-0000-00000000aa01'), 'Zzqtest iPhone 16 screen', 'still our name after a sync');
select is((select original_name from public.parts_product_overrides where product_id = '00000000-0000-0000-0000-00000000aa01'), 'Zzqtest screen one v2', 'the new supplier name is kept for undo');

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select public.admin_set_part_title('00000000-0000-0000-0000-00000000aa01', '');
select is((select name from public.parts_products where id = '00000000-0000-0000-0000-00000000aa01'), 'Zzqtest screen one v2', 'back to the supplier name');
reset role;
select is((select count(*) from public.audit_logs where action = 'parts_product.title'), 2::bigint, 'both changes are in the audit log');
select * from finish();
rollback;
