-- The customer sees which private technician has their repair; others do not.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path to public, extensions;
select plan(6);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000c1', 'cust@test.dk'),
  ('00000000-0000-0000-0000-0000000000c2', 'other@test.dk'),
  ('00000000-0000-0000-0000-0000000000d1', 'tech@test.dk');
insert into public.partners (id, legal_name, display_name, cvr, email, status)
values ('00000000-0000-0000-0000-0000000000f1', 'Shop ApS', 'Shop', '12345678', 'shop@test.dk', 'approved');
insert into public.technician_applications (user_id, status, full_name, phone, email, area, device_types, repair_types, years_experience,
  experience, own_tools, transport, ref1_name, ref1_phone, ref2_name, ref2_phone, consent_record, consent_test, consent_gdpr, partner_id)
values ('00000000-0000-0000-0000-0000000000d1', 'approved', 'Test Technician', '12345678', 'tech@test.dk', 'Copenhagen', '{phone}', '{screen}', 5,
  'Five years of phone repairs', true, 'bike', 'Ref One', '12345678', 'Ref Two', '12345678', true, true, true, '00000000-0000-0000-0000-0000000000f1');
insert into public.repair_jobs (id, reference, customer_id, partner_id, category_id, problem_description, service_type, contact_name, contact_phone, status, technician_id)
select '00000000-0000-0000-0000-00000000ab01', 'TST-TECH-1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000f1', c.id,
  'Screen is broken', 'dropoff', 'Cust', '12345678', 'accepted', '00000000-0000-0000-0000-0000000000d1'
from (select id from public.service_categories limit 1) c;

select ok(not exists (select 1 from public.contract_versions where kind = 'technician' and status = 'draft'
  and (body_da like '%ikke med teknikeren personligt%' or body_en like '%not with the technician personally%')), 'the old rule is gone from the draft');
select ok(not has_function_privilege('anon', 'public.job_private_technician(uuid)', 'execute'), 'visitors cannot ask');

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select is(public.job_private_technician('00000000-0000-0000-0000-00000000ab01'), 'Test Technician', 'the customer sees the name');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c2';
select is(public.job_private_technician('00000000-0000-0000-0000-00000000ab01'), null, 'another customer does not');

reset role;
update public.technician_applications set status = 'rejected' where user_id = '00000000-0000-0000-0000-0000000000d1';
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select is(public.job_private_technician('00000000-0000-0000-0000-00000000ab01'), null, 'only approved technicians are named');
reset role;
update public.repair_jobs set technician_id = null where id = '00000000-0000-0000-0000-00000000ab01';
set local role authenticated;
select is(public.job_private_technician('00000000-0000-0000-0000-00000000ab01'), null, 'no technician, no name');

select * from finish();
rollback;
