-- All repair categories: every category from request to matching professional to booking. Run with: npm run db:test
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email) values
  ('b1000000-0000-0000-0000-000000000001', 'ac-admin@test.invalid'),
  ('b2000000-0000-0000-0000-000000000002', 'ac-all@test.invalid'),
  ('b3000000-0000-0000-0000-000000000003', 'ac-phone@test.invalid'),
  ('b4000000-0000-0000-0000-000000000004', 'ac-far@test.invalid'),
  ('b5000000-0000-0000-0000-000000000005', 'ac-customer@test.invalid'),
  ('b6000000-0000-0000-0000-000000000006', 'ac-applicant@test.invalid');
insert into public.user_roles (user_id, role_code) values ('b1000000-0000-0000-0000-000000000001', 'admin');
insert into public.partners (id, legal_name, display_name, cvr, email, status, offers_dropoff, offers_home_visit) values
  ('ba000000-0000-0000-0000-0000000000aa', 'AC All ApS', 'AC All', '39500001', 'all@test.invalid', 'approved', true, true),
  ('bb000000-0000-0000-0000-0000000000bb', 'AC Phone ApS', 'AC Phone', '39500002', 'phone@test.invalid', 'approved', true, false),
  ('bc000000-0000-0000-0000-0000000000cc', 'AC Far ApS', 'AC Far', '39500003', 'far@test.invalid', 'approved', true, true),
  ('bd000000-0000-0000-0000-0000000000dd', 'AC New ApS', 'AC New', '39500004', 'new@test.invalid', 'pending', true, true);
insert into public.partner_employees (partner_id, user_id, role) values
  ('ba000000-0000-0000-0000-0000000000aa', 'b2000000-0000-0000-0000-000000000002', 'owner'),
  ('bb000000-0000-0000-0000-0000000000bb', 'b3000000-0000-0000-0000-000000000003', 'owner'),
  ('bc000000-0000-0000-0000-0000000000cc', 'b4000000-0000-0000-0000-000000000004', 'owner'),
  ('bd000000-0000-0000-0000-0000000000dd', 'b6000000-0000-0000-0000-000000000006', 'owner');
-- "All" and "Far" offer everything; "Phone" only the electronics repairs. Copenhagen / Copenhagen / Aarhus.
insert into public.partner_services (partner_id, category_id)
select p.id, c.id from public.partners p, public.service_categories c
 where p.cvr in ('39500001', '39500003') and not c.is_other;
insert into public.partner_services (partner_id, category_id)
select 'bb000000-0000-0000-0000-0000000000bb', c.id from public.service_categories c
  join public.main_categories m on m.id = c.main_id where m.slug = 'electronics';
insert into public.service_areas (partner_id, center, radius_km) values
  ('ba000000-0000-0000-0000-0000000000aa', extensions.st_setsrid(extensions.st_makepoint(12.55, 55.69), 4326), 25),
  ('bb000000-0000-0000-0000-0000000000bb', extensions.st_setsrid(extensions.st_makepoint(12.55, 55.69), 4326), 25),
  ('bc000000-0000-0000-0000-0000000000cc', extensions.st_setsrid(extensions.st_makepoint(10.20, 56.15), 4326), 25);

select is((select count(*)::int from public.main_categories where active), 20, 'there are 20 main categories');
select is((select count(*)::int from public.main_categories m
            where not exists (select 1 from public.service_categories c where c.main_id = m.id and c.is_other)), 0,
  'every main category has an "other" repair');
select is((select count(*)::int from public.service_categories where device_repair and slug in ('water-leak', 'car-brakes', 'tablet-repair')), 0,
  'new repairs stay out of the device price lists');

-- Without an authorisation nothing regulated can be offered on.
set local role authenticated;
set local request.jwt.claims = '{"sub": "b2000000-0000-0000-0000-000000000002", "role": "authenticated"}';
select throws_ok($$select public.submit_partner_authorisation('bb000000-0000-0000-0000-0000000000bb', 'el', '1234')$$, '42501', null, 'not for another shop');
select lives_ok($$select public.submit_partner_authorisation('ba000000-0000-0000-0000-0000000000aa', k, 'NR-' || k) from unnest(array['vvs', 'kloak', 'koel']) k$$, 'the owner enters numbers');
select throws_ok($$select public.review_partner_authorisation('ba000000-0000-0000-0000-0000000000aa', 'vvs', true)$$, '42501', null, 'shops cannot approve their own number');
set local request.jwt.claims = '{"sub": "b3000000-0000-0000-0000-000000000003", "role": "authenticated"}';
select is((select count(*)::int from public.partner_authorisations), 0, 'other shops do not see the numbers');
set local request.jwt.claims = '{"sub": "b1000000-0000-0000-0000-000000000001", "role": "authenticated"}';
select lives_ok($$select public.review_partner_authorisation('ba000000-0000-0000-0000-0000000000aa', k, true) from unnest(array['vvs', 'kloak', 'koel']) k$$, 'the admin approves');

-- Every repair in every category: post, approve, match, offer, pick.
reset role;
create temp table run (slug text primary key, main text, auth text, kind text, posted uuid, seen_all int, seen_phone int, seen_far int, offer text, booked text);
insert into run (slug, main, auth, kind)
select c.slug, m.slug, c.authorisation, m.form_kind from public.service_categories c join public.main_categories m on m.id = c.main_id;
grant all on run to authenticated;
do $$
declare r run; v_task uuid; v_offer bigint; v_job uuid;
  procedure_note text;
begin
  for r in select * from run loop
    perform set_config('request.jwt.claims', '{"sub": "b5000000-0000-0000-0000-000000000005", "role": "authenticated"}', true);
    set local role authenticated;
    v_task := public.create_repair_task(r.slug, null, 'Test ' || r.slug, 'It is broken and needs a repair soon', 50000, '2200',
      '{"make":"VW","propertyType":"house","evil":"x"}', 'range', 90000, 'København N', 'week', current_date + 3,
      case when r.kind = 'property' then array['home_visit'] else array['dropoff', 'home_visit'] end, 55.70, 12.55);
    perform set_config('request.jwt.claims', '{"sub": "b1000000-0000-0000-0000-000000000001", "role": "authenticated"}', true);
    perform public.review_repair_task(v_task, true);
    perform set_config('request.jwt.claims', '{"sub": "b2000000-0000-0000-0000-000000000002", "role": "authenticated"}', true);
    update run set posted = v_task, seen_all = (select count(*) from public.repair_tasks where id = v_task) where slug = r.slug;
    begin
      v_offer := public.send_task_offer(v_task, 'ba000000-0000-0000-0000-0000000000aa', 70000, 'We can fix it', 'home_visit');
      update run set offer = 'sent' where slug = r.slug;
    exception when sqlstate '22023' then
      get stacked diagnostics procedure_note = pg_exception_hint;
      v_offer := null;
      update run set offer = procedure_note where slug = r.slug;
    end;
    perform set_config('request.jwt.claims', '{"sub": "b3000000-0000-0000-0000-000000000003", "role": "authenticated"}', true);
    update run set seen_phone = (select count(*) from public.repair_tasks where id = v_task) where slug = r.slug;
    perform set_config('request.jwt.claims', '{"sub": "b4000000-0000-0000-0000-000000000004", "role": "authenticated"}', true);
    update run set seen_far = (select count(*) from public.repair_tasks where id = v_task) where slug = r.slug;
    perform set_config('request.jwt.claims', '{"sub": "b5000000-0000-0000-0000-000000000005", "role": "authenticated"}', true);
    if v_offer is not null then
      select a.job_id into v_job from public.accept_task_offer(v_offer, 'Test', '12345678', null, 'Testvej 1', '2200', 'København N') a;
      update run set booked = (select j.service_type || ' ' || j.street || ' ' || j.approved_price_ore from public.repair_jobs j where j.id = v_job) where slug = r.slug;
    else
      perform public.cancel_repair_task(v_task);
    end if;
    reset role;
  end loop;
end $$;
select is((select count(*)::int from run where posted is null), 0, 'a request can be posted in every repair');
select is((select string_agg(slug, ',') from run where seen_all <> 1), null, 'the local professional sees every request, "other" ones too');
select is((select string_agg(slug, ',') from run where seen_phone <> (main = 'electronics')::int), null, 'the phone shop sees only electronics');
select is((select string_agg(slug, ',') from run where seen_far <> 0), null, 'a professional in Aarhus sees no Copenhagen request');
select is((select string_agg(slug, ',') from run where offer is distinct from case when auth = 'el' then 'authorisation' else 'sent' end), null,
  'offers go out everywhere, except electrical work without an approved authorisation');
select is((select string_agg(slug, ',') from run where offer = 'sent' and booked is distinct from 'home_visit Testvej 1 70000'), null,
  'the picked offer becomes a home-visit booking with the address and price');

-- Details and rules.
select is((select details from public.repair_tasks where id = (select posted from run where slug = 'car-brakes')), '{"make": "VW", "propertyType": "house"}'::jsonb, 'unknown answers are dropped');
set local role authenticated;
set local request.jwt.claims = '{"sub": "b5000000-0000-0000-0000-000000000005", "role": "authenticated"}';
select throws_ok($$select public.create_repair_task('tiling', null, 'Tiles', 'Some tiles have come loose here', 50000, '2200', '{}', 'range', 40000)$$, '23514', null, 'a range must go up');
select throws_ok($$select public.create_repair_task('tiling', null, 'Tiles', 'Some tiles have come loose here', null, '2200', p_service_types => array['teleport'])$$, '22023', null, 'unknown ways of working are refused');
select throws_ok($$select public.create_repair_task('tiling', null, 'Tiles', 'Some tiles have come loose here', null, '2200', p_preferred_date => current_date - 5)$$, '22023', null, 'a past date is refused');
create temp table ids (k text primary key, v text);
insert into ids select 'open', public.create_repair_task('tiling', null, 'Tiles', 'Some tiles have come loose here', null, '2200', p_service_types => array['home_visit'], p_lat => 55.7, p_lng => 12.55)::text;
select lives_ok(format($$select public.set_repair_task_photos(%L, array[%L, %L])$$, v, 'tasks/' || v || '/a.jpg', 'tasks/' || v || '/b.mp4'), 'photos and a video') from ids;
select throws_ok(format($$select public.set_repair_task_photos(%L, array[%L, %L, %L])$$, v, 'tasks/' || v || '/a.mp4', 'tasks/' || v || '/b.mp4', 'tasks/' || v || '/c.mov'), '22023', null, 'at most 2 videos') from ids;
select throws_ok(format($$select public.set_repair_task_photos(%L, (select array_agg('tasks/%s/p' || n || '.jpg') from generate_series(1, 16) n))$$, v, v), '22023', null, 'at most 15 pictures') from ids;
select lives_ok(format($$select public.set_repair_task_photos(%L, (select array_agg('tasks/%s/p' || n || case when n > 15 then '.mp4' else '.jpg' end) from generate_series(1, 17) n))$$, v, v), '15 pictures and 2 videos') from ids;
set local request.jwt.claims = '{"sub": "b1000000-0000-0000-0000-000000000001", "role": "authenticated"}';
select is(public.review_repair_task(v::uuid, true), 'open', 'approved') from ids;

-- Address needed for a home visit; the shop's list; notices.
set local request.jwt.claims = '{"sub": "b2000000-0000-0000-0000-000000000002", "role": "authenticated"}';
select is((select count(*)::int from public.partner_open_tasks('ba000000-0000-0000-0000-0000000000aa')), 1, 'the open request is on the shop''s list');
select throws_ok($$select * from public.partner_open_tasks('bb000000-0000-0000-0000-0000000000bb')$$, '42501', null, 'not another shop''s list');
select throws_ok(format($$select public.send_task_offer(%L, 'ba000000-0000-0000-0000-0000000000aa', 70000, null, 'dropoff')$$, v), '22023', null, 'only the ways the customer allows') from ids;
insert into ids select 'offer', public.send_task_offer(v::uuid, 'ba000000-0000-0000-0000-0000000000aa', 70000)::text from ids where k = 'open';
select throws_ok($$select * from public.claim_task_match_emails(gen_random_uuid())$$, '42501', null, 'signed-in people cannot read e-mail addresses');
select throws_ok($$select * from public.claim_task_offer_email(1)$$, '42501', null, 'nor the customer''s');
set local request.jwt.claims = '{"sub": "b4000000-0000-0000-0000-000000000004", "role": "authenticated"}';
select throws_ok(format($$select public.send_task_offer(%L, 'bc000000-0000-0000-0000-0000000000cc', 70000)$$, v), '22023', null, 'no offer from outside the area') from ids where k = 'open';
set local request.jwt.claims = '{"sub": "b5000000-0000-0000-0000-000000000005", "role": "authenticated"}';
select throws_ok(format($$select * from public.accept_task_offer(%s, 'Test', '12345678')$$, v), '22023', null, 'a home visit needs the address') from ids where k = 'offer';
select is((select count(*)::int from public.partner_approved_authorisations(array['ba000000-0000-0000-0000-0000000000aa'::uuid])), 3, 'customers can see which authorisations are checked');
reset role;
select results_eq(format($$select email from public.claim_task_match_emails(%L)$$, v), $$values ('all@test.invalid'::text)$$, 'only the matching professional is e-mailed') from ids where k = 'open';
select is_empty(format($$select email from public.claim_task_match_emails(%L)$$, v), 'and only once') from ids where k = 'open';
select results_eq(format($$select email from public.claim_task_offer_email(%s)$$, v), $$values ('ac-customer@test.invalid'::text)$$, 'the customer is e-mailed about the offer') from ids where k = 'offer';

-- Sign-up with trades.
insert into public.partner_locations (partner_id, street, postcode, city, location) values
  ('bd000000-0000-0000-0000-0000000000dd', 'Testvej 2', '2200', 'København N', extensions.st_setsrid(extensions.st_makepoint(12.55, 55.69), 4326));
set local role authenticated;
select throws_ok($$select public.set_application_trades('bd000000-0000-0000-0000-0000000000dd', array['tiling'], 25)$$, '42501', null, 'only the applicant sets the trades');
set local request.jwt.claims = '{"sub": "b6000000-0000-0000-0000-000000000006", "role": "authenticated"}';
select is(public.set_application_trades('bd000000-0000-0000-0000-0000000000dd', array['tiling', 'brickwork', 'nope'], 50), 2, 'trades in several repairs are saved');
select is((select radius_km::int from public.service_areas where partner_id = 'bd000000-0000-0000-0000-0000000000dd'), 50, 'the working area is saved');

select * from finish();
rollback;
