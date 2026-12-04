-- Partner team members (Phase 2 step 4): invites, accepting, roles and the
-- last-owner guard. Run with: npm run db:test
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email) values
  ('d1000000-0000-0000-0000-000000000001', 'team-owner@test.invalid'),
  ('d2000000-0000-0000-0000-000000000002', 'team-new@test.invalid'),
  ('d3000000-0000-0000-0000-000000000003', 'team-other@test.invalid');
insert into public.profiles (id, full_name) values ('d2000000-0000-0000-0000-000000000002', 'New Tech')
  on conflict (id) do update set full_name = excluded.full_name;
insert into public.partners (id, legal_name, display_name, cvr, email, status) values
  ('d0000000-0000-0000-0000-0000000000aa', 'Team ApS', 'Team Shop', '33000001', 'team@test.invalid', 'approved');
insert into public.partner_employees (partner_id, user_id, role) values
  ('d0000000-0000-0000-0000-0000000000aa', 'd1000000-0000-0000-0000-000000000001', 'owner');

-- Owner invites.
set local role authenticated;
set local request.jwt.claims = '{"sub": "d1000000-0000-0000-0000-000000000001", "role": "authenticated"}';
select lives_ok(
  $$insert into public.partner_invites (id, partner_id, email, role) values
    ('d9000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-0000000000aa', 'team-new@test.invalid', 'technician')$$,
  'the owner can invite a technician by email');
select throws_ok(
  $$insert into public.partner_invites (partner_id, email, role) values
    ('d0000000-0000-0000-0000-0000000000aa', 'team-new@test.invalid', 'manager')$$,
  '23505', null, 'only one open invite per email');
select throws_ok(
  $$insert into public.partner_invites (partner_id, email, role) values
    ('d0000000-0000-0000-0000-0000000000aa', 'boss@test.invalid', 'owner')$$,
  '23514', null, 'nobody can be invited as owner');
select throws_ok(
  $$insert into public.partner_employees (partner_id, user_id, role) values
    ('d0000000-0000-0000-0000-0000000000aa', 'd3000000-0000-0000-0000-000000000003', 'technician')$$,
  '42501', null, 'the owner cannot add a user to the team without an invite');
select throws_ok(
  $$update public.partner_invites set role = 'manager' where id = 'd9000000-0000-0000-0000-000000000001'$$,
  '42501', null, 'an invite cannot be changed, only revoked');

-- Someone else cannot see or accept it.
set local request.jwt.claims = '{"sub": "d3000000-0000-0000-0000-000000000003", "role": "authenticated"}';
select is_empty($$select 1 from public.my_partner_invites()$$, 'another user has no invites');
select is_empty($$select 1 from public.partner_invites$$, 'another user cannot read invites');
select throws_ok($$select public.accept_partner_invite('d9000000-0000-0000-0000-000000000001')$$,
  'P0002', null, 'another user cannot accept the invite');
select is_empty($$select 1 from public.partner_team('d0000000-0000-0000-0000-0000000000aa')$$,
  'another user cannot see the team');

-- The invited person accepts.
set local request.jwt.claims = '{"sub": "d2000000-0000-0000-0000-000000000002", "role": "authenticated"}';
select results_eq($$select partner_name, role::text from public.my_partner_invites()$$,
  $$values ('Team Shop', 'technician')$$, 'the invited person sees the invite');
select results_eq($$select public.accept_partner_invite('d9000000-0000-0000-0000-000000000001')$$,
  $$values ('d0000000-0000-0000-0000-0000000000aa'::uuid)$$, 'the invited person can accept');
select is_empty($$select 1 from public.my_partner_invites()$$, 'the accepted invite is gone');
select results_eq(
  $$select full_name, email, role::text, active from public.partner_team('d0000000-0000-0000-0000-0000000000aa')
    where email = 'team-new@test.invalid'$$,
  $$values ('New Tech', 'team-new@test.invalid', 'technician', true)$$,
  'the new member is in the team with name and email');
select throws_ok($$select public.accept_partner_invite('d9000000-0000-0000-0000-000000000001')$$,
  'P0002', null, 'an invite works only once');
select is_empty(
  $$update public.partner_employees set role = 'owner'
    where user_id = 'd2000000-0000-0000-0000-000000000002' returning 1$$,
  'a technician cannot promote themselves');

-- Owner manages roles; the last owner is protected.
set local request.jwt.claims = '{"sub": "d1000000-0000-0000-0000-000000000001", "role": "authenticated"}';
select lives_ok(
  $$update public.partner_employees set role = 'manager'
    where user_id = 'd2000000-0000-0000-0000-000000000002' and partner_id = 'd0000000-0000-0000-0000-0000000000aa'$$,
  'the owner can change a member''s role');
select throws_ok(
  $$update public.partner_employees set active = false
    where user_id = 'd1000000-0000-0000-0000-000000000001'$$,
  'P0001', null, 'the last owner cannot be deactivated');
select throws_ok(
  $$update public.partner_employees set role = 'manager'
    where user_id = 'd1000000-0000-0000-0000-000000000001'$$,
  'P0001', null, 'the last owner cannot be demoted');
select throws_ok(
  $$update public.partner_employees set user_id = 'd3000000-0000-0000-0000-000000000003'
    where user_id = 'd2000000-0000-0000-0000-000000000002'$$,
  '42501', null, 'a member row cannot be given to another user');
select lives_ok(
  $$update public.partner_employees set active = false
    where user_id = 'd2000000-0000-0000-0000-000000000002' and partner_id = 'd0000000-0000-0000-0000-0000000000aa'$$,
  'the owner can deactivate a member');
select lives_ok(
  $$insert into public.partner_invites (id, partner_id, email, role) values
    ('d9000000-0000-0000-0000-000000000002', 'd0000000-0000-0000-0000-0000000000aa', 'later@test.invalid', 'manager')$$,
  'the owner can invite someone else');
select lives_ok(
  $$update public.partner_invites set revoked_at = now() where id = 'd9000000-0000-0000-0000-000000000002'$$,
  'the owner can revoke an open invite');

-- A deactivated member loses access.
set local request.jwt.claims = '{"sub": "d2000000-0000-0000-0000-000000000002", "role": "authenticated"}';
select is_empty($$select 1 from public.partners where id = 'd0000000-0000-0000-0000-0000000000aa'$$,
  'a deactivated member no longer sees the partner');

reset role;
select * from finish();
rollback;
