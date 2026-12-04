-- Messages on a booking. Run with: npm run db:test
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email) values
  ('91000000-0000-0000-0000-000000000001', 'msg-customer@test.invalid'),
  ('92000000-0000-0000-0000-000000000002', 'msg-other@test.invalid'),
  ('93000000-0000-0000-0000-000000000003', 'msg-owner@test.invalid'),
  ('94000000-0000-0000-0000-000000000004', 'msg-tech@test.invalid'),
  ('95000000-0000-0000-0000-000000000005', 'msg-owner-b@test.invalid'),
  ('96000000-0000-0000-0000-000000000006', 'msg-admin@test.invalid');
insert into public.user_roles (user_id, role_code) values ('96000000-0000-0000-0000-000000000006', 'admin');
insert into public.partners (id, legal_name, display_name, cvr, email, status, offers_dropoff) values
  ('9a000000-0000-0000-0000-0000000000aa', 'Msg A ApS', 'Msg Shop A', '37000001', 'ma@test.invalid', 'approved', true),
  ('9b000000-0000-0000-0000-0000000000bb', 'Msg B ApS', 'Msg Shop B', '37000002', 'mb@test.invalid', 'approved', true);
insert into public.partner_employees (partner_id, user_id, role) values
  ('9a000000-0000-0000-0000-0000000000aa', '93000000-0000-0000-0000-000000000003', 'owner'),
  ('9a000000-0000-0000-0000-0000000000aa', '94000000-0000-0000-0000-000000000004', 'technician'),
  ('9b000000-0000-0000-0000-0000000000bb', '95000000-0000-0000-0000-000000000005', 'owner');
insert into public.partner_services (partner_id, category_id, price_from_ore) values
  ('9a000000-0000-0000-0000-0000000000aa', (select id from public.service_categories where slug = 'screen-replacement'), 49900);

create temp table _jobs (name text primary key, id uuid);
grant all on _jobs to public;

set local role authenticated;
set local request.jwt.claims = '{"sub": "91000000-0000-0000-0000-000000000001", "role": "authenticated"}';
insert into _jobs select 'one', job_id from public.create_repair_request(
  '9a000000-0000-0000-0000-0000000000aa', 'screen-replacement', null, null, 'Screen cracked in the corner.',
  'dropoff', null, 'Kim Kunde', '+45 12 34 56 78');
insert into _jobs select 'two', job_id from public.create_repair_request(
  '9a000000-0000-0000-0000-0000000000aa', 'screen-replacement', null, null, 'Screen cracked in the middle.',
  'dropoff', null, 'Kim Kunde', '+45 12 34 56 78');

select lives_ok($$select public.post_repair_job_message((select id from _jobs where name = 'one'), '  Can I come at 10?  ')$$,
  'the customer writes a message');
select results_eq($$select sender_kind, body from public.repair_job_messages$$, $$values ('customer', 'Can I come at 10?')$$,
  'the message is stored trimmed with who sent it');
select throws_ok($$select public.post_repair_job_message((select id from _jobs where name = 'one'), '   ')$$,
  '22023', null, 'an empty message is refused');
select throws_ok($$insert into public.repair_job_messages (job_id, sender_kind, body) values ((select id from _jobs where name = 'one'), 'admin', 'x')$$,
  '42501', null, 'messages cannot be written directly');
select throws_ok($$update public.repair_job_messages set body = 'changed'$$, '42501', null, 'messages cannot be edited');

set local request.jwt.claims = '{"sub": "94000000-0000-0000-0000-000000000004", "role": "authenticated"}';
select lives_ok($$select public.post_repair_job_message((select id from _jobs where name = 'one'), 'Yes, see you then.')$$,
  'a technician of the shop answers');
select is((select count(*)::int from public.repair_job_messages), 2, 'the shop reads the conversation');

set local request.jwt.claims = '{"sub": "92000000-0000-0000-0000-000000000002", "role": "authenticated"}';
select is_empty($$select 1 from public.repair_job_messages$$, 'another customer reads nothing');
select throws_ok($$select public.post_repair_job_message((select id from _jobs where name = 'one'), 'hi')$$,
  'P0002', null, 'another customer cannot write');
set local request.jwt.claims = '{"sub": "95000000-0000-0000-0000-000000000005", "role": "authenticated"}';
select is_empty($$select 1 from public.repair_job_messages$$, 'another shop reads nothing');
select throws_ok($$select public.post_repair_job_message((select id from _jobs where name = 'one'), 'hi')$$,
  'P0002', null, 'another shop cannot write');

set local request.jwt.claims = '{"sub": "96000000-0000-0000-0000-000000000006", "role": "authenticated"}';
select lives_ok($$select public.post_repair_job_message((select id from _jobs where name = 'one'), 'Support here, all good.')$$,
  'an admin writes');
select is((select sender_kind from public.repair_job_messages order by id desc limit 1), 'admin', 'marked as from the platform');

set local request.jwt.claims = '{"sub": "91000000-0000-0000-0000-000000000001", "role": "authenticated"}';
select public.set_repair_job_status((select id from _jobs where name = 'two'), 'cancelled');
select throws_ok($$select public.post_repair_job_message((select id from _jobs where name = 'two'), 'hello?')$$,
  '22023', null, 'no messages on a cancelled job');

reset role;
select is((select count(*)::int from public.audit_logs where action = 'repair_job.message'
  and entity_id in (select id::text from _jobs)), 3, 'each message is in the audit log');
select is((select count(*)::int from public.audit_logs where action = 'repair_job.message'
  and entity_id in (select id::text from _jobs) and details ? 'body'), 0, 'the audit log does not copy the text');
set local role anon;
select throws_ok($$select 1 from public.repair_job_messages$$, '42501', null, 'visitors cannot read messages');
reset role;
select * from finish();
rollback;
