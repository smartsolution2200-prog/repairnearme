-- Pictures for the main categories: only admins change them. Run with: npm run db:test
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email) values
  ('c1000000-0000-0000-0000-000000000001', 'cp-admin@test.invalid'),
  ('c2000000-0000-0000-0000-000000000002', 'cp-user@test.invalid');
insert into public.user_roles (user_id, role_code) values ('c1000000-0000-0000-0000-000000000001', 'admin');

select is((select public and file_size_limit = 2097152 from storage.buckets where id = 'category-images'), true, 'public bucket, 2 MB');
set local role authenticated;
set local request.jwt.claims = '{"sub": "c2000000-0000-0000-0000-000000000002", "role": "authenticated"}';
update public.main_categories set image_path = 'categories/hack-1.png' where slug = 'plumbing';
select throws_ok($$insert into storage.objects (bucket_id, name) values ('category-images', 'categories/a-1.png')$$, '42501', null, 'others cannot upload');
select is((select image_path from public.main_categories where slug = 'plumbing') is distinct from 'categories/hack-1.png', true, 'others cannot change a picture');
set local request.jwt.claims = '{"sub": "c1000000-0000-0000-0000-000000000001", "role": "authenticated"}';
select lives_ok($$insert into storage.objects (bucket_id, name) values ('category-images', 'categories/a-1.png')$$, 'admins can upload');
update public.main_categories set image_path = 'categories/a-1.png' where slug = 'plumbing';
select throws_ok($$update public.main_categories set image_path = 'https://evil.example/x.png' where slug = 'plumbing'$$, '23514', null, 'odd paths are refused');
set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select is((select image_path from public.main_categories where slug = 'plumbing'), 'categories/a-1.png', 'visitors see the picture');
reset role;

select * from finish();
rollback;
