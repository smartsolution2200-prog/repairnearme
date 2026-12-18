-- Partners, partner employees, partner locations and service areas.
-- Run with: npm run db:test  (needs local Supabase running in Docker)
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

-- Fixtures ---------------------------------------------------------------------
-- 3333 = owner of partner X (applies through the API)
-- 4444 = owner of partner Y (created directly)
-- 6666 = technician at partner X
-- 1111 = plain customer, 5555 = admin
insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'customer@test.invalid'),
  ('33333333-3333-3333-3333-333333333333', 'owner-x@test.invalid'),
  ('44444444-4444-4444-4444-444444444444', 'owner-y@test.invalid'),
  ('55555555-5555-5555-5555-555555555555', 'admin@test.invalid'),
  ('66666666-6666-6666-6666-666666666666', 'tech-x@test.invalid');
insert into public.user_roles (user_id, role_code)
  values ('55555555-5555-5555-5555-555555555555', 'admin');

insert into public.partners (id, legal_name, display_name, cvr, email, status)
  values ('bbbbbbbb-0000-0000-0000-000000000002', 'Test Partner Y ApS', 'Test Partner Y',
          '22222222', 'partner-y@test.invalid', 'approved');
insert into public.partner_employees (partner_id, user_id, role)
  values ('bbbbbbbb-0000-0000-0000-000000000002', '44444444-4444-4444-4444-444444444444', 'owner');
insert into public.partner_locations (partner_id, street, postcode, city, location)
  values ('bbbbbbbb-0000-0000-0000-000000000002', 'Testgade 2', '2100', 'København Ø',
          extensions.st_setsrid(extensions.st_makepoint(12.5800, 55.7000), 4326)::extensions.geography);

-- Owner X submits an application ---------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "33333333-3333-3333-3333-333333333333", "role": "authenticated"}';

select lives_ok(
  $$insert into public.partners (id, legal_name, display_name, cvr, email, status, approved_by)
    values ('aaaaaaaa-0000-0000-0000-000000000001', 'Test Partner X ApS', 'Test Partner X',
            '11111111', 'partner-x@test.invalid', 'approved', '33333333-3333-3333-3333-333333333333')$$,
  'a signed-in user can submit a partner application');

reset role;
select is((select status from public.partners where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  'pending'::public.partner_status, 'a new application is always pending');
select is((select approved_by from public.partners where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  null::uuid, 'an applicant cannot set approved_by');
select is((select created_by from public.partners where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  '33333333-3333-3333-3333-333333333333'::uuid, 'created_by is the applicant');
select ok(exists (select 1 from public.partner_employees
                  where partner_id = 'aaaaaaaa-0000-0000-0000-000000000001'
                    and user_id = '33333333-3333-3333-3333-333333333333' and role = 'owner'),
  'the applicant becomes the owner');
select ok(exists (select 1 from public.audit_logs
                  where action = 'partner.application_submitted'
                    and entity_id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  'the application is written to the audit log');

insert into public.partner_employees (partner_id, user_id, role)
  values ('aaaaaaaa-0000-0000-0000-000000000001', '66666666-6666-6666-6666-666666666666', 'technician');

-- Owner X ----------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "33333333-3333-3333-3333-333333333333", "role": "authenticated"}';

select results_eq('select id from public.partners',
  $$values ('aaaaaaaa-0000-0000-0000-000000000001'::uuid)$$,
  'owner sees only their own partner');
select lives_ok(
  $$update public.partners set description = 'We fix phones' where id = 'aaaaaaaa-0000-0000-0000-000000000001'$$,
  'owner can edit business details');
select throws_ok(
  $$update public.partners set status = 'approved' where id = 'aaaaaaaa-0000-0000-0000-000000000001'$$,
  '42501', null, 'owner cannot approve their own partner');
select throws_ok(
  $$update public.partners set cvr = '99999999' where id = 'aaaaaaaa-0000-0000-0000-000000000001'$$,
  '42501', null, 'owner cannot change the CVR');
update public.partners set description = 'Hijacked' where id = 'bbbbbbbb-0000-0000-0000-000000000002';
select results_eq('select user_id from public.partner_employees order by user_id',
  $$values ('33333333-3333-3333-3333-333333333333'::uuid), ('66666666-6666-6666-6666-666666666666'::uuid)$$,
  'owner sees only their own team');
select is_empty(
  $$select 1 from public.partner_locations where partner_id = 'bbbbbbbb-0000-0000-0000-000000000002'$$,
  'owner cannot see another partner''s address');
select lives_ok(
  $$insert into public.partner_locations (partner_id, street, postcode, city, location)
    values ('aaaaaaaa-0000-0000-0000-000000000001', 'Testvej 1', '1550', 'København V',
            extensions.st_setsrid(extensions.st_makepoint(12.5683, 55.6761), 4326)::extensions.geography)$$,
  'owner can add a shop location');
select throws_ok(
  $$insert into public.partner_locations (partner_id, street, postcode, city, location)
    values ('bbbbbbbb-0000-0000-0000-000000000002', 'Testvej 9', '1550', 'København V',
            extensions.st_setsrid(extensions.st_makepoint(12.5683, 55.6761), 4326)::extensions.geography)$$,
  '42501', null, 'owner cannot add a location to another partner');
select lives_ok(
  $$insert into public.service_areas (partner_id, center, radius_km)
    values ('aaaaaaaa-0000-0000-0000-000000000001',
            extensions.st_setsrid(extensions.st_makepoint(12.5683, 55.6761), 4326)::extensions.geography, 5)$$,
  'owner can add a service area');
select throws_ok(
  $$insert into public.partner_employees (partner_id, user_id, role)
    values ('bbbbbbbb-0000-0000-0000-000000000002', '33333333-3333-3333-3333-333333333333', 'owner')$$,
  '42501', null, 'owner cannot join another partner');
select throws_ok(
  $$insert into public.service_areas (partner_id, center, radius_km)
    values ('aaaaaaaa-0000-0000-0000-000000000001',
            extensions.st_setsrid(extensions.st_makepoint(12.5683, 55.6761), 4326)::extensions.geography, 0)$$,
  '23514', null, 'service area radius must be greater than 0');

reset role;
select is((select description from public.partners where id = 'bbbbbbbb-0000-0000-0000-000000000002'),
  null::text, 'owner cannot edit another partner');

-- Technician X -----------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "66666666-6666-6666-6666-666666666666", "role": "authenticated"}';

select results_eq('select id from public.partners',
  $$values ('aaaaaaaa-0000-0000-0000-000000000001'::uuid)$$,
  'technician sees their own partner');
select isnt_empty('select 1 from public.partner_locations',
  'technician can read their partner''s locations');
update public.partners set description = 'Tech edit' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select throws_ok(
  $$insert into public.service_areas (partner_id, center, radius_km)
    values ('aaaaaaaa-0000-0000-0000-000000000001',
            extensions.st_setsrid(extensions.st_makepoint(12.5683, 55.6761), 4326)::extensions.geography, 3)$$,
  '42501', null, 'technician cannot manage service areas');
select throws_ok(
  $$insert into public.partner_employees (partner_id, user_id, role)
    values ('aaaaaaaa-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'manager')$$,
  '42501', null, 'technician cannot add employees');

reset role;
select is((select description from public.partners where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  'We fix phones', 'technician cannot edit partner details');

-- Customer and anonymous visitor ------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';
select is_empty('select 1 from public.partners', 'customer cannot read the partners table');
select is_empty('select 1 from public.partner_employees', 'customer cannot read partner employees');
select is_empty('select 1 from public.partner_locations', 'customer cannot read partner addresses');
select is_empty('select 1 from public.service_areas', 'customer cannot read service areas');

set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select is_empty('select 1 from public.partners', 'anon cannot read the partners table');
select is_empty('select 1 from public.partner_locations', 'anon cannot read partner addresses');
select throws_ok(
  $$insert into public.partners (legal_name, display_name, cvr, email)
    values ('Anon ApS', 'Anon', '33333333', 'anon@test.invalid')$$,
  '42501', null, 'anon cannot submit a partner application');
reset role;

-- Admin approves X ----------------------------------------------------------------
insert into public.contract_parties (kind, subject_id, required) values ('shop', 'aaaaaaaa-0000-0000-0000-000000000001', false); -- contracts: see 33
set local role authenticated;
set local request.jwt.claims = '{"sub": "55555555-5555-5555-5555-555555555555", "role": "authenticated"}';
select lives_ok(
  $$update public.partners set status = 'approved' where id = 'aaaaaaaa-0000-0000-0000-000000000001'$$,
  'admin can approve a partner');
select is((select count(*) from public.partners
           where id in ('aaaaaaaa-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000002')),
  2::bigint, 'admin can read all partners');
reset role;

select is((select status from public.partners where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  'approved'::public.partner_status, 'partner is approved');
select is((select approved_by from public.partners where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  '55555555-5555-5555-5555-555555555555'::uuid, 'approved_by records the admin');
select ok((select approved_at is not null from public.partners where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  'approved_at is set');
select ok(exists (select 1 from public.audit_logs
                  where action = 'partner.status_changed'
                    and entity_id = 'aaaaaaaa-0000-0000-0000-000000000001'
                    and details ->> 'from' = 'pending' and details ->> 'to' = 'approved'
                    and actor_id = '55555555-5555-5555-5555-555555555555'),
  'approval is written to the audit log with the actor');

select * from finish();
rollback;
