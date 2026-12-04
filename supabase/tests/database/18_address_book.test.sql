-- Saved addresses and table rights. Run with: npm run db:test
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email) values
  ('d1000000-0000-0000-0000-000000000001', 'addr-one@test.invalid'),
  ('d2000000-0000-0000-0000-000000000002', 'addr-two@test.invalid');
insert into public.addresses (id, user_id, label, street, postcode, city, is_default) values
  ('da000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000001', 'Home', 'Nørrebrogade 1', '2200', 'København N', true),
  ('da000000-0000-0000-0000-000000000002', 'd1000000-0000-0000-0000-000000000001', 'Work', 'Vesterbrogade 2', '1620', 'København V', false),
  ('db000000-0000-0000-0000-000000000003', 'd2000000-0000-0000-0000-000000000002', null, 'Amagerbrogade 3', '2300', 'København S', true);

set local role authenticated;
set local request.jwt.claims = '{"sub": "d1000000-0000-0000-0000-000000000001", "role": "authenticated"}';
select lives_ok($$select public.set_default_address('da000000-0000-0000-0000-000000000002')$$, 'a user picks another default');
select results_eq($$select label, is_default from public.addresses order by label$$,
  $$values ('Home'::text, false), ('Work'::text, true)$$, 'only the new one is the default');
select throws_ok($$select public.set_default_address('db000000-0000-0000-0000-000000000003')$$, 'P0002', null,
  'someone else''s address cannot be made the default');

set local request.jwt.claims = '{"sub": "d2000000-0000-0000-0000-000000000002", "role": "authenticated"}';
select results_eq($$select is_default from public.addresses$$, $$values (true)$$, 'the other user''s default is untouched');

set local role anon;
select throws_ok($$select 1 from public.addresses$$, '42501', null, 'visitors cannot read addresses');
reset role;
select ok(not has_table_privilege('authenticated', 'public.addresses', 'TRUNCATE')
  and not has_table_privilege('anon', 'public.partners', 'TRUNCATE'), 'users and visitors cannot empty tables');
select is((select count(*)::int from information_schema.role_table_grants where table_schema = 'public'
  and grantee in ('anon', 'authenticated') and privilege_type in ('TRUNCATE', 'TRIGGER', 'REFERENCES')), 0,
  'no truncate, trigger or references rights for visitors or users');
select * from finish();
rollback;
