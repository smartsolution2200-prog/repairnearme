-- Kiosk collection points: booking, hand-overs, codes, payment check, commission.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path to public, extensions;
select * from no_plan();

insert into auth.users (id, email) values
  ('81000000-0000-0000-0000-000000000001', 'k-cust@test.invalid'),
  ('82000000-0000-0000-0000-000000000002', 'k-other@test.invalid'),
  ('83000000-0000-0000-0000-000000000003', 'k-owner@test.invalid'),
  ('86000000-0000-0000-0000-000000000006', 'k-admin@test.invalid');
insert into public.user_roles (user_id, role_code) values ('86000000-0000-0000-0000-000000000006', 'admin');
insert into public.partners (id, legal_name, display_name, cvr, email, status, offers_dropoff) values
  ('8a000000-0000-0000-0000-0000000000aa', 'K A ApS', 'K Shop A', '36000001', 'a@test.invalid', 'approved', true),
  ('8b000000-0000-0000-0000-0000000000bb', 'K B ApS', 'K Shop B', '36000002', 'b@test.invalid', 'approved', true);
insert into public.partner_employees (partner_id, user_id, role) values
  ('8a000000-0000-0000-0000-0000000000aa', '83000000-0000-0000-0000-000000000003', 'owner');
insert into public.partner_services (partner_id, category_id, price_from_ore)
  select p, (select id from public.service_categories where slug = 'screen-replacement'), 50000
  from unnest(array['8a000000-0000-0000-0000-0000000000aa', '8b000000-0000-0000-0000-0000000000bb']::uuid[]) p
  on conflict (partner_id, category_id) do update set price_from_ore = excluded.price_from_ore;

create temp table _k (name text primary key, id uuid, v text);
grant all on _k to public;
-- Runs a kiosk function the way the website's server does.
-- A hand-over with its photo.
create function pg_temp.step(k text, c text, a text) returns uuid language sql as $$
  select public.kiosk_step(k, c, a, 'jobs/' || (public.kiosk_lookup(k, c) ->> 'job_id') || '/handover-' || replace(gen_random_uuid()::text, '-', '') || '.jpg') $$;
create function pg_temp.home(k text) returns jsonb language sql as $$ select public.kiosk_home(repeat(k, 64)) $$;

-- Admin sets up two kiosks.
set local role authenticated;
set local request.jwt.claims = '{"sub": "81000000-0000-0000-0000-000000000001", "role": "authenticated"}';
select throws_ok($$select public.admin_kiosks()$$, '42501', null, 'customers cannot list kiosks for admins');
select throws_ok($$select public.admin_save_kiosk(null, '{}', '{}')$$, '42501', null, 'customers cannot add a kiosk');
select throws_ok($$select * from public.kiosk_handovers$$, '42501', null, 'the hand-over table is closed');
select throws_ok($$select public.kiosk_home(repeat('a', 64))$$, '42501', null, 'the kiosk functions are closed to users');
set local request.jwt.claims = '{"sub": "86000000-0000-0000-0000-000000000006", "role": "authenticated"}';
insert into _k select 'k1', public.admin_save_kiosk(null, '{"name":"Kiosk One","street":"Gade 1","postcode":"2200","city":"Kbh N","commission_kind":"percent","percent_bp":1000,"turnaround_hours":48}', array['8a000000-0000-0000-0000-0000000000aa']::uuid[]);
insert into _k select 'k2', public.admin_save_kiosk(null, '{"name":"Kiosk Two","street":"Gade 2","postcode":"2100","city":"Kbh","commission_kind":"fixed","fixed_ore":4000,"turnaround_hours":24}', array['8a000000-0000-0000-0000-0000000000aa']::uuid[]);
select is((select count(*)::int from public.kiosks_for_partner('8a000000-0000-0000-0000-0000000000aa')), 0, 'a kiosk without an app link is not offered yet');
select public.admin_set_kiosk_key((select id from _k where name = 'k1'), repeat('a', 64));
select public.admin_set_kiosk_key((select id from _k where name = 'k2'), repeat('b', 64));
reset role;
insert into public.contract_parties (kind, subject_id, required) select 'kiosk', id, false from _k where name in ('k1', 'k2'); -- contracts: see 33
set local role authenticated;
select is((select count(*)::int from public.kiosks_for_partner('8a000000-0000-0000-0000-0000000000aa')), 2, 'both kiosks are offered by shop A');
select is((select count(*)::int from public.kiosks_for_partner('8b000000-0000-0000-0000-0000000000bb')), 0, 'shop B does not use kiosks');
select ok(not (public.admin_kiosks() -> 0 ? 'key_hash'), 'the key hash is never shown');

-- Bookings.
set local request.jwt.claims = '{"sub": "81000000-0000-0000-0000-000000000001", "role": "authenticated"}';
insert into _k select n, r.job_id, r.reference from unnest(array['j1', 'j2', 'j3']) n cross join lateral public.create_repair_request(
  '8a000000-0000-0000-0000-0000000000aa', 'screen-replacement', null, 'iPhone ' || n, 'The screen is cracked and black.', 'dropoff', null, 'Kim Kunde', '12345678') r;
insert into _k select 'b1', r.job_id from public.create_repair_request('8b000000-0000-0000-0000-0000000000bb', 'screen-replacement', null, 'iPhone', 'The screen is cracked and black.', 'dropoff', null, 'Kim Kunde', '12345678') r;
select lives_ok($$select public.choose_job_kiosk((select id from _k where name = 'j1'), (select id from _k where name = 'k1'))$$, 'the customer picks a kiosk');
select lives_ok($$select public.choose_job_kiosk((select id from _k where name = 'j2'), (select id from _k where name = 'k2'))$$, 'and another one');
select lives_ok($$select public.choose_job_kiosk((select id from _k where name = 'j3'), (select id from _k where name = 'k1'))$$, 'third booking');
select throws_ok($$select public.choose_job_kiosk((select id from _k where name = 'j1'), (select id from _k where name = 'k2'))$$, '23505', null, 'one kiosk per booking');
select throws_ok($$select public.choose_job_kiosk((select id from _k where name = 'b1'), (select id from _k where name = 'k1'))$$, '22023', null, 'not a kiosk of that shop');
insert into _k select 'cust_' || k.name, k.id, jk.code from _k k join public.job_kiosks((select array_agg(id) from _k where name like 'j_')) jk on jk.job_id = k.id where k.name like 'j_';
set local request.jwt.claims = '{"sub": "82000000-0000-0000-0000-000000000002", "role": "authenticated"}';
select is((select count(*)::int from public.job_kiosks((select array_agg(id) from _k))), 0, 'strangers see no codes');
select throws_ok($$select public.choose_job_kiosk((select id from _k where name = 'j1'), (select id from _k where name = 'k1'))$$, 'P0002', null, 'strangers cannot pick a kiosk');
set local request.jwt.claims = '{"sub": "83000000-0000-0000-0000-000000000003", "role": "authenticated"}';
select is((select code from public.job_kiosks((select array_agg(id) from _k where name = 'j1'))), null, 'the shop gets its code only after accepting');
select is(public.set_repair_job_status(id, 'accepted')::text, 'accepted', 'the shop accepts ' || name) from _k where name in ('j1', 'j2');
insert into _k select 'shop_' || k.name, k.id, jk.code from _k k join public.job_kiosks((select array_agg(id) from _k where name in ('j1', 'j2'))) jk on jk.job_id = k.id where k.name like 'j_';
select isnt((select v from _k where name = 'shop_j1'), (select v from _k where name = 'cust_j1'), 'the two codes differ');
select throws_ok($$select public.set_repair_job_status((select id from _k where name = 'j1'), 'device_received')$$, '22023', null, 'the shop cannot skip the kiosk');

-- At the kiosk.
set local role service_role;
select is(public.kiosk_home(repeat('c', 64)), null, 'an unknown key opens nothing');
select throws_ok($$select public.kiosk_lookup(repeat('c', 64), 'x')$$, '42501', null, 'an unknown key cannot look up');
select is(public.kiosk_lookup(repeat('a', 64), 'ZZZZZZZZ') ->> 'blocked', 'unknown', 'unknown code');
select is(public.kiosk_lookup(repeat('b', 64), (select v from _k where name = 'cust_j1')) ->> 'blocked', 'other_kiosk', 'code of another kiosk');
select is(public.kiosk_lookup(repeat('a', 64), (select v from _k where name = 'shop_j1')) ->> 'blocked', 'need_customer_code', 'the shop code cannot drop off');
select is(public.kiosk_lookup(repeat('a', 64), (select v from _k where name = 'j1')) ->> 'action', 'receive', 'the booking number works for dropping off');
select is(pg_temp.step(repeat('a', 64), (select v from _k where name = 'j1'), 'receive'), (select id from _k where name = 'j1'), 'device received');
select throws_ok($$select pg_temp.step(repeat('a', 64), (select v from _k where name = 'cust_j1'), 'receive')$$, '22023', null, 'not twice');
select is((select due_at - dropped_at from public.kiosk_handovers where job_id = (select id from _k where name = 'j1')), interval '48 hours', 'the deadline follows the kiosk');
select is(jsonb_array_length(pg_temp.home('a') -> 'items'), 1, 'the kiosk sees the device');
select is(public.kiosk_lookup(repeat('a', 64), (select v from _k where name = 'cust_j1')) ->> 'blocked', 'need_shop_code', 'the customer code cannot collect for the technician');
select is(public.kiosk_lookup(repeat('a', 64), (select v from _k where name = 'j1')) ->> 'blocked', 'need_code', 'the booking number cannot collect');
select lives_ok($$select pg_temp.step(repeat('a', 64), (select v from _k where name = 'shop_j1'), 'to_technician')$$, 'given to the technician');
select is((select status::text from public.repair_jobs where id = (select id from _k where name = 'j1')), 'device_received', 'the booking follows');
select is(public.kiosk_lookup(repeat('a', 64), (select v from _k where name = 'shop_j1')) ->> 'blocked', 'not_repaired', 'cannot come back before the repair');
set local role authenticated;
set local request.jwt.claims = '{"sub": "83000000-0000-0000-0000-000000000003", "role": "authenticated"}';
select public.set_repair_job_status((select id from _k where name = 'j1'), 'in_repair');
select public.set_repair_job_status((select id from _k where name = 'j1'), 'repair_completed');
select throws_ok($$select public.set_repair_job_status((select id from _k where name = 'j1'), 'ready_for_collection')$$, '22023', null, 'the shop cannot say it is at the kiosk');
set local role service_role;
select lives_ok($$select pg_temp.step(repeat('a', 64), (select v from _k where name = 'shop_j1'), 'receive_repaired')$$, 'repaired device back');
select is((select status::text from public.repair_jobs where id = (select id from _k where name = 'j1')), 'ready_for_collection', 'ready for the customer');
select is(public.kiosk_lookup(repeat('a', 64), (select v from _k where name = 'shop_j1')) ->> 'blocked', 'need_customer_code', 'only the customer collects');
select is(public.kiosk_lookup(repeat('a', 64), (select v from _k where name = 'cust_j1')) ->> 'blocked', 'unpaid', 'not handed out before payment');
select throws_ok($$select pg_temp.step(repeat('a', 64), (select v from _k where name = 'cust_j1'), 'hand_out')$$, '22023', null, 'refused as well');
set local role authenticated;
select public.set_job_paid((select id from _k where name = 'j1'), true);
set local role service_role;
select lives_ok($$select pg_temp.step(repeat('a', 64), (select v from _k where name = 'cust_j1'), 'hand_out')$$, 'handed out once paid');
select is((select status::text from public.repair_jobs where id = (select id from _k where name = 'j1')), 'completed', 'the booking is completed');
select is((select commission_ore from public.kiosk_handovers where job_id = (select id from _k where name = 'j1')), 5000, '10% of 500 kr');
select is((pg_temp.home('a') ->> 'month_ore')::int, 5000, 'the kiosk sees what it earned');
select is(public.kiosk_lookup(repeat('a', 64), (select v from _k where name = 'cust_j1')) ->> 'blocked', 'done', 'finished');

-- Declined price: back unrepaired, no payment needed, fixed commission.
select pg_temp.step(repeat('b', 64), (select v from _k where name = 'cust_j2'), 'receive');
select pg_temp.step(repeat('b', 64), (select v from _k where name = 'shop_j2'), 'to_technician');
set local role authenticated;
insert into _k (name, v) select 'quote', public.send_repair_quote((select id from _k where name = 'j2'), 90000)::text;
set local request.jwt.claims = '{"sub": "81000000-0000-0000-0000-000000000001", "role": "authenticated"}';
select public.answer_repair_quote((select v::bigint from _k where name = 'quote'), false);
set local role service_role;
select lives_ok($$select pg_temp.step(repeat('b', 64), (select v from _k where name = 'shop_j2'), 'receive_repaired')$$, 'an unrepaired device comes back');
select lives_ok($$select pg_temp.step(repeat('b', 64), (select v from _k where name = 'cust_j2'), 'hand_out')$$, 'and is handed out without payment');
select is((select commission_ore from public.kiosk_handovers where job_id = (select id from _k where name = 'j2')), 4000, 'fixed commission');

-- Cancelled while at the kiosk: straight back, no commission.
select pg_temp.step(repeat('a', 64), (select v from _k where name = 'cust_j3'), 'receive');
set local role authenticated;
select public.set_repair_job_status((select id from _k where name = 'j3'), 'cancelled');
set local role service_role;
select is(public.kiosk_lookup(repeat('a', 64), (select v from _k where name = 'cust_j3')) ->> 'action', 'hand_back', 'cancelled: hand back');
select lives_ok($$select pg_temp.step(repeat('a', 64), (select v from _k where name = 'cust_j3'), 'hand_back')$$, 'handed back');
select is((select commission_ore from public.kiosk_handovers where job_id = (select id from _k where name = 'j3')), 0, 'no commission');

-- Paying the kiosk, by-hand steps, closing the link.
set local role authenticated;
select throws_ok($$select public.admin_kiosk_step((select id from _k where name = 'j1'), 'hand_out')$$, '42501', null, 'customers cannot do steps by hand');
set local request.jwt.claims = '{"sub": "86000000-0000-0000-0000-000000000006", "role": "authenticated"}';
select is((select count(*)::int from public.admin_kiosk_handovers(false) where reference in (select v from _k)), 3, 'three finished hand-overs');
select throws_ok($$select public.admin_kiosk_commission_paid((select id from _k where name = 'k1'), 1)$$, '22023', null, 'a different amount is refused');
select lives_ok($$select public.admin_kiosk_commission_paid((select id from _k where name = 'k1'), 5000)$$, 'marked as paid');
select throws_ok($$select public.admin_kiosk_commission_paid((select id from _k where name = 'k1'), 5000)$$, '22023', null, 'not twice');
select lives_ok($$select public.admin_set_kiosk_key((select id from _k where name = 'k1'), null)$$, 'the link is closed');
set local role service_role;
select is(pg_temp.home('a'), null, 'the old link opens nothing');
select * from finish();
rollback;
