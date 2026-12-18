-- Kiosk collection points: the customer books and pays online, hands the
-- device in at a kiosk, a technician collects it there, brings it back
-- repaired, and the customer picks it up at the kiosk.
--
-- A kiosk has no login. Its web app holds a random key (only the SHA-256 is
-- stored here) and every kiosk_* function runs for the server's service role
-- only, so the key is useless against the API. Each booking has two codes:
-- the customer's and the shop's. The stage plus whose code is shown decides
-- the one step the kiosk can take.

create table public.collection_points (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 100),
  street text not null check (char_length(street) between 2 and 200),
  postcode text not null check (postcode ~ '^\d{4}$'),
  city text not null check (char_length(city) between 1 and 100),
  phone text check (char_length(phone) <= 32),
  email text check (char_length(email) <= 200),
  hours_note text check (char_length(hours_note) <= 300),
  commission_kind public.commission_kind not null,
  percent_bp integer check (percent_bp between 0 and 10000),
  fixed_ore integer check (fixed_ore between 0 and 1000000),
  turnaround_hours integer not null check (turnaround_hours between 1 and 720),
  active boolean not null default true,
  key_hash text unique check (key_hash ~ '^[0-9a-f]{64}$'),
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((commission_kind = 'percent' and percent_bp is not null) or (commission_kind = 'fixed' and fixed_ore is not null))
);
create trigger collection_points_set_updated_at before update on public.collection_points
  for each row execute function private.set_updated_at();

-- The shops whose technicians collect at a kiosk.
create table public.collection_point_partners (
  point_id uuid not null references public.collection_points (id) on delete cascade,
  partner_id uuid not null references public.partners (id) on delete cascade,
  primary key (point_id, partner_id)
);

create table public.kiosk_handovers (
  job_id uuid primary key references public.repair_jobs (id) on delete restrict,
  point_id uuid not null references public.collection_points (id) on delete restrict,
  stage text not null default 'awaiting_dropoff'
    check (stage in ('awaiting_dropoff', 'at_kiosk', 'with_technician', 'ready', 'handed_out', 'handed_back')),
  customer_code text not null unique check (customer_code ~ '^[2-9A-HJKMNP-Z]{8}$'),
  shop_code text not null unique check (shop_code ~ '^[2-9A-HJKMNP-Z]{8}$'),
  due_at timestamptz,
  dropped_at timestamptz,
  collected_at timestamptz,
  returned_at timestamptz,
  handed_at timestamptz,
  commission_base_ore integer,
  commission_ore integer check (commission_ore >= 0),
  commission_paid_at timestamptz,
  created_at timestamptz not null default now(),
  check (customer_code <> shop_code)
);
create index kiosk_handovers_point_idx on public.kiosk_handovers (point_id, stage);

alter table public.collection_points enable row level security;
alter table public.collection_point_partners enable row level security;
alter table public.kiosk_handovers enable row level security;
revoke all on public.collection_points, public.collection_point_partners, public.kiosk_handovers from anon, authenticated;

alter table public.repair_job_status_history drop constraint repair_job_status_history_actor_kind_check;
alter table public.repair_job_status_history add constraint repair_job_status_history_actor_kind_check
  check (actor_kind in ('customer', 'partner', 'admin', 'kiosk'));
alter table public.notification_log drop constraint notification_log_audience_check;
alter table public.notification_log add constraint notification_log_audience_check
  check (audience in ('customer', 'shop', 'admin'));

-- A random code without look-alike characters (no 0/O, 1/I/L).
create function private.kiosk_code() returns text
language sql volatile set search_path = '' as $$
  select string_agg(substr('23456789ABCDEFGHJKMNPQRSTUVWXYZ', 1 + (get_byte(b.v, i) % 31), 1), '')
    from (select extensions.gen_random_bytes(8) as v) b, generate_series(0, 7) i;
$$;

-- ---------------------------------------------------------------- customer

create function public.kiosks_for_partner(p_partner_id uuid)
returns table (id uuid, name text, street text, postcode text, city text, hours_note text)
language sql stable security definer set search_path = '' as $$
  select k.id, k.name, k.street, k.postcode, k.city, k.hours_note
    from public.collection_points k
    join public.collection_point_partners kp on kp.point_id = k.id
    join public.partners p on p.id = kp.partner_id and p.status = 'approved' and p.offers_dropoff
   where kp.partner_id = p_partner_id and k.active and k.key_hash is not null
   order by k.postcode, k.name;
$$;

create function public.choose_job_kiosk(p_job_id uuid, p_point_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v public.repair_jobs;
begin
  select * into v from public.repair_jobs where id = p_job_id for update;
  if v.id is null or v.customer_id is distinct from (select auth.uid()) then
    raise exception 'booking not found' using errcode = 'P0002';
  end if;
  if v.status <> 'requested' or v.service_type <> 'dropoff' then
    raise exception 'booking cannot use a kiosk' using errcode = '22023';
  end if;
  if not exists (select 1 from public.kiosks_for_partner(v.partner_id) k where k.id = p_point_id) then
    raise exception 'kiosk not available' using errcode = '22023', hint = 'kiosk';
  end if;
  insert into public.kiosk_handovers (job_id, point_id, customer_code, shop_code)
  values (p_job_id, p_point_id, private.kiosk_code(), private.kiosk_code());
  perform private.write_audit_log('kiosk.chosen', 'repair_job', p_job_id::text, jsonb_build_object('kiosk', p_point_id));
end;
$$;

-- The kiosk part of bookings the caller may see. Each side gets only its own
-- code: the customer theirs, the shop (once it took the job) the shop's.
create function public.job_kiosks(p_job_ids uuid[])
returns table (job_id uuid, stage text, code text, due_at timestamptz, dropped_at timestamptz, collected_at timestamptz,
  returned_at timestamptz, handed_at timestamptz, name text, street text, postcode text, city text, phone text, hours_note text)
language sql stable security definer set search_path = '' as $$
  select h.job_id, h.stage,
    case when j.customer_id = (select auth.uid()) then h.customer_code
         when private.is_partner_member(j.partner_id) and j.status not in ('requested', 'rejected') then h.shop_code end,
    h.due_at, h.dropped_at, h.collected_at, h.returned_at, h.handed_at,
    k.name, k.street, k.postcode, k.city, k.phone, k.hours_note
  from public.kiosk_handovers h
  join public.repair_jobs j on j.id = h.job_id
  join public.collection_points k on k.id = h.point_id
  where h.job_id = any (p_job_ids)
    and (j.customer_id = (select auth.uid()) or private.is_partner_member(j.partner_id) or (select private.is_admin()));
$$;

-- ---------------------------------------------------------------- steps

-- The one step possible now, whose code it needs, and what stands in the way.
create function private.kiosk_next(p_job_id uuid, out action text, out party text, out blocked text)
language plpgsql stable security definer set search_path = '' as $$
declare
  h public.kiosk_handovers;
  j public.repair_jobs;
  v_ended boolean;
  v_declined boolean;
begin
  select * into h from public.kiosk_handovers where job_id = p_job_id;
  select * into j from public.repair_jobs where id = p_job_id;
  v_ended := j.status in ('cancelled', 'rejected');
  v_declined := private.repair_job_quote_status(p_job_id) is not distinct from 'declined';
  party := 'customer';
  case h.stage
    when 'awaiting_dropoff' then
      action := 'receive';
      blocked := case when v_ended then 'cancelled' end;
    when 'at_kiosk' then
      if v_ended then
        action := 'hand_back';
      else
        action := 'to_technician';
        party := 'shop';
        blocked := case when j.status <> 'accepted' then 'not_accepted' end;
      end if;
    when 'with_technician' then
      action := 'receive_repaired';
      party := 'shop';
      blocked := case when not (v_ended or j.status = 'repair_completed' or (j.status = 'device_received' and v_declined))
        then 'not_repaired' end;
    when 'ready' then
      if v_ended then
        action := 'hand_back';
      else
        action := 'hand_out';
        -- Paid online (the money is taken when the repair is done) or marked paid by the shop.
        -- Nothing is due when the customer declined the price.
        blocked := case when not v_declined and j.paid_at is null and coalesce(private.job_amount_due(p_job_id), 1) > 0
          then 'unpaid' end;
      end if;
    else
      blocked := 'done';
  end case;
end;
$$;

create function private.kiosk_job_status(p_job public.repair_jobs, p_status public.repair_job_status, p_actor text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.repair_jobs set status = p_status, status_changed_at = now() where id = p_job.id;
  update public.repair_job_quotes set status = 'withdrawn' where job_id = p_job.id and status = 'pending';
  insert into public.repair_job_status_history (job_id, status, changed_by, actor_kind, partner_id)
  values (p_job.id, p_status, (select auth.uid()), p_actor, p_job.partner_id);
  perform private.write_audit_log('repair_job.status', 'repair_job', p_job.id::text,
    jsonb_build_object('from', p_job.status, 'to', p_status, 'by', p_actor));
end;
$$;

-- Takes the step, after checking it is still the right one.
create function private.kiosk_apply(p_job_id uuid, p_action text, p_actor text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  j public.repair_jobs;
  h public.kiosk_handovers;
  k public.collection_points;
  n record;
  v_base integer;
begin
  select * into j from public.repair_jobs where id = p_job_id for update;
  select * into h from public.kiosk_handovers where job_id = p_job_id for update;
  if h.job_id is null then
    raise exception 'no kiosk booking' using errcode = 'P0002';
  end if;
  select * into k from public.collection_points where id = h.point_id;
  select * into n from private.kiosk_next(p_job_id);
  if n.action is distinct from p_action then
    raise exception 'step already taken' using errcode = '22023', hint = 'changed';
  elsif n.blocked is not null then
    raise exception 'step not possible: %', n.blocked using errcode = '22023', hint = n.blocked;
  end if;

  if p_action = 'receive' then
    update public.kiosk_handovers set stage = 'at_kiosk', dropped_at = now(),
      due_at = now() + make_interval(hours => k.turnaround_hours) where job_id = p_job_id;
    -- Live pages listen to repair_jobs.
    update public.repair_jobs set updated_at = now() where id = p_job_id;
  elsif p_action = 'to_technician' then
    update public.kiosk_handovers set stage = 'with_technician', collected_at = now() where job_id = p_job_id;
    perform private.kiosk_job_status(j, 'device_received', p_actor);
  elsif p_action = 'receive_repaired' then
    update public.kiosk_handovers set stage = 'ready', returned_at = now() where job_id = p_job_id;
    if j.status in ('cancelled', 'rejected') then
      update public.repair_jobs set updated_at = now() where id = p_job_id;
    else
      perform private.kiosk_job_status(j, 'ready_for_collection', p_actor);
    end if;
  elsif p_action = 'hand_out' then
    -- A percentage of what the customer paid (nothing after a declined price), or the fixed amount.
    v_base := case when private.repair_job_quote_status(p_job_id) is not distinct from 'declined' then 0
                   else coalesce(private.job_amount_due(p_job_id), 0) end;
    update public.kiosk_handovers set stage = 'handed_out', handed_at = now(), commission_base_ore = v_base,
      commission_ore = case k.commission_kind when 'fixed' then k.fixed_ore else round(v_base::numeric * k.percent_bp / 10000)::integer end
     where job_id = p_job_id;
    perform private.kiosk_job_status(j, 'completed', p_actor);
  else
    update public.kiosk_handovers set stage = 'handed_back', handed_at = now(), commission_base_ore = 0, commission_ore = 0
     where job_id = p_job_id;
    update public.repair_jobs set updated_at = now() where id = p_job_id;
  end if;
  perform private.write_audit_log('kiosk.' || p_action, 'repair_job', p_job_id::text,
    jsonb_build_object('kiosk', h.point_id, 'by', p_actor));
end;
$$;

-- At a kiosk booking the kiosk registers the hand-overs, so the shop cannot
-- skip them (an admin can do a step by hand).
alter function public.set_repair_job_status(uuid, public.repair_job_status, text) rename to set_repair_job_status_base;
alter function public.set_repair_job_status_base(uuid, public.repair_job_status, text) set schema private;
revoke all on function private.set_repair_job_status_base(uuid, public.repair_job_status, text) from public, anon, authenticated;
create function public.set_repair_job_status(p_job_id uuid, p_status public.repair_job_status, p_note text default null)
returns public.repair_job_status
language plpgsql security definer set search_path = '' as $$
begin
  if p_status in ('device_received', 'ready_for_collection', 'completed')
     and exists (select 1 from public.kiosk_handovers h where h.job_id = p_job_id) then
    raise exception 'the kiosk registers this step' using errcode = '22023', hint = 'kiosk';
  end if;
  return private.set_repair_job_status_base(p_job_id, p_status, p_note);
end;
$$;

-- ---------------------------------------------------------------- kiosk app (service role only)

create function private.kiosk_by_key(p_key_hash text) returns public.collection_points
language sql stable security definer set search_path = '' as $$
  select * from public.collection_points where key_hash = p_key_hash and active;
$$;

-- The kiosk's own name, its open devices and what it earned. No row: unknown key.
create function public.kiosk_home(p_key_hash text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  k public.collection_points;
  v_month timestamptz := date_trunc('month', now() at time zone 'Europe/Copenhagen') at time zone 'Europe/Copenhagen';
begin
  k := private.kiosk_by_key(p_key_hash);
  if k.id is null then return null; end if;
  update public.collection_points set last_seen_at = now()
   where id = k.id and (last_seen_at is null or last_seen_at < now() - interval '5 minutes');
  return jsonb_build_object(
    'name', k.name,
    'month_count', (select count(*) from public.kiosk_handovers where point_id = k.id and stage = 'handed_out' and handed_at >= v_month),
    'month_ore', (select coalesce(sum(commission_ore), 0) from public.kiosk_handovers where point_id = k.id and stage = 'handed_out' and handed_at >= v_month),
    'unpaid_ore', (select coalesce(sum(commission_ore), 0) from public.kiosk_handovers where point_id = k.id and stage = 'handed_out' and commission_paid_at is null),
    'items', coalesce((select jsonb_agg(jsonb_build_object(
        'reference', j.reference, 'device', coalesce(j.device_model, c.name_da), 'customer', split_part(j.contact_name, ' ', 1),
        'stage', h.stage, 'due_at', h.due_at, 'ended', j.status in ('cancelled', 'rejected')) order by coalesce(h.returned_at, h.dropped_at))
      from public.kiosk_handovers h join public.repair_jobs j on j.id = h.job_id join public.service_categories c on c.id = j.category_id
      where h.point_id = k.id and h.stage in ('at_kiosk', 'ready')), '[]'::jsonb));
end;
$$;

-- What a scanned or typed code means at this kiosk. A booking number works
-- only for handing a device in; handing one out always needs a code.
create function private.kiosk_find(p_key_hash text, p_code text, out job_id uuid, out action text, out blocked text)
language plpgsql stable security definer set search_path = '' as $$
declare
  k public.collection_points;
  h public.kiosk_handovers;
  n record;
  v_party text;
begin
  k := private.kiosk_by_key(p_key_hash);
  if k.id is null then
    raise exception 'unknown kiosk' using errcode = '42501';
  end if;
  select kh.* into h from public.kiosk_handovers kh where kh.customer_code = p_code or kh.shop_code = p_code;
  v_party := case when h.customer_code = p_code then 'customer' else 'shop' end;
  if h.job_id is null then
    select kh.* into h from public.kiosk_handovers kh join public.repair_jobs j on j.id = kh.job_id where j.reference = p_code;
    v_party := 'reference';
  end if;
  if h.job_id is null then
    blocked := 'unknown';
    return;
  elsif h.point_id <> k.id then
    blocked := 'other_kiosk';
    return;
  end if;
  job_id := h.job_id;
  select * into n from private.kiosk_next(h.job_id);
  action := n.action;
  if n.blocked = 'done' then
    blocked := 'done';
  elsif n.party <> v_party and not (v_party = 'reference' and n.action = 'receive') then
    blocked := case when v_party = 'reference' then 'need_code' when n.party = 'shop' then 'need_shop_code' else 'need_customer_code' end;
  else
    blocked := n.blocked;
  end if;
end;
$$;

create function public.kiosk_lookup(p_key_hash text, p_code text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  f record;
begin
  select * into f from private.kiosk_find(p_key_hash, p_code);
  if f.job_id is null then
    return jsonb_build_object('blocked', f.blocked);
  end if;
  return (select jsonb_build_object('job_id', f.job_id, 'action', f.action, 'blocked', f.blocked, 'reference', j.reference,
      'device', coalesce(j.device_model, c.name_da), 'customer', split_part(j.contact_name, ' ', 1), 'shop', p.display_name)
    from public.repair_jobs j join public.service_categories c on c.id = j.category_id join public.partners p on p.id = j.partner_id
    where j.id = f.job_id);
end;
$$;

create function public.kiosk_step(p_key_hash text, p_code text, p_action text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  f record;
begin
  select * into f from private.kiosk_find(p_key_hash, p_code);
  if f.job_id is null or f.blocked is not null then
    raise exception 'step not possible' using errcode = '22023', hint = f.blocked;
  end if;
  perform private.kiosk_apply(f.job_id, p_action, 'kiosk');
  return f.job_id;
end;
$$;

-- ---------------------------------------------------------------- admin

create function private.require_admin() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
end;
$$;

create function public.admin_kiosks() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return coalesce((select jsonb_agg(to_jsonb(k) - 'key_hash' || jsonb_build_object(
      'has_key', k.key_hash is not null,
      'partner_ids', (select coalesce(jsonb_agg(kp.partner_id), '[]') from public.collection_point_partners kp where kp.point_id = k.id),
      'open', (select count(*) from public.kiosk_handovers h where h.point_id = k.id and h.stage in ('at_kiosk', 'with_technician', 'ready')),
      'done', (select count(*) from public.kiosk_handovers h where h.point_id = k.id and h.stage = 'handed_out'),
      'unpaid_ore', (select coalesce(sum(h.commission_ore), 0) from public.kiosk_handovers h where h.point_id = k.id and h.stage = 'handed_out' and h.commission_paid_at is null),
      'paid_ore', (select coalesce(sum(h.commission_ore), 0) from public.kiosk_handovers h where h.point_id = k.id and h.commission_paid_at is not null)
    ) order by k.active desc, k.name) from public.collection_points k), '[]'::jsonb);
end;
$$;

create function public.admin_save_kiosk(p_id uuid, p jsonb, p_partner_ids uuid[]) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := p_id;
  v public.collection_points;
begin
  perform private.require_admin();
  v := jsonb_populate_record(null::public.collection_points, p);
  if v_id is null then
    insert into public.collection_points (name, street, postcode, city, phone, email, hours_note, commission_kind, percent_bp, fixed_ore, turnaround_hours, active)
    values (v.name, v.street, v.postcode, v.city, v.phone, v.email, v.hours_note, v.commission_kind, v.percent_bp, v.fixed_ore, v.turnaround_hours, coalesce(v.active, true))
    returning id into v_id;
  else
    update public.collection_points set name = v.name, street = v.street, postcode = v.postcode, city = v.city, phone = v.phone, email = v.email,
      hours_note = v.hours_note, commission_kind = v.commission_kind, percent_bp = v.percent_bp, fixed_ore = v.fixed_ore,
      turnaround_hours = v.turnaround_hours, active = coalesce(v.active, true)
     where id = v_id;
    if not found then raise exception 'kiosk not found' using errcode = 'P0002'; end if;
  end if;
  delete from public.collection_point_partners where point_id = v_id;
  insert into public.collection_point_partners (point_id, partner_id)
  select v_id, p.id from public.partners p where p.id = any (coalesce(p_partner_ids, '{}'));
  perform private.write_audit_log('kiosk.saved', 'kiosk', v_id::text, p);
  return v_id;
end;
$$;

-- A new app link (the old one stops working) or none (null).
create function public.admin_set_kiosk_key(p_id uuid, p_key_hash text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin();
  update public.collection_points set key_hash = p_key_hash, last_seen_at = null where id = p_id;
  if not found then raise exception 'kiosk not found' using errcode = 'P0002'; end if;
  perform private.write_audit_log(case when p_key_hash is null then 'kiosk.key_removed' else 'kiosk.key_created' end, 'kiosk', p_id::text, '{}'::jsonb);
end;
$$;

create function public.admin_kiosk_handovers(p_open boolean)
returns table (job_id uuid, reference text, device text, customer text, shop text, kiosk text, stage text, job_status text, due_at timestamptz,
  dropped_at timestamptz, collected_at timestamptz, returned_at timestamptz, handed_at timestamptz, action text, blocked text, commission_ore integer, commission_paid_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return query
  select h.job_id, j.reference, coalesce(j.device_model, c.name_da), j.contact_name, p.display_name, k.name, h.stage, j.status::text, h.due_at,
    h.dropped_at, h.collected_at, h.returned_at, h.handed_at, n.action, n.blocked, h.commission_ore, h.commission_paid_at
  from public.kiosk_handovers h
  join public.repair_jobs j on j.id = h.job_id
  join public.service_categories c on c.id = j.category_id
  join public.partners p on p.id = j.partner_id
  join public.collection_points k on k.id = h.point_id
  cross join lateral private.kiosk_next(h.job_id) n
  where (h.stage not in ('handed_out', 'handed_back') and not (h.stage = 'awaiting_dropoff' and j.status in ('cancelled', 'rejected'))) = p_open
  order by case when p_open then h.due_at end nulls last, h.created_at desc
  limit 200;
end;
$$;

create function public.admin_kiosk_step(p_job_id uuid, p_action text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin();
  perform private.kiosk_apply(p_job_id, p_action, 'admin');
end;
$$;

-- The customer brings the device straight to the shop instead.
create function public.admin_remove_job_kiosk(p_job_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin();
  delete from public.kiosk_handovers where job_id = p_job_id and stage = 'awaiting_dropoff';
  if not found then
    raise exception 'the device was already handed in' using errcode = '22023', hint = 'changed';
  end if;
  update public.repair_jobs set updated_at = now() where id = p_job_id;
  perform private.write_audit_log('kiosk.removed', 'repair_job', p_job_id::text, '{}'::jsonb);
end;
$$;

-- Records that the kiosk was paid. The amount the admin saw must still be what is owed.
create function public.admin_kiosk_commission_paid(p_id uuid, p_total_ore integer) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_total integer;
begin
  perform private.require_admin();
  perform 1 from public.kiosk_handovers where point_id = p_id and stage = 'handed_out' and commission_paid_at is null for update;
  select coalesce(sum(commission_ore), 0) into v_total from public.kiosk_handovers where point_id = p_id and stage = 'handed_out' and commission_paid_at is null;
  if v_total = 0 or v_total <> p_total_ore then
    raise exception 'the amount changed' using errcode = '22023', hint = 'changed';
  end if;
  update public.kiosk_handovers set commission_paid_at = now() where point_id = p_id and stage = 'handed_out' and commission_paid_at is null;
  perform private.write_audit_log('kiosk.commission_paid', 'kiosk', p_id::text, jsonb_build_object('total_ore', v_total));
end;
$$;

-- ---------------------------------------------------------------- rights

revoke execute on function public.kiosks_for_partner(uuid), public.choose_job_kiosk(uuid, uuid), public.job_kiosks(uuid[]),
  public.set_repair_job_status(uuid, public.repair_job_status, text),
  public.kiosk_home(text), public.kiosk_lookup(text, text), public.kiosk_step(text, text, text),
  public.admin_kiosks(), public.admin_save_kiosk(uuid, jsonb, uuid[]), public.admin_set_kiosk_key(uuid, text),
  public.admin_kiosk_handovers(boolean), public.admin_kiosk_step(uuid, text), public.admin_remove_job_kiosk(uuid),
  public.admin_kiosk_commission_paid(uuid, integer),
  private.kiosk_code(), private.kiosk_next(uuid), private.kiosk_job_status(public.repair_jobs, public.repair_job_status, text),
  private.kiosk_apply(uuid, text, text), private.kiosk_by_key(text), private.kiosk_find(text, text), private.require_admin()
  from public, anon, authenticated;
grant execute on function public.kiosks_for_partner(uuid) to anon, authenticated;
grant execute on function public.choose_job_kiosk(uuid, uuid), public.job_kiosks(uuid[]),
  public.set_repair_job_status(uuid, public.repair_job_status, text),
  public.admin_kiosks(), public.admin_save_kiosk(uuid, jsonb, uuid[]), public.admin_set_kiosk_key(uuid, text),
  public.admin_kiosk_handovers(boolean), public.admin_kiosk_step(uuid, text), public.admin_remove_job_kiosk(uuid),
  public.admin_kiosk_commission_paid(uuid, integer) to authenticated;
grant execute on function public.kiosk_home(text), public.kiosk_lookup(text, text), public.kiosk_step(text, text, text) to service_role;
grant select on public.collection_points, public.kiosk_handovers to service_role;
