-- Admin user list and manual email confirmation. Run with: npm run db:test
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email, email_confirmed_at) values
  ('f1000000-0000-0000-0000-00000000000a', 'adm-admin@test.invalid', now()),
  ('f2000000-0000-0000-0000-00000000000b', 'adm-waiting@test.invalid', null),
  ('f3000000-0000-0000-0000-00000000000c', 'adm-customer@test.invalid', now());
insert into public.user_roles (user_id, role_code) values ('f1000000-0000-0000-0000-00000000000a', 'admin');

-- A customer cannot list or confirm.
set local role authenticated;
set local request.jwt.claims = '{"sub": "f3000000-0000-0000-0000-00000000000c", "role": "authenticated"}';
select throws_ok($$select * from public.admin_list_users()$$, '42501', null, 'a customer cannot list accounts');
select throws_ok($$select public.admin_confirm_email('f2000000-0000-0000-0000-00000000000b')$$,
  '42501', null, 'a customer cannot confirm an email');

-- The admin lists, searches and confirms.
set local request.jwt.claims = '{"sub": "f1000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select results_eq(
  $$select email from public.admin_list_users('adm-', true)$$,
  $$values ('adm-waiting@test.invalid')$$,
  'the admin sees unconfirmed accounts');
select results_eq(
  $$select count(*)::int from public.admin_list_users('ADM-')$$,
  $$values (3)$$,
  'search ignores case');
select is_empty($$select 1 from public.admin_list_users('adm\_%')$$, 'search treats % and _ as text');
select isnt(public.admin_confirm_email('f2000000-0000-0000-0000-00000000000b'), null, 'the admin confirms an email');
reset role;
select isnt((select email_confirmed_at from auth.users where id = 'f2000000-0000-0000-0000-00000000000b'), null,
  'the account is now confirmed');
select results_eq(
  $$select actor_id, action, entity_id from public.audit_logs
    where action = 'user.email_confirmed_by_admin' and entity_id = 'f2000000-0000-0000-0000-00000000000b'$$,
  $$values ('f1000000-0000-0000-0000-00000000000a'::uuid, 'user.email_confirmed_by_admin', 'f2000000-0000-0000-0000-00000000000b')$$,
  'the confirmation is in the audit log with the admin');
set local role authenticated;
select lives_ok($$select public.admin_confirm_email('f2000000-0000-0000-0000-00000000000b')$$,
  'confirming again does nothing and does not fail');
select throws_ok($$select public.admin_confirm_email('f9000000-0000-0000-0000-000000000009')$$,
  'P0002', null, 'an unknown account is reported');
reset role;
select is((select count(*)::int from public.audit_logs where action = 'user.email_confirmed_by_admin'
  and entity_id = 'f2000000-0000-0000-0000-00000000000b'), 1, 'only the first confirmation is logged');

set local role anon;
select throws_ok($$select * from public.admin_list_users()$$, '42501', null, 'visitors cannot call it');
reset role;
select * from finish();
rollback;
