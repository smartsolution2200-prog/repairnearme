-- Partner business settings (Phase 2 step 2): profile, location, service
-- area and opening hours, with the right access per partner role.
-- Run with: npm run db:test
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email) values
  ('b1000000-0000-0000-0000-000000000001', 'set-owner@test.invalid'),
  ('b2000000-0000-0000-0000-000000000002', 'set-tech@test.invalid'),
  ('b3000000-0000-0000-0000-000000000003', 'set-other@test.invalid');
insert into public.partners (id, legal_name, display_name, cvr, email, status, created_by)
  values ('b0000000-0000-0000-0000-0000000000aa', 'Set ApS', 'Set Shop', '31000001', 'set@test.invalid',
          'approved', null);
insert into public.partner_employees (partner_id, user_id, role) values
  ('b0000000-0000-0000-0000-0000000000aa', 'b1000000-0000-0000-0000-000000000001', 'owner'),
  ('b0000000-0000-0000-0000-0000000000aa', 'b2000000-0000-0000-0000-000000000002', 'technician');
insert into public.partner_locations (partner_id, street, postcode, city, location)
  values ('b0000000-0000-0000-0000-0000000000aa', 'Gade 1', '2200', 'København N',
          extensions.st_setsrid(extensions.st_makepoint(12.55, 55.69), 4326)::extensions.geography);

-- The owner edits the profile, address, service area and hours.
set local role authenticated;
set local request.jwt.claims = '{"sub": "b1000000-0000-0000-0000-000000000001", "role": "authenticated"}';
select lives_ok(
  $$update public.partners set display_name = 'Set Shop N', description = 'Phones and tablets',
      offers_pickup = true where id = 'b0000000-0000-0000-0000-0000000000aa'$$,
  'the owner can edit the business profile');
select results_eq(
  $$select display_name, offers_pickup, status::text from public.partners
    where id = 'b0000000-0000-0000-0000-0000000000aa'$$,
  $$values ('Set Shop N', true, 'approved')$$,
  'the profile change is saved and the partner stays approved');
select throws_ok(
  $$update public.partners set cvr = '31000009' where id = 'b0000000-0000-0000-0000-0000000000aa'$$,
  '42501', null, 'the owner cannot change the CVR number');
select lives_ok(
  $$update public.partner_locations set street = 'Gade 2',
      location = 'SRID=4326;POINT(12.56 55.70)'::extensions.geography
    where partner_id = 'b0000000-0000-0000-0000-0000000000aa'$$,
  'the owner can move the shop (coordinates as EWKT text)');
select results_eq(
  $$select street, round(extensions.st_y(location::extensions.geometry)::numeric, 2)
    from public.partner_locations where partner_id = 'b0000000-0000-0000-0000-0000000000aa'$$,
  $$values ('Gade 2', 55.70::numeric)$$, 'the new address and position are saved');
select lives_ok(
  $$insert into public.service_areas (partner_id, center, radius_km)
    values ('b0000000-0000-0000-0000-0000000000aa', 'SRID=4326;POINT(12.56 55.70)', 8)$$,
  'the owner can set a service area');
select lives_ok(
  $$insert into public.partner_opening_hours (partner_id, weekday, closed, opens_at, closes_at)
    select 'b0000000-0000-0000-0000-0000000000aa', d,
           d >= 6, case when d < 6 then time '09:00' end, case when d < 6 then time '17:30' end
    from generate_series(1, 7) d
    on conflict (partner_id, weekday) do update
      set closed = excluded.closed, opens_at = excluded.opens_at, closes_at = excluded.closes_at$$,
  'the owner can save the weekly opening hours');
select lives_ok(
  $$insert into public.partner_opening_hours (partner_id, weekday, closed, opens_at, closes_at)
    values ('b0000000-0000-0000-0000-0000000000aa', 6, false, '10:00', '14:00')
    on conflict (partner_id, weekday) do update
      set closed = excluded.closed, opens_at = excluded.opens_at, closes_at = excluded.closes_at$$,
  'saving again updates the day in place');
select results_eq(
  $$select count(*)::int, count(*) filter (where closed)::int from public.partner_opening_hours
    where partner_id = 'b0000000-0000-0000-0000-0000000000aa'$$,
  $$values (7, 1)$$, 'seven days are stored, only Sunday closed');
select throws_ok(
  $$insert into public.partner_opening_hours (partner_id, weekday, closed, opens_at, closes_at)
    values ('b0000000-0000-0000-0000-0000000000aa', 7, false, '18:00', '09:00')
    on conflict (partner_id, weekday) do update
      set closed = excluded.closed, opens_at = excluded.opens_at, closes_at = excluded.closes_at$$,
  '23514', null, 'closing before opening is refused');
select throws_ok(
  $$insert into public.partner_opening_hours (partner_id, weekday, closed) values
    ('b0000000-0000-0000-0000-0000000000aa', 8, true)$$,
  '23514', null, 'an unknown weekday is refused');

-- A technician can read but not change anything.
set local request.jwt.claims = '{"sub": "b2000000-0000-0000-0000-000000000002", "role": "authenticated"}';
select results_eq(
  $$select count(*)::int from public.partner_opening_hours
    where partner_id = 'b0000000-0000-0000-0000-0000000000aa'$$,
  $$values (7)$$, 'a technician sees the opening hours');
select is_empty(
  $$update public.partners set description = 'hacked'
    where id = 'b0000000-0000-0000-0000-0000000000aa' returning 1$$,
  'a technician cannot edit the business profile');
select is_empty(
  $$update public.partner_opening_hours set closed = true, opens_at = null, closes_at = null
    where partner_id = 'b0000000-0000-0000-0000-0000000000aa' returning 1$$,
  'a technician cannot change the opening hours');
select throws_ok(
  $$insert into public.service_areas (partner_id, center, radius_km)
    values ('b0000000-0000-0000-0000-0000000000aa', 'SRID=4326;POINT(12.56 55.70)', 50)$$,
  '42501', null, 'a technician cannot add a service area');

-- Someone outside the team sees nothing and changes nothing.
set local request.jwt.claims = '{"sub": "b3000000-0000-0000-0000-000000000003", "role": "authenticated"}';
select is_empty(
  $$select 1 from public.partner_opening_hours where partner_id = 'b0000000-0000-0000-0000-0000000000aa'$$,
  'another user cannot read the opening hours');
select throws_ok(
  $$insert into public.partner_opening_hours (partner_id, weekday, closed)
    values ('b0000000-0000-0000-0000-0000000000aa', 1, true)
    on conflict (partner_id, weekday) do update set closed = excluded.closed$$,
  '42501', null, 'another user cannot write opening hours');
select is_empty(
  $$update public.partner_locations set street = 'X'
    where partner_id = 'b0000000-0000-0000-0000-0000000000aa' returning 1$$,
  'another user cannot move the shop');

-- Visitors have no access at all.
reset role;
set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select throws_ok(
  $$select 1 from public.partner_opening_hours$$,
  '42501', null, 'visitors cannot read opening hours');

reset role;
select * from finish();
rollback;
