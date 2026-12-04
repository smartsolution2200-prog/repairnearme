-- Admin audit log viewer. Run with: npm run db:test
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email) values
  ('e1000000-0000-0000-0000-000000000001', 'log-user@test.invalid'),
  ('e6000000-0000-0000-0000-000000000006', 'log-admin@test.invalid');
insert into public.user_roles (user_id, role_code) values ('e6000000-0000-0000-0000-000000000006', 'admin');
insert into public.audit_logs (actor_id, action, entity_type, entity_id, details) values
  ('e1000000-0000-0000-0000-000000000001', 'zz_test.one', 'zz_thing', 'x1', '{"n": 1}'),
  ('e1000000-0000-0000-0000-000000000001', 'zz_test.two', 'zz_thing', 'x2', '{"n": 2}'),
  (null, 'zz_other.three', 'zz_other', 'x1', '{"n": 3}');

set local role authenticated;
set local request.jwt.claims = '{"sub": "e1000000-0000-0000-0000-000000000001", "role": "authenticated"}';
select throws_ok($$select * from public.admin_audit_log()$$, '42501', null, 'a normal user cannot read the log');

set local request.jwt.claims = '{"sub": "e6000000-0000-0000-0000-000000000006", "role": "authenticated"}';
select results_eq($$select action, actor_email from public.admin_audit_log('zz_test.')$$,
  $$values ('zz_test.two'::text, 'log-user@test.invalid'::text), ('zz_test.one', 'log-user@test.invalid')$$,
  'an admin filters by action, newest first, with the actor''s email');
select results_eq($$select action from public.admin_audit_log(null, 'zz_other')$$, $$values ('zz_other.three'::text)$$,
  'filter by entity type');
select is((select count(*)::int from public.admin_audit_log(p_entity_id => 'x1') where action like 'zz_%'), 2, 'filter by entity id');
select results_eq($$select action from public.admin_audit_log('zz_test.', p_limit => 1)$$, $$values ('zz_test.two'::text)$$, 'page size');
select results_eq(
  $$select action from public.admin_audit_log('zz_test.', p_before => (select max(id) from public.admin_audit_log('zz_test.')))$$,
  $$values ('zz_test.one'::text)$$, 'next page by cursor');
select is_empty($$select 1 from public.admin_audit_log('zz\_%')$$, 'wildcards in the filter are not special');

set local role anon;
select throws_ok($$select * from public.admin_audit_log()$$, '42501', null, 'visitors cannot call it');
reset role;
select * from finish();
rollback;
