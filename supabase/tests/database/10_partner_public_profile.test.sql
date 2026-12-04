-- Public partner profile (Phase 2 step 5). Run with: npm run db:test
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into public.partners (id, legal_name, display_name, cvr, email, phone, website, description, status) values
  ('e0000000-0000-0000-0000-0000000000a1', 'Shown ApS', 'Shown Shop', '34000001', 'shown@test.invalid', '+45 11 11 11 11', 'https://shown.test', 'We fix screens', 'approved'),
  ('e0000000-0000-0000-0000-0000000000a2', 'Hidden ApS', 'Hidden Shop', '34000002', 'hidden@test.invalid', null, null, null, 'approved'),
  ('e0000000-0000-0000-0000-0000000000a3', 'Pending ApS', 'Pending Shop', '34000003', 'pending@test.invalid', null, null, null, 'pending');
insert into public.partner_locations (partner_id, street, postcode, city, location, show_exact_address) values
  ('e0000000-0000-0000-0000-0000000000a1', 'Nørrebrogade 1', '2200', 'København N', 'SRID=4326;POINT(12.55 55.69)', true),
  ('e0000000-0000-0000-0000-0000000000a2', 'Hemmeligvej 2', '2100', 'København Ø', 'SRID=4326;POINT(12.57 55.70)', false);
insert into public.service_areas (partner_id, center, radius_km, active) values
  ('e0000000-0000-0000-0000-0000000000a1', 'SRID=4326;POINT(12.55 55.69)', 10, true),
  ('e0000000-0000-0000-0000-0000000000a1', 'SRID=4326;POINT(12.55 55.69)', 25, false);
insert into public.partner_opening_hours (partner_id, weekday, closed, opens_at, closes_at) values
  ('e0000000-0000-0000-0000-0000000000a1', 2, false, '10:00', '17:30'),
  ('e0000000-0000-0000-0000-0000000000a1', 1, false, '09:00', '17:00'),
  ('e0000000-0000-0000-0000-0000000000a1', 7, true, null, null);

set local role anon;
select results_eq(
  $$select display_name, description, street, postcode, city, service_radius_km
    from public.partner_public_profile('e0000000-0000-0000-0000-0000000000a1')$$,
  $$values ('Shown Shop', 'We fix screens', 'Nørrebrogade 1', '2200', 'København N', 10::numeric)$$,
  'a visitor sees an approved partner with its street when it is shown, and only the active radius');
select is(
  (select opening_hours from public.partner_public_profile('e0000000-0000-0000-0000-0000000000a1')),
  '[{"weekday": 1, "closed": false, "opens_at": "09:00", "closes_at": "17:00"},
    {"weekday": 2, "closed": false, "opens_at": "10:00", "closes_at": "17:30"},
    {"weekday": 7, "closed": true, "opens_at": null, "closes_at": null}]'::jsonb,
  'opening hours come in weekday order');
select results_eq(
  $$select street is null, postcode, city, service_radius_km is null, opening_hours
    from public.partner_public_profile('e0000000-0000-0000-0000-0000000000a2')$$,
  $$values (true, '2100', 'København Ø', true, '[]'::jsonb)$$,
  'a hidden street stays hidden; no hours and no area give empty values');
select is_empty($$select 1 from public.partner_public_profile('e0000000-0000-0000-0000-0000000000a3')$$,
  'a pending partner has no public profile');
select is_empty($$select 1 from public.partner_public_profile('e0000000-0000-0000-0000-0000000000ff')$$,
  'an unknown partner has no public profile');
select ok(
  not exists (select 1 from information_schema.parameters
              where specific_schema = 'public' and specific_name like 'partner\_public\_profile%'
                and parameter_name in ('email', 'phone', 'website', 'cvr', 'legal_name')),
  'the profile has no contact or company details');
reset role;
select * from finish();
rollback;
