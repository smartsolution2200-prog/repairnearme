-- =============================================================================
-- RepairNearMe: repair bookings and job status (Phase 2 job allocation +
-- Phase 3 step 1, booking system)
--
-- * repair_jobs: one booking. The customer chooses the shop (spec: "allow
--   customers to select their own provider"), the repair, the brand, the
--   device model (free text until admins add verified models), the problem,
--   the service type and a preferred time. Pickup and home visits carry the
--   address. Each job has a unique reference like RNM-2026-000123.
-- * repair_job_status_history: every status change with who made it and when,
--   used for the customer tracker.
-- * Writes go only through functions that check the rules:
--   create_repair_request()   customer books (approved shop, service and
--                             repair the shop offers, address when needed)
--   set_repair_job_status()   partner moves the job along the allowed steps,
--                             customer cancels before the device is handed in,
--                             admin can cancel
--   reassign_repair_job()     admin moves a requested or rejected job to
--                             another approved shop (never an accepted job)
-- * Read: the customer sees their own jobs, members of the assigned partner
--   see that partner's jobs, admins see all. Other partners see nothing.
-- * No payment is taken here (no payment provider yet). quoted_price_ore is
--   the shop's "from" price at booking time, shown as an estimate only.
-- =============================================================================

create type public.repair_service_type as enum ('dropoff', 'pickup', 'home_visit');
create type public.repair_job_status as enum (
  'requested', 'accepted', 'rejected', 'cancelled',
  'technician_on_the_way', 'device_received', 'in_repair', 'repair_completed',
  'ready_for_collection', 'out_for_delivery', 'completed'
);

create sequence public.repair_job_reference_seq;

create table public.repair_jobs (
  id                  uuid primary key default gen_random_uuid(),
  reference           text not null unique,
  customer_id         uuid not null references auth.users (id) on delete restrict,
  partner_id          uuid not null references public.partners (id) on delete restrict,
  category_id         uuid not null references public.service_categories (id) on delete restrict,
  brand_id            uuid references public.brands (id) on delete restrict,
  device_model        text check (char_length(device_model) <= 100),
  problem_description text not null check (char_length(problem_description) between 10 and 2000),
  service_type        public.repair_service_type not null,
  preferred_time      timestamptz,
  contact_name        text not null check (char_length(contact_name) between 1 and 200),
  contact_phone       text not null check (char_length(contact_phone) between 6 and 32),
  street              text check (char_length(street) <= 200),
  postcode            text check (char_length(postcode) <= 10),
  city                text check (char_length(city) <= 100),
  quoted_price_ore    integer check (quoted_price_ore is null or quoted_price_ore >= 0),
  status              public.repair_job_status not null default 'requested',
  status_changed_at   timestamptz not null default now(),
  partner_note        text check (char_length(partner_note) <= 1000),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint repair_jobs_address_when_needed check (
    service_type = 'dropoff'
    or (street is not null and postcode is not null and city is not null)
  )
);
create index repair_jobs_customer_id_idx on public.repair_jobs (customer_id, created_at desc);
create index repair_jobs_partner_id_idx on public.repair_jobs (partner_id, created_at desc);
create index repair_jobs_status_idx on public.repair_jobs (status);

create trigger repair_jobs_set_updated_at
  before update on public.repair_jobs
  for each row execute function private.set_updated_at();

create table public.repair_job_status_history (
  id         bigint generated always as identity primary key,
  job_id     uuid not null references public.repair_jobs (id) on delete cascade,
  status     public.repair_job_status not null,
  changed_by uuid references auth.users (id) on delete set null,
  actor_kind text not null check (actor_kind in ('customer', 'partner', 'admin')),
  note       text check (char_length(note) <= 1000),
  partner_id uuid references public.partners (id) on delete set null,
  created_at timestamptz not null default now()
);
create index repair_job_status_history_job_idx on public.repair_job_status_history (job_id, created_at);

alter table public.repair_jobs enable row level security;
alter table public.repair_job_status_history enable row level security;

create policy repair_jobs_select on public.repair_jobs
  for select to authenticated
  using (
    customer_id = (select auth.uid())
    or private.is_partner_member(partner_id)
    or (select private.is_admin())
  );
create policy repair_job_status_history_select on public.repair_job_status_history
  for select to authenticated
  using (exists (
    select 1 from public.repair_jobs j
    where j.id = job_id
      and (j.customer_id = (select auth.uid()) or private.is_partner_member(j.partner_id) or (select private.is_admin()))
  ));

-- No direct writes: everything goes through the functions below.
revoke all on public.repair_jobs, public.repair_job_status_history from anon;
revoke insert, update, delete on public.repair_jobs, public.repair_job_status_history from authenticated;

-- The next statuses allowed after a status, for a service type. Partners use
-- these; the app shows the same steps (src/lib/jobs/status.ts).
create function private.repair_job_next(p_status public.repair_job_status, p_type public.repair_service_type)
returns public.repair_job_status[]
language sql
immutable
set search_path = ''
as $$
  select case p_status
    when 'requested' then array['accepted', 'rejected']
    when 'accepted' then case p_type when 'home_visit' then array['technician_on_the_way'] else array['device_received'] end
    when 'technician_on_the_way' then array['in_repair']
    when 'device_received' then array['in_repair']
    when 'in_repair' then array['repair_completed']
    when 'repair_completed' then case p_type
      when 'dropoff' then array['ready_for_collection']
      when 'pickup' then array['out_for_delivery']
      else array['completed'] end
    when 'ready_for_collection' then array['completed']
    when 'out_for_delivery' then array['completed']
    else array[]::text[]
  end::public.repair_job_status[];
$$;

create function public.create_repair_request(
  p_partner_id uuid,
  p_category_slug text,
  p_brand_slug text,
  p_device_model text,
  p_problem text,
  p_service_type public.repair_service_type,
  p_preferred_time timestamptz,
  p_contact_name text,
  p_contact_phone text,
  p_street text default null,
  p_postcode text default null,
  p_city text default null
)
returns table (job_id uuid, reference text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_partner public.partners;
  v_category uuid;
  v_brand uuid;
  v_price integer;
  v_id uuid;
  v_ref text;
begin
  if v_uid is null then
    raise exception 'sign in to book' using errcode = '42501';
  end if;
  select * into v_partner from public.partners where id = p_partner_id and status = 'approved';
  if v_partner.id is null then
    raise exception 'shop not available' using errcode = 'P0002', hint = 'partner';
  end if;
  if (p_service_type = 'dropoff' and not v_partner.offers_dropoff)
     or (p_service_type = 'pickup' and not v_partner.offers_pickup)
     or (p_service_type = 'home_visit' and not v_partner.offers_home_visit) then
    raise exception 'service type not offered' using errcode = '22023', hint = 'service_type';
  end if;
  select s.category_id, s.price_from_ore into v_category, v_price
    from public.partner_services s
    join public.service_categories c on c.id = s.category_id and c.active
   where s.partner_id = p_partner_id and s.active and c.slug = p_category_slug;
  if v_category is null then
    raise exception 'repair not offered' using errcode = '22023', hint = 'category';
  end if;
  if nullif(p_brand_slug, '') is not null then
    select b.id into v_brand
      from public.partner_brands pb join public.brands b on b.id = pb.brand_id and b.active
     where pb.partner_id = p_partner_id and b.slug = p_brand_slug;
    if v_brand is null then
      raise exception 'brand not offered' using errcode = '22023', hint = 'brand';
    end if;
  end if;
  if p_preferred_time is not null and p_preferred_time < now() then
    raise exception 'preferred time is in the past' using errcode = '22023', hint = 'preferred_time';
  end if;

  v_ref := 'RNM-' || to_char(now() at time zone 'Europe/Copenhagen', 'YYYY') || '-'
           || lpad(nextval('public.repair_job_reference_seq')::text, 6, '0');
  insert into public.repair_jobs (
    reference, customer_id, partner_id, category_id, brand_id, device_model, problem_description,
    service_type, preferred_time, contact_name, contact_phone, street, postcode, city, quoted_price_ore
  ) values (
    v_ref, v_uid, p_partner_id, v_category, v_brand, nullif(trim(p_device_model), ''), trim(p_problem),
    p_service_type, p_preferred_time, trim(p_contact_name), trim(p_contact_phone),
    case when p_service_type = 'dropoff' then null else nullif(trim(p_street), '') end,
    case when p_service_type = 'dropoff' then null else nullif(trim(p_postcode), '') end,
    case when p_service_type = 'dropoff' then null else nullif(trim(p_city), '') end,
    v_price
  ) returning id into v_id;
  insert into public.repair_job_status_history (job_id, status, changed_by, actor_kind, partner_id)
  values (v_id, 'requested', v_uid, 'customer', p_partner_id);
  perform private.write_audit_log('repair_job.created', 'repair_job', v_id::text,
    jsonb_build_object('reference', v_ref, 'partner_id', p_partner_id));
  return query select v_id, v_ref;
end;
$$;

create function public.set_repair_job_status(
  p_job_id uuid,
  p_status public.repair_job_status,
  p_note text default null
)
returns public.repair_job_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_job public.repair_jobs;
  v_kind text;
  v_note text := nullif(left(trim(coalesce(p_note, '')), 1000), '');
begin
  select * into v_job from public.repair_jobs where id = p_job_id for update;
  if v_job.id is null or v_uid is null then
    raise exception 'job not found' using errcode = 'P0002';
  end if;

  if private.is_partner_member(v_job.partner_id) then
    v_kind := 'partner';
    if not p_status = any (private.repair_job_next(v_job.status, v_job.service_type)) then
      raise exception 'not allowed from %', v_job.status using errcode = '22023', hint = 'transition';
    end if;
    -- Taking or turning down a job is for owners and managers.
    if p_status in ('accepted', 'rejected')
       and not private.is_partner_member(v_job.partner_id, array['owner', 'manager']::public.partner_member_role[]) then
      raise exception 'only an owner or manager can accept or reject' using errcode = '42501';
    end if;
  elsif v_job.customer_id = v_uid then
    v_kind := 'customer';
    if p_status <> 'cancelled' or v_job.status not in ('requested', 'accepted') then
      raise exception 'not allowed from %', v_job.status using errcode = '22023', hint = 'transition';
    end if;
  elsif private.is_admin() then
    v_kind := 'admin';
    if p_status <> 'cancelled' or v_job.status in ('completed', 'cancelled') then
      raise exception 'not allowed from %', v_job.status using errcode = '22023', hint = 'transition';
    end if;
  else
    raise exception 'job not found' using errcode = 'P0002';
  end if;

  update public.repair_jobs
     set status = p_status, status_changed_at = now(),
         partner_note = case when v_kind = 'partner' and p_status = 'rejected' then v_note else partner_note end
   where id = p_job_id;
  insert into public.repair_job_status_history (job_id, status, changed_by, actor_kind, note, partner_id)
  values (p_job_id, p_status, v_uid, v_kind, v_note, v_job.partner_id);
  perform private.write_audit_log('repair_job.status', 'repair_job', p_job_id::text,
    jsonb_build_object('from', v_job.status, 'to', p_status, 'by', v_kind));
  return p_status;
end;
$$;

create function public.reassign_repair_job(p_job_id uuid, p_partner_id uuid, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job public.repair_jobs;
begin
  if not private.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  select * into v_job from public.repair_jobs where id = p_job_id for update;
  if v_job.id is null then
    raise exception 'job not found' using errcode = 'P0002';
  end if;
  -- Never silently move a job a shop has accepted.
  if v_job.status not in ('requested', 'rejected') then
    raise exception 'only requested or rejected jobs can be reassigned' using errcode = '22023', hint = 'transition';
  end if;
  if p_partner_id = v_job.partner_id
     or not exists (select 1 from public.partners where id = p_partner_id and status = 'approved') then
    raise exception 'choose another approved shop' using errcode = '22023', hint = 'partner';
  end if;
  update public.repair_jobs
     set partner_id = p_partner_id, status = 'requested', status_changed_at = now(), partner_note = null
   where id = p_job_id;
  insert into public.repair_job_status_history (job_id, status, changed_by, actor_kind, note, partner_id)
  values (p_job_id, 'requested', (select auth.uid()), 'admin', nullif(left(trim(coalesce(p_note, '')), 1000), ''), p_partner_id);
  perform private.write_audit_log('repair_job.reassigned', 'repair_job', p_job_id::text,
    jsonb_build_object('from_partner', v_job.partner_id, 'to_partner', p_partner_id));
end;
$$;

revoke execute on function private.repair_job_next(public.repair_job_status, public.repair_service_type) from public, anon, authenticated;
revoke execute on function public.create_repair_request(uuid, text, text, text, text, public.repair_service_type, timestamptz, text, text, text, text, text) from public, anon;
revoke execute on function public.set_repair_job_status(uuid, public.repair_job_status, text) from public, anon;
revoke execute on function public.reassign_repair_job(uuid, uuid, text) from public, anon;
grant execute on function public.create_repair_request(uuid, text, text, text, text, public.repair_service_type, timestamptz, text, text, text, text, text) to authenticated;
grant execute on function public.set_repair_job_status(uuid, public.repair_job_status, text) to authenticated;
grant execute on function public.reassign_repair_job(uuid, uuid, text) to authenticated;
