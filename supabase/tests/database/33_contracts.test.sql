-- Contracts: drafts locked, signing, no start without a signature, technician level.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path to public, extensions;
select * from no_plan();

insert into auth.users (id, email) values
  ('91000000-0000-0000-0000-000000000001', 'c-cust@test.invalid'),
  ('92000000-0000-0000-0000-000000000002', 'c-owner@test.invalid'),
  ('93000000-0000-0000-0000-000000000003', 'c-tech@test.invalid'),
  ('94000000-0000-0000-0000-000000000004', 'c-staff@test.invalid'),
  ('96000000-0000-0000-0000-000000000006', 'c-admin@test.invalid');
insert into public.user_roles (user_id, role_code) values ('96000000-0000-0000-0000-000000000006', 'admin');
insert into public.partners (id, legal_name, display_name, cvr, email, status, offers_dropoff) values
  ('9a000000-0000-0000-0000-0000000000aa', 'C Old ApS', 'C Old', '37000001', 'a@test.invalid', 'approved', true),
  ('9b000000-0000-0000-0000-0000000000bb', 'C New ApS', 'C New', '37000002', 'b@test.invalid', 'pending', true);
insert into public.contract_parties (kind, subject_id, required) values ('shop', '9a000000-0000-0000-0000-0000000000aa', false);
insert into public.partner_employees (partner_id, user_id, role) values
  ('9a000000-0000-0000-0000-0000000000aa', '92000000-0000-0000-0000-000000000002', 'owner'),
  ('9b000000-0000-0000-0000-0000000000bb', '92000000-0000-0000-0000-000000000002', 'owner'),
  ('9a000000-0000-0000-0000-0000000000aa', '94000000-0000-0000-0000-000000000004', 'technician');
insert into public.partner_services (partner_id, category_id, price_from_ore)
  select '9a000000-0000-0000-0000-0000000000aa', id, 50000 from public.service_categories where slug in ('screen-replacement', 'battery-replacement')
  on conflict (partner_id, category_id) do update set price_from_ore = excluded.price_from_ore;
insert into public.technician_applications (id, user_id, full_name, phone, email, area, device_types, repair_types, years_experience, experience,
    own_tools, transport, ref1_name, ref1_phone, ref2_name, ref2_phone, consent_record, consent_test, consent_gdpr, status, test_result, record_seen_on)
  values ('9c000000-0000-0000-0000-0000000000cc', '93000000-0000-0000-0000-000000000003', 'Tina Tekniker', '12345678', 'c-tech@test.invalid', 'Nørrebro',
    array['smartphone'], array['screen-replacement', 'battery-replacement'], 5, repeat('Repairs phones. ', 5), true, 'bike', 'Ref One', '11111111', 'Ref Two', '22222222',
    true, true, true, 'trial', 'passed', current_date);

create temp table _c (name text primary key, id uuid, v text);
grant all on _c to public;
insert into _c select kind, id from public.contract_versions where status = 'draft';
select is((select count(*)::int from _c), 3, 'there are three drafts');
create function pg_temp.as_user(p text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true) $$;

-- Drafts are locked.
set local role authenticated;
select pg_temp.as_user('92000000-0000-0000-0000-000000000002');
select throws_ok($$select * from public.contract_versions$$, '42501', null, 'the texts are closed to users');
select throws_ok($$select * from public.contract_signatures$$, '42501', null, 'so are the signatures');
select is((select count(*)::int from jsonb_array_elements(public.my_contracts())), 2, 'the owner has two contracts');
select is((select count(*)::int from jsonb_array_elements(public.my_contracts()) x where x ->> 'current' is not null), 0, 'a draft is not shown');
select throws_ok($$select public.sign_contract('shop', '9b000000-0000-0000-0000-0000000000bb', (select id from _c where name = 'shop'), 'Olga Owner', true, 'da')$$,
  '22023', null, 'a draft cannot be signed');
select throws_ok($$select public.admin_contracts()$$, '42501', null, 'the list is for admins');
select throws_ok($$select public.admin_approve_contract((select id from _c where name = 'shop'), 'Advokat Test')$$, '42501', null, 'only an admin opens a contract');
select throws_ok($$select public.admin_set_technician_level('9c000000-0000-0000-0000-0000000000cc', array['screen-replacement'], 1)$$, '42501', null, 'only an admin sets a level');

select pg_temp.as_user('96000000-0000-0000-0000-000000000006');
select public.admin_save_contract('shop', '# Aftale [SUM]' || repeat(' Dansk tekst.', 30), '# Agreement' || repeat(' English text.', 30));
select throws_ok($$select public.admin_approve_contract((select id from _c where name = 'shop'))$$, '22023', 'open questions in the text', 'not with blanks to fill in');
select is(public.admin_save_contract('shop', '# Aftale' || chr(13) || chr(10) || repeat('Dansk tekst. ', 30), '# Agreement' || chr(10) || repeat('English text. ', 30)),
  (select id from _c where name = 'shop'), 'saving changes the draft');
select lives_ok($$select public.admin_save_contract(k, '# Aftale' || repeat(' Dansk tekst.', 30), '# Agreement' || repeat(' English text.', 30)) from unnest(array['technician', 'kiosk']) k$$, 'the other drafts too');
select lives_ok($$select public.admin_approve_contract(id) from _c where name in ('shop', 'technician', 'kiosk')$$, 'approved');
select throws_ok($$select public.admin_approve_contract((select id from _c where name = 'shop'), 'Advokat Test')$$, '22023', null, 'only once');

-- A new shop cannot start before it signed; the old one is not touched.
select throws_ok($$update public.partners set status = 'approved' where id = '9b000000-0000-0000-0000-0000000000bb'$$, '22023', 'the contract is not signed', 'no approval without a signature');
select lives_ok($$update public.partners set status = 'suspended' where id = '9a000000-0000-0000-0000-0000000000aa'$$, 'the old shop can be paused');
select lives_ok($$update public.partners set status = 'approved' where id = '9a000000-0000-0000-0000-0000000000aa'$$, 'and reopened without a signature');
select pg_temp.as_user('92000000-0000-0000-0000-000000000002');
select throws_ok($$select public.sign_contract('shop', '9b000000-0000-0000-0000-0000000000bb', (select id from _c where name = 'shop'), 'Olga Owner', true, 'da')$$,
  '22023', 'the identity is not checked yet', 'CVR check first');
select pg_temp.as_user('96000000-0000-0000-0000-000000000006');
select public.admin_check_contract_party('shop', '9b000000-0000-0000-0000-0000000000bb', true, 'CVR ok');
select pg_temp.as_user('94000000-0000-0000-0000-000000000004');
select throws_ok($$select public.sign_contract('shop', '9a000000-0000-0000-0000-0000000000aa', (select id from _c where name = 'shop'), 'Stig Staff', true, 'da')$$, '42501', null, 'only the owner signs');
select pg_temp.as_user('92000000-0000-0000-0000-000000000002');
select throws_ok($$select public.sign_contract('shop', '9b000000-0000-0000-0000-0000000000bb', (select id from _c where name = 'shop'), 'Olga Owner', false, 'da')$$, '22023', 'the contract was not accepted', 'accept is needed');
select throws_ok($$select public.sign_contract('shop', '9b000000-0000-0000-0000-0000000000bb', (select id from _c where name = 'shop'), ' x ', true, 'da')$$, '22023', 'name missing', 'a name is needed');
select throws_ok($$select public.sign_contract('shop', '9b000000-0000-0000-0000-0000000000bb', (select id from _c where name = 'kiosk'), 'Olga Owner', true, 'da')$$, '22023', null, 'not another contract');
insert into _c select 'sig', public.sign_contract('shop', '9b000000-0000-0000-0000-0000000000bb', (select id from _c where name = 'shop'), ' Olga  Owner ', true, 'da');
select is((select s ->> 'signer_name' from public.contract_signature((select id from _c where name = 'sig')) s), 'Olga Owner', 'the signed copy has the name');
select is((select s ->> 'body_sha256' from public.contract_signature((select id from _c where name = 'sig')) s),
  (select encode(sha256(convert_to(s ->> 'body', 'UTF8')), 'hex') from public.contract_signature((select id from _c where name = 'sig')) s), 'and a checksum of its text');
select throws_ok($$select public.sign_contract('shop', '9b000000-0000-0000-0000-0000000000bb', (select id from _c where name = 'shop'), 'Olga Owner', true, 'da')$$, '22023', 'already signed', 'once');
select pg_temp.as_user('91000000-0000-0000-0000-000000000001');
select is(public.contract_signature((select id from _c where name = 'sig')), null, 'strangers do not see it');
select is((select count(*)::int from public.partner_contract_party('9b000000-0000-0000-0000-0000000000bb')), 0, 'a pending shop is not shown');
select is((select legal_name || cvr from public.partner_contract_party('9a000000-0000-0000-0000-0000000000aa')), 'C Old ApS37000001', 'the customer sees who the agreement is with');
select pg_temp.as_user('96000000-0000-0000-0000-000000000006');
select lives_ok($$update public.partners set status = 'approved' where id = '9b000000-0000-0000-0000-0000000000bb'$$, 'a signed shop can be approved');

-- Signed and approved records cannot change.
reset role;
select throws_ok($$update public.contract_signatures set signer_name = 'Someone Else'$$, '42501', null, 'a signature cannot change');
select throws_ok($$delete from public.contract_signatures$$, '42501', null, 'or go');
select throws_ok($$update public.contract_versions set body_da = body_da || 'x' where kind = 'shop'$$, '42501', null, 'an approved text cannot change');
set local role authenticated;
select pg_temp.as_user('96000000-0000-0000-0000-000000000006');
select isnt(public.admin_save_contract('shop', '# Aftale 2' || repeat(' Ny tekst.', 30), '# Agreement 2' || repeat(' New text.', 30)), (select id from _c where name = 'shop'), 'a change is a new version');
select is((select count(*)::int from jsonb_array_elements(public.admin_contracts() -> 'versions') v where v ->> 'kind' = 'shop'), 2, 'both versions are kept');

-- The technician: own contract, then a start level, then approval.
select throws_ok($$select * from public.admin_review_technician_application('9c000000-0000-0000-0000-0000000000cc', 'contract', 'yes')$$, '22023', null, 'an admin cannot tick the contract');
select public.admin_check_contract_party('technician', '9c000000-0000-0000-0000-0000000000cc', true, 'ID seen');
select pg_temp.as_user('93000000-0000-0000-0000-000000000003');
select lives_ok($$select public.sign_contract('technician', '9c000000-0000-0000-0000-0000000000cc', (select id from _c where name = 'technician'), 'Tina Tekniker', true, 'en')$$, 'the technician signs');
select isnt((select contract_signed_on from public.technician_applications), null, 'the date is on the application');
select pg_temp.as_user('96000000-0000-0000-0000-000000000006');
select throws_ok($$select * from public.admin_review_technician_application('9c000000-0000-0000-0000-0000000000cc', 'status', 'approved', null, '9a000000-0000-0000-0000-0000000000aa')$$, '22023', null, 'a level is needed');
select throws_ok($$select public.admin_set_technician_level('9c000000-0000-0000-0000-0000000000cc', array['nonsense'], 1)$$, '22023', null, 'known repairs only');
select public.admin_set_technician_level('9c000000-0000-0000-0000-0000000000cc', array['screen-replacement'], 1);
select lives_ok($$select * from public.admin_review_technician_application('9c000000-0000-0000-0000-0000000000cc', 'status', 'approved', null, '9a000000-0000-0000-0000-0000000000aa')$$, 'approved');

-- Four jobs: three screens and a battery.
select pg_temp.as_user('91000000-0000-0000-0000-000000000001');
insert into _c select n, r.job_id from unnest(array['s1', 's2', 's3', 'b1']) n cross join lateral public.create_repair_request(
  '9a000000-0000-0000-0000-0000000000aa', case when n = 'b1' then 'battery-replacement' else 'screen-replacement' end, null, 'iPhone ' || n,
  'It does not work any more.', 'dropoff', null, 'Kim Kunde', '12345678') r;
select is((select count(*)::int from public.repair_jobs), 4, 'the customer sees all their bookings');
select pg_temp.as_user('93000000-0000-0000-0000-000000000003');
select is((select count(*)::int from public.repair_jobs), 0, 'new requests are not shown to a private technician');
select pg_temp.as_user('92000000-0000-0000-0000-000000000002');
select public.set_repair_job_status(id, 'accepted') from _c where name in ('s1', 's2', 's3', 'b1');
select public.assign_job_technician((select id from _c where name = 's3'), '94000000-0000-0000-0000-000000000004');
select pg_temp.as_user('94000000-0000-0000-0000-000000000004');
select is((select count(*)::int from public.repair_jobs), 4, 'the shop''s own staff see everything');
select pg_temp.as_user('93000000-0000-0000-0000-000000000003');
select results_eq($$select device_model from public.repair_jobs order by 1$$, array['iPhone s1', 'iPhone s2'], 'only free jobs of the allowed type');
select is((select count(*)::int from public.repair_job_status_history h where h.job_id = (select id from _c where name = 'b1')), 0, 'and no history of the others');
select throws_ok($$select public.set_repair_job_status((select id from _c where name = 's1'), 'device_received')$$, '42501', null, 'no work before taking the job');
select throws_ok($$select public.post_repair_job_message((select id from _c where name = 's1'), 'Hello')$$, '42501', null, 'no messages either');
select throws_ok($$select public.set_job_paid((select id from _c where name = 's1'), true)$$, '42501', null, 'or marking it paid');
select throws_ok($$select public.assign_job_technician((select id from _c where name = 'b1'), '93000000-0000-0000-0000-000000000003')$$, '22023', 'not this repair type yet', 'not another type');
select throws_ok($$select public.assign_job_technician((select id from _c where name = 's3'), '93000000-0000-0000-0000-000000000003')$$, '42501', 'the job is taken', 'not a colleague''s job');
select lives_ok($$select public.assign_job_technician((select id from _c where name = 's1'), '93000000-0000-0000-0000-000000000003')$$, 'a free one can be taken');
select throws_ok($$select public.assign_job_technician((select id from _c where name = 's2'), '93000000-0000-0000-0000-000000000003')$$, '22023', 'too many open jobs', 'one at a time');
select lives_ok($$select public.set_repair_job_status((select id from _c where name = 's1'), 'device_received')$$, 'now the work can start');
select lives_ok($$select public.send_repair_quote((select id from _c where name = 's1'), 50000, null)$$, 'with a price');
select pg_temp.as_user('92000000-0000-0000-0000-000000000002');
select throws_ok($$select public.assign_job_technician((select id from _c where name = 's2'), '93000000-0000-0000-0000-000000000003')$$, '22023', 'too many open jobs', 'the owner cannot pass the limit');
select throws_ok($$select public.assign_job_technician((select id from _c where name = 's2'), '91000000-0000-0000-0000-000000000001')$$, '22023', 'not in this team', 'only the team');
select pg_temp.as_user('96000000-0000-0000-0000-000000000006');
select public.admin_set_technician_level('9c000000-0000-0000-0000-0000000000cc', array['screen-replacement', 'battery-replacement'], 2);
select pg_temp.as_user('93000000-0000-0000-0000-000000000003');
select lives_ok($$select public.assign_job_technician((select id from _c where name = 'b1'), '93000000-0000-0000-0000-000000000003')$$, 'a wider level works at once');
select pg_temp.as_user('92000000-0000-0000-0000-000000000002');
select lives_ok($$select public.assign_job_technician((select id from _c where name = 'b1'), null)$$, 'the owner takes a job back');
select lives_ok($$select public.set_repair_job_status((select id from _c where name = 's2'), 'device_received')$$, 'owners work on every job');

-- A new kiosk is not offered before it signed.
select pg_temp.as_user('96000000-0000-0000-0000-000000000006');
insert into _c select 'k', public.admin_save_kiosk(null, '{"name":"Kiosk C","street":"Gade 1","postcode":"2200","city":"Kbh N","commission_kind":"fixed","fixed_ore":1000,"turnaround_hours":48}', array['9a000000-0000-0000-0000-0000000000aa']::uuid[]);
select public.admin_set_kiosk_key((select id from _c where name = 'k'), repeat('c', 64));
select is((select count(*)::int from public.kiosks_for_partner('9a000000-0000-0000-0000-0000000000aa')), 0, 'not offered yet');
select throws_ok($$select public.admin_check_contract_party('kiosk', (select id from _c where name = 'k'), true, null)$$, '22023', null, 'company and CVR are needed');
select public.admin_check_contract_party('kiosk', (select id from _c where name = 'k'), true, null, 'Kiosk C ApS', '37000009');
select throws_ok($$select public.kiosk_sign_contract(repeat('c', 64), (select id from _c where name = 'kiosk'), 'Kaj Kiosk', true, 'da')$$, '42501', null, 'the kiosk signs through the server only');
reset role;
set local role service_role;
select is(public.kiosk_contract(repeat('c', 64)) ->> 'name', 'Kiosk C ApS', 'the kiosk sees its contract');
select is(public.kiosk_contract(repeat('d', 64)), null, 'an unknown key sees nothing');
select lives_ok($$select public.kiosk_sign_contract(repeat('c', 64), (select id from _c where name = 'kiosk'), 'Kaj Kiosk', true, 'da')$$, 'and signs');
reset role;
set local role authenticated;
select pg_temp.as_user('91000000-0000-0000-0000-000000000001');
select is((select count(*)::int from public.kiosks_for_partner('9a000000-0000-0000-0000-0000000000aa')), 1, 'now it is offered');

select * from finish();
rollback;
