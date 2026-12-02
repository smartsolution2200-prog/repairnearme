-- Profiles, platform roles and audit logs.
-- Run with: npm run db:test  (needs local Supabase running in Docker)
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

-- Fixtures (test users only, rolled back at the end).
insert into auth.users (id, email, raw_user_meta_data) values
  ('11111111-1111-1111-1111-111111111111', 'customer-a@test.invalid', '{"full_name": "Test Customer A", "preferred_locale": "en"}'),
  ('22222222-2222-2222-2222-222222222222', 'customer-b@test.invalid', '{}'),
  ('55555555-5555-5555-5555-555555555555', 'admin@test.invalid', '{}');
insert into public.user_roles (user_id, role_code)
  values ('55555555-5555-5555-5555-555555555555', 'admin');

-- Signup trigger ---------------------------------------------------------------
select is((select full_name from public.profiles where id = '11111111-1111-1111-1111-111111111111'),
  'Test Customer A', 'signup creates a profile with the full name');
select is((select preferred_locale from public.profiles where id = '11111111-1111-1111-1111-111111111111'),
  'en', 'signup stores the preferred locale');
select is((select preferred_locale from public.profiles where id = '22222222-2222-2222-2222-222222222222'),
  'da', 'preferred locale defaults to da');
select ok(exists (select 1 from public.user_roles
                  where user_id = '22222222-2222-2222-2222-222222222222' and role_code = 'customer'),
  'signup grants the customer role');
select throws_ok(
  $$insert into public.user_roles (user_id, role_code) values ('22222222-2222-2222-2222-222222222222', 'partner_owner')$$,
  '23514', null, 'partner roles cannot be stored as platform roles');

-- Customer A -----------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';

select results_eq('select id from public.profiles',
  $$values ('11111111-1111-1111-1111-111111111111'::uuid)$$,
  'customer sees only their own profile');
select results_eq('select role_code from public.user_roles',
  $$values ('customer'::text)$$,
  'customer sees only their own roles');
select lives_ok(
  $$update public.profiles set full_name = 'Renamed A' where id = '11111111-1111-1111-1111-111111111111'$$,
  'customer can update their own profile');
update public.profiles set full_name = 'Hijacked' where id = '22222222-2222-2222-2222-222222222222';
select throws_ok(
  $$insert into public.user_roles (user_id, role_code) values ('11111111-1111-1111-1111-111111111111', 'admin')$$,
  '42501', null, 'customer cannot grant themselves admin');
select is_empty('select 1 from public.audit_logs', 'customer cannot read audit logs');
select throws_ok(
  $$insert into public.audit_logs (action, entity_type) values ('fake', 'fake')$$,
  '42501', null, 'customer cannot write audit logs');
select ok(not private.is_admin(), 'is_admin() is false for a customer');

reset role;
select is((select full_name from public.profiles where id = '22222222-2222-2222-2222-222222222222'),
  null::text, 'customer cannot update another user''s profile');
select is((select full_name from public.profiles where id = '11111111-1111-1111-1111-111111111111'),
  'Renamed A', 'own profile update was saved');

-- Admin ----------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "55555555-5555-5555-5555-555555555555", "role": "authenticated"}';

select ok(private.is_admin(), 'is_admin() is true for an admin');
select is((select count(*) from public.profiles where id in (
    '11111111-1111-1111-1111-111111111111',
    '22222222-2222-2222-2222-222222222222',
    '55555555-5555-5555-5555-555555555555')),
  3::bigint, 'admin can read all profiles');
select lives_ok(
  $$insert into public.user_roles (user_id, role_code) values ('22222222-2222-2222-2222-222222222222', 'driver')$$,
  'admin can grant a platform role');
select ok(exists (select 1 from public.audit_logs
                  where action = 'role.granted'
                    and entity_id = '22222222-2222-2222-2222-222222222222'
                    and details ->> 'role' = 'driver'
                    and actor_id = '55555555-5555-5555-5555-555555555555'),
  'role grant is written to the audit log with the actor');

reset role;
select is((select granted_by from public.user_roles
           where user_id = '22222222-2222-2222-2222-222222222222' and role_code = 'driver'),
  '55555555-5555-5555-5555-555555555555'::uuid, 'granted_by records the admin');

-- Audit log is append-only, even for the database owner.
select throws_ok($$update public.audit_logs set action = 'tampered'$$,
  '42501', null, 'audit logs cannot be updated');
select throws_ok($$delete from public.audit_logs$$,
  '42501', null, 'audit logs cannot be deleted');

-- Anonymous visitor ---------------------------------------------------------
set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select is_empty('select 1 from public.profiles', 'anon sees no profiles');
select is_empty('select 1 from public.user_roles', 'anon sees no roles');
select is_empty('select 1 from public.audit_logs', 'anon sees no audit logs');
reset role;

select * from finish();
rollback;
