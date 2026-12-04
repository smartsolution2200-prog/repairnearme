-- Partner repair services, prices and brands (Phase 2 step 3), and the
-- public partner_offers() summary. Run with: npm run db:test
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email) values
  ('c1000000-0000-0000-0000-000000000001', 'svc-owner@test.invalid'),
  ('c2000000-0000-0000-0000-000000000002', 'svc-tech@test.invalid'),
  ('c3000000-0000-0000-0000-000000000003', 'svc-other@test.invalid');
insert into public.partners (id, legal_name, display_name, cvr, email, status) values
  ('c0000000-0000-0000-0000-0000000000aa', 'Svc ApS', 'Svc Shop', '32000001', 'svc@test.invalid', 'approved'),
  ('c0000000-0000-0000-0000-0000000000bb', 'Wait ApS', 'Wait Shop', '32000002', 'wait@test.invalid', 'pending');
insert into public.partner_employees (partner_id, user_id, role) values
  ('c0000000-0000-0000-0000-0000000000aa', 'c1000000-0000-0000-0000-000000000001', 'owner'),
  ('c0000000-0000-0000-0000-0000000000aa', 'c2000000-0000-0000-0000-000000000002', 'technician'),
  ('c0000000-0000-0000-0000-0000000000bb', 'c1000000-0000-0000-0000-000000000001', 'owner');

-- The owner sets services, prices and brands.
set local role authenticated;
set local request.jwt.claims = '{"sub": "c1000000-0000-0000-0000-000000000001", "role": "authenticated"}';
select lives_ok(
  $$insert into public.partner_services (partner_id, category_id, price_from_ore, duration_minutes)
    select 'c0000000-0000-0000-0000-0000000000aa', id,
           case slug when 'screen-replacement' then 49900 end,
           case slug when 'screen-replacement' then 60 end
    from public.service_categories where slug in ('screen-replacement', 'battery-replacement')
    on conflict (partner_id, category_id) do update
      set price_from_ore = excluded.price_from_ore, duration_minutes = excluded.duration_minutes,
          active = true$$,
  'the owner can add services with and without a price');
select lives_ok(
  $$insert into public.partner_brands (partner_id, brand_id)
    select 'c0000000-0000-0000-0000-0000000000aa', id from public.brands where slug in ('apple', 'samsung')
    on conflict do nothing$$,
  'the owner can choose brands');
select lives_ok(
  $$insert into public.partner_services (partner_id, category_id, price_from_ore)
    select 'c0000000-0000-0000-0000-0000000000bb', id, 30000 from public.service_categories
    where slug = 'screen-replacement'$$,
  'a pending partner can prepare its services');
select throws_ok(
  $$insert into public.partner_services (partner_id, category_id, price_from_ore)
    select 'c0000000-0000-0000-0000-0000000000aa', id, -1 from public.service_categories
    where slug = 'camera'$$,
  '23514', null, 'a negative price is refused');

-- Turning a service off keeps the row but hides it from the public.
select lives_ok(
  $$update public.partner_services set active = false
    where partner_id = 'c0000000-0000-0000-0000-0000000000aa'
      and category_id = (select id from public.service_categories where slug = 'battery-replacement')$$,
  'the owner can switch a service off');

-- Technician: reads, cannot write.
set local request.jwt.claims = '{"sub": "c2000000-0000-0000-0000-000000000002", "role": "authenticated"}';
select results_eq(
  $$select count(*)::int from public.partner_services where partner_id = 'c0000000-0000-0000-0000-0000000000aa'$$,
  $$values (2)$$, 'a technician sees the services');
select is_empty(
  $$update public.partner_services set price_from_ore = 1
    where partner_id = 'c0000000-0000-0000-0000-0000000000aa' returning 1$$,
  'a technician cannot change prices');
select throws_ok(
  $$insert into public.partner_brands (partner_id, brand_id)
    select 'c0000000-0000-0000-0000-0000000000aa', id from public.brands where slug = 'nokia'$$,
  '42501', null, 'a technician cannot add brands');

-- Others: nothing.
set local request.jwt.claims = '{"sub": "c3000000-0000-0000-0000-000000000003", "role": "authenticated"}';
select is_empty(
  $$select 1 from public.partner_services where partner_id = 'c0000000-0000-0000-0000-0000000000aa'$$,
  'another user cannot read the services table');
select throws_ok(
  $$insert into public.partner_services (partner_id, category_id)
    select 'c0000000-0000-0000-0000-0000000000aa', id from public.service_categories where slug = 'camera'$$,
  '42501', null, 'another user cannot add services');

-- Public summary: approved partner only, active services only.
reset role;
set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select throws_ok($$select 1 from public.partner_services$$, '42501', null,
  'visitors cannot read the services table directly');
select results_eq(
  $$select category_slugs, brand_slugs, prices from public.partner_offers(array[
      'c0000000-0000-0000-0000-0000000000aa', 'c0000000-0000-0000-0000-0000000000bb']::uuid[])$$,
  $$values (array['screen-replacement'], array['apple', 'samsung'], '{"screen-replacement": 49900}'::jsonb)$$,
  'visitors see active services, brands and prices of approved partners only');

reset role;
select * from finish();
rollback;
