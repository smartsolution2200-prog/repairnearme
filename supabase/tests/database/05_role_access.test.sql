-- Role permissions (Phase 1 step 4): the exact reads the app uses to decide
-- which areas a user may open (src/lib/auth/access.ts), checked under RLS.
-- Run with: npm run db:test  (needs local Supabase running in Docker)
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

-- Fixtures: c = customer, a = admin, b = partner owner, t = inactive technician
insert into auth.users (id, email) values
  ('c0000000-0000-0000-0000-00000000000c', 'role-customer@test.invalid'),
  ('a0000000-0000-0000-0000-00000000000a', 'role-admin@test.invalid'),
  ('b0000000-0000-0000-0000-00000000000b', 'role-owner@test.invalid'),
  ('d0000000-0000-0000-0000-00000000000d', 'role-tech@test.invalid');
insert into public.user_roles (user_id, role_code)
  values ('a0000000-0000-0000-0000-00000000000a', 'admin');

-- b applies as a partner through the API (becomes owner of a pending partner).
set local role authenticated;
set local request.jwt.claims = '{"sub": "b0000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
insert into public.partners (id, legal_name, display_name, cvr, email)
  values ('e0000000-0000-0000-0000-00000000000e', 'Role Test ApS', 'Role Test',
          '87654321', 'role-test@test.invalid');
reset role;
insert into public.partner_employees (partner_id, user_id, role, active)
  values ('e0000000-0000-0000-0000-00000000000e', 'd0000000-0000-0000-0000-00000000000d', 'technician', false);

-- Customer ---------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "c0000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select results_eq(
  $$select role_code from public.user_roles where user_id = 'c0000000-0000-0000-0000-00000000000c'$$,
  $$values ('customer'::text)$$,
  'a new user has only the customer role');
select is_empty(
  $$select 1 from public.user_roles where user_id = 'a0000000-0000-0000-0000-00000000000a'$$,
  'a customer cannot read another user''s roles');
select is_empty(
  $$select 1 from public.user_roles where user_id <> 'c0000000-0000-0000-0000-00000000000c'$$,
  'a customer sees no one else''s roles at all');
select is_empty(
  $$select pe.role from public.partner_employees pe
    join public.partners p on p.id = pe.partner_id
    where pe.user_id = 'c0000000-0000-0000-0000-00000000000c' and pe.active$$,
  'a customer has no partner membership, so no partner area');
select is_empty(
  $$select 1 from public.partner_employees where partner_id = 'e0000000-0000-0000-0000-00000000000e'$$,
  'a customer cannot see another partner''s team');
select throws_ok(
  $$insert into public.user_roles (user_id, role_code)
    values ('c0000000-0000-0000-0000-00000000000c', 'admin')$$,
  '42501', null, 'a customer cannot make themselves admin');
select throws_ok(
  $$insert into public.partner_employees (partner_id, user_id, role)
    values ('e0000000-0000-0000-0000-00000000000e', 'c0000000-0000-0000-0000-00000000000c', 'owner')$$,
  '42501', null, 'a customer cannot join a partner team on their own');

-- Partner owner ----------------------------------------------------------------
set local request.jwt.claims = '{"sub": "b0000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select results_eq(
  $$select pe.role::text, p.display_name, p.status::text from public.partner_employees pe
    join public.partners p on p.id = pe.partner_id
    where pe.user_id = 'b0000000-0000-0000-0000-00000000000b' and pe.active$$,
  $$values ('owner', 'Role Test', 'pending')$$,
  'the owner sees their membership, partner name and pending status');
select results_eq(
  $$select role_code from public.user_roles where user_id = 'b0000000-0000-0000-0000-00000000000b'$$,
  $$values ('customer'::text)$$,
  'a partner owner is not an admin');
select throws_ok(
  $$insert into public.user_roles (user_id, role_code)
    values ('b0000000-0000-0000-0000-00000000000b', 'admin')$$,
  '42501', null, 'a partner owner cannot make themselves admin');

-- Inactive technician ----------------------------------------------------------
set local request.jwt.claims = '{"sub": "d0000000-0000-0000-0000-00000000000d", "role": "authenticated"}';
select is_empty(
  $$select pe.role from public.partner_employees pe
    join public.partners p on p.id = pe.partner_id
    where pe.user_id = 'd0000000-0000-0000-0000-00000000000d' and pe.active$$,
  'an inactive team member gets no partner area');

-- Admin ------------------------------------------------------------------------
set local request.jwt.claims = '{"sub": "a0000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select results_eq(
  $$select role_code from public.user_roles where user_id = 'a0000000-0000-0000-0000-00000000000a' order by 1$$,
  $$values ('admin'::text), ('customer'::text)$$,
  'the admin sees the admin role');

-- Visitor (anon) ---------------------------------------------------------------
reset role;
set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select is_empty($$select 1 from public.user_roles$$, 'visitors cannot read any roles');
select is_empty($$select 1 from public.partner_employees$$, 'visitors cannot read partner teams');

select * from finish();
rollback;
