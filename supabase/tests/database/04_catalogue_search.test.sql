-- Catalogue access and the public partner search function.
-- Run with: npm run db:test  (needs local Supabase running in Docker)
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'customer@test.invalid'),
  ('55555555-5555-5555-5555-555555555555', 'admin@test.invalid');
insert into public.user_roles (user_id, role_code)
  values ('55555555-5555-5555-5555-555555555555', 'admin');

insert into public.service_categories (slug, name_da, name_en, active) values
  ('test-active-category', 'Test aktiv', 'Test active', true),
  ('test-inactive-category', 'Test inaktiv', 'Test inactive', false);

-- Search fixtures (fictional test partners, rolled back at the end).
-- P1 approved, exact address shown, at the search point.
-- P2 approved, exact address hidden, about 1.6 km away.
-- P3 pending, at the search point (must never appear).
-- P4 approved, shop about 31 km away, but its service area covers the point.
-- P5 approved, about 156 km away, no service area (must not appear).
insert into public.partners (id, legal_name, display_name, cvr, email, status) values
  ('d0000000-0000-0000-0000-000000000001', 'Test P1 ApS', 'Test P1', '10000001', 'p1@test.invalid', 'approved'),
  ('d0000000-0000-0000-0000-000000000002', 'Test P2 ApS', 'Test P2', '10000002', 'p2@test.invalid', 'approved'),
  ('d0000000-0000-0000-0000-000000000003', 'Test P3 ApS', 'Test P3', '10000003', 'p3@test.invalid', 'pending'),
  ('d0000000-0000-0000-0000-000000000004', 'Test P4 ApS', 'Test P4', '10000004', 'p4@test.invalid', 'approved'),
  ('d0000000-0000-0000-0000-000000000005', 'Test P5 ApS', 'Test P5', '10000005', 'p5@test.invalid', 'approved');

insert into public.partner_locations (partner_id, street, postcode, city, location, show_exact_address) values
  ('d0000000-0000-0000-0000-000000000001', 'Testvej 1', '1550', 'København V',
   extensions.st_setsrid(extensions.st_makepoint(12.5683, 55.6761), 4326)::extensions.geography, true),
  ('d0000000-0000-0000-0000-000000000002', 'Hemmeligvej 2', '2100', 'København Ø',
   extensions.st_setsrid(extensions.st_makepoint(12.5912, 55.6834), 4326)::extensions.geography, false),
  ('d0000000-0000-0000-0000-000000000003', 'Testvej 3', '1550', 'København V',
   extensions.st_setsrid(extensions.st_makepoint(12.5683, 55.6761), 4326)::extensions.geography, true),
  ('d0000000-0000-0000-0000-000000000004', 'Testvej 4', '4000', 'Roskilde',
   extensions.st_setsrid(extensions.st_makepoint(12.0803, 55.6415), 4326)::extensions.geography, true),
  ('d0000000-0000-0000-0000-000000000005', 'Testvej 5', '8000', 'Aarhus C',
   extensions.st_setsrid(extensions.st_makepoint(10.2039, 56.1629), 4326)::extensions.geography, true);

insert into public.service_areas (partner_id, center, radius_km) values
  ('d0000000-0000-0000-0000-000000000004',
   extensions.st_setsrid(extensions.st_makepoint(12.5683, 55.6761), 4326)::extensions.geography, 10);

-- Catalogue: anonymous visitor ------------------------------------------------------
set local role anon;
set local request.jwt.claims = '{"role": "anon"}';

select ok(exists (select 1 from public.service_categories where slug = 'test-active-category'),
  'anon can read active categories');
select ok(not exists (select 1 from public.service_categories where slug = 'test-inactive-category'),
  'anon cannot read inactive categories');
select throws_ok(
  $$insert into public.service_categories (slug, name_da, name_en) values ('anon-cat', 'x', 'x')$$,
  '42501', null, 'anon cannot add categories');

-- Search: anonymous visitor ---------------------------------------------------------
select results_eq(
  'select partner_id from public.search_partners_near(55.6761, 12.5683, 5) order by partner_id',
  $$values ('d0000000-0000-0000-0000-000000000001'::uuid),
           ('d0000000-0000-0000-0000-000000000002'::uuid),
           ('d0000000-0000-0000-0000-000000000004'::uuid)$$,
  'search returns approved partners in range or whose service area covers the point');
select is(
  (select partner_id from public.search_partners_near(55.6761, 12.5683, 5) limit 1),
  'd0000000-0000-0000-0000-000000000001'::uuid, 'results are ordered by distance');
select is(
  (select distance_km from public.search_partners_near(55.6761, 12.5683, 5)
   where partner_id = 'd0000000-0000-0000-0000-000000000001'),
  0::double precision, 'distance is 0 for a shop at the search point');
select is(
  (select street from public.search_partners_near(55.6761, 12.5683, 5)
   where partner_id = 'd0000000-0000-0000-0000-000000000001'),
  'Testvej 1', 'street is shown when the partner allows it');
select is(
  (select street from public.search_partners_near(55.6761, 12.5683, 5)
   where partner_id = 'd0000000-0000-0000-0000-000000000002'),
  null::text, 'street is hidden when the partner does not allow it');
select is(
  (select array[latitude, longitude] from public.search_partners_near(55.6761, 12.5683, 5)
   where partner_id = 'd0000000-0000-0000-0000-000000000002'),
  array[55.68, 12.59]::double precision[], 'hidden location is rounded to 2 decimals');
select is(
  (select is_exact_location from public.search_partners_near(55.6761, 12.5683, 5)
   where partner_id = 'd0000000-0000-0000-0000-000000000002'),
  false, 'hidden location is flagged as approximate');
select throws_ok('select * from public.search_partners_near(95, 12.5683, 5)',
  '22023', null, 'invalid latitude is rejected');
select throws_ok('select * from public.search_partners_near(55.6761, 12.5683, 0)',
  '22023', null, 'radius 0 is rejected');

-- Catalogue: customer and admin -----------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';
select throws_ok(
  $$insert into public.service_categories (slug, name_da, name_en) values ('customer-cat', 'x', 'x')$$,
  '42501', null, 'customer cannot add categories');

set local request.jwt.claims = '{"sub": "55555555-5555-5555-5555-555555555555", "role": "authenticated"}';
select lives_ok(
  $$insert into public.service_categories (slug, name_da, name_en) values ('admin-cat', 'Admin', 'Admin')$$,
  'admin can add categories');
select ok(exists (select 1 from public.service_categories where slug = 'test-inactive-category'),
  'admin can read inactive categories');

reset role;
select * from finish();
rollback;
