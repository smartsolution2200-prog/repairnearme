-- Help and problem reports. Run with: npm run db:test
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email) values
  ('c1000000-0000-0000-0000-000000000001', 'sup-customer@test.invalid'),
  ('c2000000-0000-0000-0000-000000000002', 'sup-other@test.invalid'),
  ('c3000000-0000-0000-0000-000000000003', 'sup-owner@test.invalid'),
  ('c6000000-0000-0000-0000-000000000006', 'sup-admin@test.invalid');
insert into public.user_roles (user_id, role_code) values ('c6000000-0000-0000-0000-000000000006', 'admin');
insert into public.partners (id, legal_name, display_name, cvr, email, status, offers_dropoff) values
  ('ca000000-0000-0000-0000-0000000000aa', 'Sup A ApS', 'Sup Shop A', '36000001', 'supa@test.invalid', 'approved', true);
insert into public.partner_employees (partner_id, user_id, role) values
  ('ca000000-0000-0000-0000-0000000000aa', 'c3000000-0000-0000-0000-000000000003', 'owner');
insert into public.partner_services (partner_id, category_id, price_from_ore) values
  ('ca000000-0000-0000-0000-0000000000aa', (select id from public.service_categories where slug = 'screen-replacement'), 49900);

create temp table _jobs (name text primary key, id uuid);
create temp table _t (name text primary key, id bigint);
grant all on _jobs, _t to public;

set local role authenticated;
set local request.jwt.claims = '{"sub": "c1000000-0000-0000-0000-000000000001", "role": "authenticated"}';
insert into _jobs select 'one', job_id from public.create_repair_request(
  'ca000000-0000-0000-0000-0000000000aa', 'screen-replacement', null, null, 'Screen cracked in the corner.',
  'dropoff', null, 'Kim Kunde', '+45 12 34 56 78');

select throws_ok($$select public.create_support_ticket('booking', 'too short', (select id from _jobs))$$,
  '22023', null, 'a very short message is refused');
select throws_ok($$select public.create_support_ticket('nonsense', 'The shop did not answer my calls.')$$,
  '22023', null, 'an unknown topic is refused');
insert into _t select 'cust', public.create_support_ticket('booking', '  The shop did not answer my calls.  ', (select id from _jobs));
select results_eq($$select opener_kind, topic, status, partner_id from public.support_tickets$$,
  $$values ('customer', 'booking', 'open', 'ca000000-0000-0000-0000-0000000000aa'::uuid)$$, 'the customer opens a case about the booking');
select results_eq($$select sender_kind, body from public.support_ticket_messages$$,
  $$values ('customer', 'The shop did not answer my calls.')$$, 'the first message is stored trimmed');
select throws_ok($$insert into public.support_tickets (opener_kind, topic) values ('customer', 'other')$$, '42501', null, 'no direct writes');
select throws_ok($$select public.set_support_ticket_status((select id from _t where name = 'cust'), 'resolved')$$,
  '42501', null, 'the customer cannot change the status');

set local request.jwt.claims = '{"sub": "c2000000-0000-0000-0000-000000000002", "role": "authenticated"}';
select is_empty($$select 1 from public.support_tickets$$, 'another user sees no cases');
select is_empty($$select 1 from public.support_ticket_messages$$, 'or their messages');
select throws_ok($$select public.post_support_message((select id from _t where name = 'cust'), 'hello')$$,
  'P0002', null, 'another user cannot write on the case');
select throws_ok($$select public.create_support_ticket('booking', 'About someone else''s booking.', (select id from _jobs))$$,
  'P0002', null, 'another user cannot name someone else''s booking');
insert into _t select 'general', public.create_support_ticket('account', 'I cannot change my email address.');
select is((select count(*)::int from public.support_tickets), 1, 'a case without a booking works');

set local request.jwt.claims = '{"sub": "c3000000-0000-0000-0000-000000000003", "role": "authenticated"}';
select is_empty($$select 1 from public.support_tickets$$, 'the shop does not see the customer''s case');
insert into _t select 'shop', public.create_support_ticket('booking', 'The customer did not collect the phone.', (select id from _jobs));
select is((select opener_kind from public.support_tickets), 'partner', 'the shop opens its own case about the booking');

set local request.jwt.claims = '{"sub": "c6000000-0000-0000-0000-000000000006", "role": "authenticated"}';
select is((select count(*)::int from public.support_tickets where id in (select id from _t)), 3, 'an admin sees every case');
select lives_ok($$select public.post_support_message((select id from _t where name = 'cust'), 'We are calling the shop now.')$$, 'an admin answers');
select is((select status from public.support_tickets where id = (select id from _t where name = 'cust')), 'in_progress', 'an answer marks the case in progress');
select lives_ok($$select public.set_support_ticket_status((select id from _t where name = 'cust'), 'resolved')$$, 'an admin resolves it');
select ok((select resolved_at is not null from public.support_tickets where id = (select id from _t where name = 'cust')), 'with a time');
select throws_ok($$select public.set_support_ticket_status((select id from _t where name = 'cust'), 'closed')$$, '22023', null, 'an unknown status is refused');

set local request.jwt.claims = '{"sub": "c1000000-0000-0000-0000-000000000001", "role": "authenticated"}';
select is((select count(*)::int from public.support_ticket_messages), 2, 'the customer reads the answer');
select lives_ok($$select public.post_support_message((select id from _t where name = 'cust'), 'It happened again.')$$, 'the customer replies');
select results_eq($$select status, resolved_at is null from public.support_tickets$$, $$values ('open', true)$$, 'which opens the case again');
select throws_ok($$select public.post_support_message((select id from _t where name = 'cust'), '   ')$$, '22023', null, 'an empty reply is refused');

reset role;
select is((select count(*)::int from public.audit_logs where action like 'support.%'
  and entity_id in (select id::text from _t)), 6, 'cases, answers and status changes are in the audit log');
select is((select count(*)::int from public.audit_logs where action like 'support.%'
  and entity_id in (select id::text from _t) and details::text like '%calls%'), 0, 'the audit log does not copy the text');
set local role anon;
select throws_ok($$select 1 from public.support_tickets$$, '42501', null, 'visitors cannot read cases');
select throws_ok($$select public.create_support_ticket('other', 'Hello from a visitor here.')$$, '42501', null, 'visitors cannot open cases');
reset role;
select * from finish();
rollback;
