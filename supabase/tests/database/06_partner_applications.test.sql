-- Partner applications (Phase 2 step 1): submit_partner_application() and
-- admin review. Run with: npm run db:test
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email) values
  ('a1000000-0000-0000-0000-000000000001', 'apply-owner@test.invalid'),
  ('a2000000-0000-0000-0000-000000000002', 'apply-other@test.invalid'),
  ('a3000000-0000-0000-0000-000000000003', 'apply-admin@test.invalid');
insert into public.user_roles (user_id, role_code)
  values ('a3000000-0000-0000-0000-000000000003', 'admin');

-- Visitors cannot apply.
set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select throws_ok(
  $$select public.submit_partner_application('A ApS', 'A', '30000001', 'a@test.invalid', null, null, null,
    'Ann', 'Gade 1', '2200', 'København N', 55.69, 12.55, true, false, false)$$,
  '42501', null, 'visitors cannot submit an application');

-- The owner applies.
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub": "a1000000-0000-0000-0000-000000000001", "role": "authenticated"}';
select lives_ok(
  $$select public.submit_partner_application('Fix ApS', 'Fix Nørrebro', '30000002', 'Shop@Test.invalid',
    '+45 11 22 33 44', 'https://fix.test', 'We fix phones', 'Ann Owner',
    'Nørrebrogade 1', '2200', 'København N', 55.6890, 12.5530, true, false, true)$$,
  'a signed-in user can submit an application');
select results_eq(
  $$select p.status::text, p.contact_name, p.email, pe.role::text
    from public.partners p join public.partner_employees pe on pe.partner_id = p.id
    where p.cvr = '30000002'$$,
  $$values ('pending', 'Ann Owner', 'shop@test.invalid', 'owner')$$,
  'the application is pending, the email is lower-cased and the applicant is owner');
select results_eq(
  $$select l.street, l.postcode, round(extensions.st_y(l.location::extensions.geometry)::numeric, 3)
    from public.partner_locations l join public.partners p on p.id = l.partner_id
    where p.cvr = '30000002'$$,
  $$values ('Nørrebrogade 1', '2200', 55.689::numeric)$$,
  'the shop location is saved with the application');
select throws_ok(
  $$select public.submit_partner_application('Two ApS', 'Two', '30000003', 'b@test.invalid', null, null, null,
    'Ann', 'Gade 2', '2200', 'København N', 55.69, 12.55, true, false, false)$$,
  'P0001', null, 'a second application while one is pending is refused');

-- The owner cannot approve themselves.
select throws_ok(
  $$update public.partners set status = 'approved' where cvr = '30000002'$$,
  '42501', null, 'an applicant cannot approve their own application');

-- Another user cannot see the application and cannot reuse the CVR.
set local request.jwt.claims = '{"sub": "a2000000-0000-0000-0000-000000000002", "role": "authenticated"}';
select is_empty($$select 1 from public.partners where cvr = '30000002'$$,
  'another user cannot see the application');
select throws_ok(
  $$select public.submit_partner_application('Copy ApS', 'Copy', '30000002', 'c@test.invalid', null, null, null,
    'Bob', 'Gade 3', '2200', 'København N', 55.69, 12.55, true, false, false)$$,
  '23505', null, 'a CVR number can only be registered once');
select throws_ok(
  $$select public.submit_partner_application('Bad ApS', 'Bad', '1234', 'd@test.invalid', null, null, null,
    'Bob', 'Gade 4', '2200', 'København N', 55.69, 12.55, true, false, false)$$,
  '23514', null, 'an invalid CVR number is refused');
select throws_ok(
  $$select public.submit_partner_application('Bad ApS', 'Bad', '30000004', 'd@test.invalid', null, null, null,
    'Bob', 'Gade 4', '2200', 'København N', null, 12.55, true, false, false)$$,
  '22023', null, 'missing coordinates are refused');

-- Not yet public.
select is_empty(
  $$select 1 from public.search_partners_near(55.6890, 12.5530, 5) where display_name = 'Fix Nørrebro'$$,
  'a pending partner is not in the public search');

-- The admin reviews and approves.
reset role;
insert into public.contract_parties (kind, subject_id, required) select 'shop', id, false from public.partners where cvr = '30000002'; -- contracts: see 33
set local role authenticated;
set local request.jwt.claims = '{"sub": "a3000000-0000-0000-0000-000000000003", "role": "authenticated"}';
select results_eq(
  $$select count(*)::int from public.partners where cvr = '30000002'$$,
  $$values (1)$$, 'the admin sees the application');
select lives_ok(
  $$update public.partners set status = 'approved', status_reason = null where cvr = '30000002'$$,
  'the admin can approve');
select results_eq(
  $$select approved_by from public.partners where cvr = '30000002'$$,
  $$values ('a3000000-0000-0000-0000-000000000003'::uuid)$$,
  'approval records the admin');
select isnt_empty(
  $$select 1 from public.audit_logs a join public.partners p on a.entity_id = p.id::text
    where p.cvr = '30000002' and a.action = 'partner.status_changed'$$,
  'approval is written to the audit log');
select results_eq(
  $$select display_name, street from public.search_partners_near(55.6890, 12.5530, 5)
    where display_name = 'Fix Nørrebro'$$,
  $$values ('Fix Nørrebro', null::text)$$,
  'once approved the partner is public, without the street');

-- After approval the owner may apply again (e.g. a second company).
set local request.jwt.claims = '{"sub": "a1000000-0000-0000-0000-000000000001", "role": "authenticated"}';
select lives_ok(
  $$select public.submit_partner_application('Two ApS', 'Two', '30000003', 'b@test.invalid', null, null, null,
    'Ann', 'Gade 2', '2200', 'København N', 55.69, 12.55, true, false, false)$$,
  'with no pending application the user may apply again');

select * from finish();
rollback;
