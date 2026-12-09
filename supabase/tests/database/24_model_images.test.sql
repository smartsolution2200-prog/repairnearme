-- Model pictures: storage bucket and who may set them. Run with: npm run db:test
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

create temp table _m as select id from public.device_models order by id limit 1;
grant all on _m to public;
insert into auth.users (id, email) values
  ('c1000000-0000-0000-0000-000000000001', 'img-admin@test.invalid'),
  ('c2000000-0000-0000-0000-000000000002', 'img-user@test.invalid');
insert into public.user_roles (user_id, role_code) values ('c1000000-0000-0000-0000-000000000001', 'admin');

select results_eq($$select public, file_size_limit from storage.buckets where id = 'model-images'$$,
  $$values (true, 2097152::bigint)$$, 'public bucket, 2 MB limit');

set local role authenticated;
set local request.jwt.claims = '{"sub": "c2000000-0000-0000-0000-000000000002", "role": "authenticated"}';
select throws_ok($$insert into storage.objects (bucket_id, name) values ('model-images', 'models/x.png')$$,
  '42501', null, 'a normal user cannot upload');
update public.device_models set image_path = 'models/x.png' where id = (select id from _m);

set local request.jwt.claims = '{"sub": "c1000000-0000-0000-0000-000000000001", "role": "authenticated"}';
select is((select count(*)::int from public.device_models where image_path is not null), 0, 'a normal user cannot set a model picture');
select lives_ok($$insert into storage.objects (bucket_id, name) values ('model-images', 'models/test-1.png')$$, 'an admin uploads');
select lives_ok($$update public.device_models set image_path = 'models/test-1.png' where id = (select id from _m)$$, 'an admin sets a model picture');
select throws_ok($$update public.device_models set image_path = '../etc/passwd' where id = (select id from _m)$$,
  '23514', null, 'odd paths are refused');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('other-bucket', 'x.png')$$,
  null, null, 'the admin rule covers only this bucket');

set local role anon;
select is((select count(*)::int from public.device_models where image_path is not null), 1, 'visitors see the picture path');
reset role;

select * from finish();
rollback;
