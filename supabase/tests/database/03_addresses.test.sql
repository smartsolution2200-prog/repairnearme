-- Customer addresses.
-- Run with: npm run db:test  (needs local Supabase running in Docker)
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'customer-a@test.invalid'),
  ('22222222-2222-2222-2222-222222222222', 'customer-b@test.invalid'),
  ('55555555-5555-5555-5555-555555555555', 'admin@test.invalid');
insert into public.user_roles (user_id, role_code)
  values ('55555555-5555-5555-5555-555555555555', 'admin');

-- Customer A -------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';

select lives_ok(
  $$insert into public.addresses (id, label, street, postcode, city, location, is_default)
    values ('cccccccc-0000-0000-0000-000000000001', 'Home', 'Testvej 1', '1550', 'København V',
            extensions.st_setsrid(extensions.st_makepoint(12.5683, 55.6761), 4326)::extensions.geography, true)$$,
  'customer can save an address (user_id defaults to themselves)');
select is((select user_id from public.addresses where id = 'cccccccc-0000-0000-0000-000000000001'),
  '11111111-1111-1111-1111-111111111111'::uuid, 'address belongs to the customer');
select throws_ok(
  $$insert into public.addresses (user_id, street, postcode, city)
    values ('22222222-2222-2222-2222-222222222222', 'Testvej 2', '1550', 'København V')$$,
  '42501', null, 'customer cannot save an address for someone else');
select throws_ok(
  $$insert into public.addresses (street, postcode, city, is_default)
    values ('Testvej 3', '1550', 'København V', true)$$,
  '23505', null, 'only one default address per customer');

-- Customer B -------------------------------------------------------------------
set local request.jwt.claims = '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}';

select is_empty('select 1 from public.addresses', 'customer B cannot see customer A''s addresses');
update public.addresses set street = 'Hijacked' where id = 'cccccccc-0000-0000-0000-000000000001';
delete from public.addresses where id = 'cccccccc-0000-0000-0000-000000000001';

-- Admin --------------------------------------------------------------------------
set local request.jwt.claims = '{"sub": "55555555-5555-5555-5555-555555555555", "role": "authenticated"}';
select isnt_empty($$select 1 from public.addresses where id = 'cccccccc-0000-0000-0000-000000000001'$$,
  'admin can read customer addresses for support');
select throws_ok(
  $$insert into public.addresses (user_id, street, postcode, city)
    values ('11111111-1111-1111-1111-111111111111', 'Testvej 4', '1550', 'København V')$$,
  '42501', null, 'admin cannot create addresses on behalf of a customer');

-- Anonymous visitor --------------------------------------------------------------
set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select is_empty('select 1 from public.addresses', 'anon sees no addresses');

reset role;
select is((select street from public.addresses where id = 'cccccccc-0000-0000-0000-000000000001'),
  'Testvej 1', 'customer B could not change customer A''s address');

select * from finish();
rollback;
