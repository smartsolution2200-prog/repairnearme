-- Repair tracker: admin-set late limits in site_settings.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path to public, extensions;
select plan(6);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'admin@test.dk'),
  ('00000000-0000-0000-0000-0000000000c1', 'cust@test.dk');
insert into public.user_roles (user_id, role_code) values ('00000000-0000-0000-0000-0000000000a1', 'admin');
delete from public.site_settings where key in ('job_reply_hours', 'job_step_hours');

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select throws_ok($$ select public.admin_save_setting('job_step_hours', '48') $$, '42501', null, 'a customer cannot set a limit');

set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select lives_ok($$ select public.admin_save_setting('job_step_hours', '48') $$, 'admin sets the step limit');
select lives_ok($$ select public.admin_save_setting('job_reply_hours', '4') $$, 'admin sets the reply limit');
select throws_ok($$ select public.admin_save_setting('job_reply_hours', 'abc') $$, '23514', null, 'a limit must be a whole number');
select throws_ok($$ select public.admin_save_setting('job_reply_hours', '0') $$, '23514', null, 'a limit must be at least 1 hour');
select results_eq($$ select key || '=' || value from public.site_settings where key like 'job_%' order by key $$,
  $$ values ('job_reply_hours=4'), ('job_step_hours=48') $$, 'everyone can read the limits');

select * from finish();
rollback;
