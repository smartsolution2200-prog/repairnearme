-- Business customer accounts. Run with: npm run db:test
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email) values
  ('b1000000-0000-0000-0000-000000000001', 'biz-owner@test.invalid'),
  ('b2000000-0000-0000-0000-000000000002', 'biz-admin@test.invalid'),
  ('b3000000-0000-0000-0000-000000000003', 'biz-employee@test.invalid'),
  ('b4000000-0000-0000-0000-000000000004', 'biz-outsider@test.invalid'),
  ('b6000000-0000-0000-0000-000000000006', 'biz-siteadmin@test.invalid');
insert into public.user_roles (user_id, role_code) values ('b6000000-0000-0000-0000-000000000006', 'admin');
insert into public.partners (id, legal_name, display_name, cvr, email, status, offers_dropoff) values
  ('ba000000-0000-0000-0000-0000000000aa', 'Biz Shop ApS', 'Biz Shop', '37000001', 'bizshop@test.invalid', 'approved', true);
insert into public.partner_services (partner_id, category_id, price_from_ore) values
  ('ba000000-0000-0000-0000-0000000000aa', (select id from public.service_categories where slug = 'screen-replacement'), 49900);

create temp table _ids (name text primary key, id uuid);
grant all on _ids to public;

set local role authenticated;
set local request.jwt.claims = '{"sub": "b1000000-0000-0000-0000-000000000001", "role": "authenticated"}';
select throws_ok($$select public.create_business_account('Firma A/S', '1234', 'Gade 1', '2200', 'København', 'faktura@firma.dk')$$,
  '22023', null, 'a CVR number that is not 8 digits is refused');
select throws_ok($$select public.create_business_account('Firma A/S', '12345678', 'Gade 1', '2200', 'København', 'not-an-email')$$,
  '22023', null, 'a bad invoice email is refused');
insert into _ids select 'biz', public.create_business_account('  Firma A/S ', '12 34 56 78', 'Gade 1', '2200', 'København', 'Faktura@Firma.dk');
select results_eq($$select name, cvr, invoice_email from public.business_accounts$$,
  $$values ('Firma A/S'::text, '12345678'::text, 'faktura@firma.dk'::text)$$, 'the company is stored tidied up');
select results_eq($$select role::text from public.business_employees$$, $$values ('owner'::text)$$, 'the creator is the owner');
select throws_ok($$select public.create_business_account('Copy ApS', '12345678', 'Gade 2', '2200', 'København', 'a@b.dk')$$,
  '23505', null, 'a CVR number can only be registered once');
select throws_ok($$insert into public.business_accounts (name, cvr, street, postcode, city, invoice_email) values ('X', '87654321', 'G', '2200', 'K', 'a@b.dk')$$,
  '42501', null, 'no direct writes');
insert into _ids select 'inv_admin', public.invite_business_member((select id from _ids where name = 'biz'), 'Biz-Admin@test.invalid', 'admin');
select throws_ok($$select public.invite_business_member((select id from _ids where name = 'biz'), 'biz-admin@test.invalid', 'employee')$$,
  '23505', null, 'one open invite per email');
select throws_ok($$select public.invite_business_member((select id from _ids where name = 'biz'), 'x@test.invalid', 'owner')$$,
  '22023', null, 'nobody is invited as owner');

-- The outsider sees nothing and cannot accept someone else's invite.
set local request.jwt.claims = '{"sub": "b4000000-0000-0000-0000-000000000004", "role": "authenticated"}';
select is_empty($$select 1 from public.business_accounts$$, 'an outsider sees no company');
select is_empty($$select * from public.business_team((select id from _ids where name = 'biz'))$$, 'an outsider sees no team');
select throws_ok($$select public.accept_business_invite((select id from _ids where name = 'inv_admin'))$$,
  'P0002', null, 'an invite for another email cannot be accepted');
select throws_ok($$select public.invite_business_member((select id from _ids where name = 'biz'), 'me@test.invalid', 'employee')$$,
  '42501', null, 'an outsider cannot invite');

-- The invited administrator accepts and invites an employee, but not another administrator.
set local request.jwt.claims = '{"sub": "b2000000-0000-0000-0000-000000000002", "role": "authenticated"}';
select results_eq($$select business_name, role::text from public.my_business_invites()$$,
  $$values ('Firma A/S'::text, 'admin'::text)$$, 'the invited person sees the invite');
select lives_ok($$select public.accept_business_invite((select id from _ids where name = 'inv_admin'))$$, 'the administrator accepts');
select throws_ok($$select public.invite_business_member((select id from _ids where name = 'biz'), 'x@test.invalid', 'admin')$$,
  '42501', null, 'an administrator cannot invite administrators');
insert into _ids select 'inv_emp', public.invite_business_member((select id from _ids where name = 'biz'), 'biz-employee@test.invalid', 'employee');
select lives_ok($$select public.update_business_account((select id from _ids where name = 'biz'), 'Firma A/S', '12345678', 'Ny Gade 5', '2100', 'København Ø', 'faktura@firma.dk')$$,
  'the administrator edits the company');

-- The employee joins, books a repair for the company, and sees only their own booking.
set local request.jwt.claims = '{"sub": "b3000000-0000-0000-0000-000000000003", "role": "authenticated"}';
select lives_ok($$select public.accept_business_invite((select id from _ids where name = 'inv_emp'))$$, 'the employee accepts');
insert into _ids select 'job', job_id from public.create_repair_request(
  'ba000000-0000-0000-0000-0000000000aa', 'screen-replacement', null, null, 'Screen cracked on the office phone.',
  'dropoff', null, 'Eva Employee', '+45 12 34 56 78');
select lives_ok($$select public.link_job_to_business((select id from _ids where name = 'job'), (select id from _ids where name = 'biz'))$$,
  'the employee books for the company');
select throws_ok($$select public.link_job_to_business((select id from _ids where name = 'job'), (select id from _ids where name = 'biz'))$$,
  '42501', null, 'a booking is linked only once');
select is_empty($$select * from public.business_jobs((select id from _ids where name = 'biz'))$$, 'an employee does not see the company list');
select is_empty($$select 1 from public.business_invites$$, 'an employee does not see invites');
select throws_ok($$select public.update_business_account((select id from _ids where name = 'biz'), 'Hacked', '12345678', 'G 1', '2200', 'Kbh', 'a@b.dk')$$,
  '42501', null, 'an employee cannot edit the company');

-- The outsider cannot link their own booking to the company.
set local request.jwt.claims = '{"sub": "b4000000-0000-0000-0000-000000000004", "role": "authenticated"}';
insert into _ids select 'job2', job_id from public.create_repair_request(
  'ba000000-0000-0000-0000-0000000000aa', 'screen-replacement', null, null, 'My own phone screen is broken.',
  'dropoff', null, 'Otto Outsider', '+45 12 34 56 79');
select throws_ok($$select public.link_job_to_business((select id from _ids where name = 'job2'), (select id from _ids where name = 'biz'))$$,
  '42501', null, 'an outsider cannot book for the company');

-- The owner sees the company booking and the team, and manages members.
set local request.jwt.claims = '{"sub": "b1000000-0000-0000-0000-000000000001", "role": "authenticated"}';
select results_eq($$select booked_by, shop, status::text from public.business_jobs((select id from _ids where name = 'biz'))$$,
  $$values ('biz-employee@test.invalid'::text, 'Biz Shop'::text, 'requested'::text)$$, 'the owner sees the company booking');
select is((select count(*)::int from public.business_team((select id from _ids where name = 'biz'))), 3, 'the owner sees three members');
select is((select street from public.business_accounts), 'Ny Gade 5', 'the administrator''s change is saved');
select throws_ok($$select public.set_business_member((select member_id from public.business_team((select id from _ids where name = 'biz')) where role = 'owner'), 'employee', true)$$,
  '42501', null, 'the owner row cannot be changed');
select lives_ok($$select public.set_business_member((select member_id from public.business_team((select id from _ids where name = 'biz')) where email = 'biz-employee@test.invalid'), 'employee', false)$$,
  'the owner switches an employee off');

-- A switched-off employee no longer sees the company.
set local request.jwt.claims = '{"sub": "b3000000-0000-0000-0000-000000000003", "role": "authenticated"}';
select is_empty($$select 1 from public.business_accounts$$, 'a switched-off employee sees no company');

-- The administrator cannot change members; the site admin sees every company.
set local request.jwt.claims = '{"sub": "b2000000-0000-0000-0000-000000000002", "role": "authenticated"}';
select throws_ok($$select public.set_business_member((select member_id from public.business_team((select id from _ids where name = 'biz')) where email = 'biz-employee@test.invalid'), 'employee', true)$$,
  '42501', null, 'a company administrator cannot change members');
set local request.jwt.claims = '{"sub": "b6000000-0000-0000-0000-000000000006", "role": "authenticated"}';
select ok((select count(*) from public.business_accounts where cvr = '12345678') = 1, 'the site admin sees the company');
reset role;
select ok((select count(*) from public.audit_logs where action like 'business.%') >= 5, 'changes are written to the audit log');

set local role anon;
select throws_ok($$select 1 from public.business_accounts$$, '42501', null, 'visitors cannot read companies');
select throws_ok($$select public.my_business_invites()$$, '42501', null, 'visitors cannot call the functions');
reset role;
select * from finish();
rollback;
