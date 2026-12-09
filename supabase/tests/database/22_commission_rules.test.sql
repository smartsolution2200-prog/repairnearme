-- Commission rules: who may set and read them, and which rule applies. Run with: npm run db:test
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

-- Start from no rules (a live project may already have some).
update public.commission_rules set active = false where active;

insert into auth.users (id, email) values
  ('f1000000-0000-0000-0000-000000000001', 'cm-admin@test.invalid'),
  ('f2000000-0000-0000-0000-000000000002', 'cm-shop-a@test.invalid'),
  ('f3000000-0000-0000-0000-000000000003', 'cm-shop-b@test.invalid'),
  ('f4000000-0000-0000-0000-000000000004', 'cm-tech-a@test.invalid'),
  ('f5000000-0000-0000-0000-000000000005', 'cm-customer@test.invalid');
insert into public.user_roles (user_id, role_code) values ('f1000000-0000-0000-0000-000000000001', 'admin');
insert into public.partners (id, legal_name, display_name, cvr, email, status) values
  ('fa000000-0000-0000-0000-0000000000aa', 'Shop A ApS', 'Shop A', '39000001', 'a@test.invalid', 'approved'),
  ('fb000000-0000-0000-0000-0000000000bb', 'Shop B ApS', 'Shop B', '39000002', 'b@test.invalid', 'approved');
insert into public.partner_employees (partner_id, user_id, role) values
  ('fa000000-0000-0000-0000-0000000000aa', 'f2000000-0000-0000-0000-000000000002', 'owner'),
  ('fb000000-0000-0000-0000-0000000000bb', 'f3000000-0000-0000-0000-000000000003', 'owner'),
  ('fa000000-0000-0000-0000-0000000000aa', 'f4000000-0000-0000-0000-000000000004', 'technician');

create temp table _ids (name text primary key, id uuid);
grant all on _ids to public;
insert into _ids select 'screen', id from public.service_categories where slug = 'screen-replacement';

set local role authenticated;
-- Shops and customers cannot set commission.
set local request.jwt.claims = '{"sub": "f2000000-0000-0000-0000-000000000002", "role": "authenticated"}';
select throws_ok($$select public.save_commission_rule(null, 'fa000000-0000-0000-0000-0000000000aa', null, 'percent', 0, null, null, null, null)$$,
  '42501', null, 'a shop cannot set its own commission');
select throws_ok($$insert into public.commission_rules (kind, percent_bp) values ('percent', 0)$$, '42501', null, 'no direct writes');

set local request.jwt.claims = '{"sub": "f1000000-0000-0000-0000-000000000001", "role": "authenticated"}';
select is((select count(*)::int from public.commission_preview('fa000000-0000-0000-0000-0000000000aa', null, 100000)), 0,
  'no rule, no commission');
insert into _ids select 'global', public.save_commission_rule(null, null, null, 'percent', 1500, null, null, null, '  Standard  rate ');
select results_eq($$select kind::text, percent_bp, fixed_ore, note from public.commission_rules$$,
  $$values ('percent', 1500, null::integer, 'Standard rate'::text)$$, 'the admin sets a platform-wide 15 %');
select throws_ok($$select public.save_commission_rule(null, null, null, 'percent', 1200, null, null, null, null)$$,
  '23505', null, 'only one standing platform-wide rule');
select throws_ok($$select public.save_commission_rule(null, null, null, 'percent', 10001, null, null, null, null)$$,
  '22023', null, 'more than 100 % is refused');
select throws_ok($$select public.save_commission_rule(null, null, null, 'fixed', null, 5000, '2026-12-10', '2026-12-01', null)$$,
  '22023', null, 'an end before the start is refused');
select results_eq($$select commission_ore, partner_ore from public.commission_preview('fa000000-0000-0000-0000-0000000000aa', null, 100000)$$,
  $$values (15000, 85000)$$, '15 % of 1,000 kr. is 150 kr.');

insert into _ids select 'cat', public.save_commission_rule(null, null, (select id from _ids where name = 'screen'), 'percent', 1000, null, null, null, null);
insert into _ids select 'shopB', public.save_commission_rule(null, 'fb000000-0000-0000-0000-0000000000bb', null, 'fixed', null, 15000, null, null, null);
select results_eq($$select rule_id, commission_ore from public.commission_preview('fa000000-0000-0000-0000-0000000000aa', (select id from _ids where name = 'screen'), 100000)$$,
  $$select id, 10000 from _ids where name = 'cat'$$, 'a category rule beats the platform-wide rule');
select results_eq($$select rule_id, commission_ore from public.commission_preview('fb000000-0000-0000-0000-0000000000bb', (select id from _ids where name = 'screen'), 100000)$$,
  $$select id, 15000 from _ids where name = 'shopB'$$, 'a shop rule beats a category rule');
select results_eq($$select commission_ore, partner_ore from public.commission_preview('fb000000-0000-0000-0000-0000000000bb', null, 9900)$$,
  $$values (9900, 0)$$, 'a fixed commission is never more than the amount');
insert into _ids select 'promo', public.save_commission_rule(null, null, null, 'percent', 500,
  null, (now() at time zone 'Europe/Copenhagen')::date - 1, (now() at time zone 'Europe/Copenhagen')::date + 1, 'Launch offer');
select results_eq($$select rule_id from public.commission_preview('fa000000-0000-0000-0000-0000000000aa', null, 100000)$$,
  $$select id from _ids where name = 'promo'$$, 'a running promotional rule beats the standing rule');
select results_eq($$select rule_id from public.commission_preview('fa000000-0000-0000-0000-0000000000aa', null, 100000, (now() at time zone 'Europe/Copenhagen')::date + 5)$$,
  $$select id from _ids where name = 'global'$$, 'after the promotion the standing rule applies again');
select lives_ok($$select public.set_commission_rule_active((select id from _ids where name = 'cat'), false)$$, 'the admin switches a rule off');
select results_eq($$select rule_id from public.commission_preview('fa000000-0000-0000-0000-0000000000aa', (select id from _ids where name = 'screen'), 100000, (now() at time zone 'Europe/Copenhagen')::date + 5)$$,
  $$select id from _ids where name = 'global'$$, 'a switched-off rule no longer applies');
select lives_ok($$select public.save_commission_rule((select id from _ids where name = 'global'), null, null, 'fixed', null, 12500, null, null, null)$$,
  'the admin changes a rule to a fixed amount');
select results_eq($$select kind::text, percent_bp, fixed_ore from public.commission_rules where id = (select id from _ids where name = 'global')$$,
  $$values ('fixed', null::integer, 12500)$$, 'the old percentage is cleared');
select is((select count(*)::int from public.audit_logs where entity_type = 'commission_rule'), 6, 'every change is audit logged');

-- Shop A's owner sees its own and shared rules, not shop B's; a technician sees none.
set local request.jwt.claims = '{"sub": "f2000000-0000-0000-0000-000000000002", "role": "authenticated"}';
select is((select count(*)::int from public.commission_rules), 3, 'a shop owner sees platform and category rules');
select is((select count(*)::int from public.commission_rules where partner_id is not null), 0, 'a shop owner does not see another shop''s rule');
select lives_ok($$select * from public.commission_preview('fa000000-0000-0000-0000-0000000000aa', null, 100000)$$, 'a shop owner previews its commission');
select throws_ok($$select * from public.commission_preview('fb000000-0000-0000-0000-0000000000bb', null, 100000)$$,
  '42501', null, 'but not another shop''s');
set local request.jwt.claims = '{"sub": "f4000000-0000-0000-0000-000000000004", "role": "authenticated"}';
select is_empty($$select 1 from public.commission_rules$$, 'a technician sees no commission rules');
set local request.jwt.claims = '{"sub": "f5000000-0000-0000-0000-000000000005", "role": "authenticated"}';
select is_empty($$select 1 from public.commission_rules$$, 'a customer sees no commission rules');
set local role anon;
select throws_ok($$select 1 from public.commission_rules$$, '42501', null, 'visitors cannot read commission rules');
reset role;

select * from finish();
rollback;
