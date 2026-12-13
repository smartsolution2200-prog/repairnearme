-- =============================================================================
-- RepairNearMe: repair task board with offers (owner request 2026-12-12)
--
-- A customer describes a repair problem ("task") with an optional budget and
-- up to 3 photos. An admin approves it before anyone else sees it. Members of
-- approved repair shops then see the open task and either accept the budget or
-- send their own price with a note ("offer"). The customer picks one offer and
-- it becomes a normal repair booking (repair_jobs) at that price, already
-- accepted by the shop, with an approved price (repair_job_quotes). From there
-- the existing flow applies: pay first with MobilePay/card from the booking
-- page, status steps, messages, and 10% commission on completion.
--
-- * repair_tasks: the customer's task. Status pending_review -> open (admin
--   approves; open for 14 days) or rejected; open -> assigned (customer picked
--   an offer) or cancelled (customer) or rejected (admin closes it).
--   Only the area postcode is shown; name and phone are given when the
--   customer picks an offer and go only on the booking.
-- * The booking is "drop off at the shop": by sending an offer the shop agrees
--   to receive the device.
-- * repair_task_offers: one live (pending) offer per shop per task; a new one
--   replaces the old one. Only owners and managers of approved shops send them.
-- * Photos: private bucket task-photos, path tasks/<task id>/<name>.<ext>,
--   uploaded by the customer while the task waits for review; visible to whoever
--   may see the task.
-- * Read: the customer sees their own tasks and the offers on them; members of
--   approved shops see open tasks (and tasks they made an offer on) and only
--   their own offers; admins see everything. No direct writes.
-- =============================================================================

create table public.repair_tasks (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null references auth.users (id) on delete cascade,
  category_id  uuid not null references public.service_categories (id) on delete restrict,
  brand_id     uuid references public.brands (id) on delete set null,
  device_model text not null check (char_length(device_model) between 2 and 100),
  description  text not null check (char_length(description) between 20 and 2000),
  budget_ore   integer check (budget_ore is null or budget_ore between 100 and 10000000),
  postcode     text check (postcode ~ '^[0-9]{4}$'),
  photo_paths  text[] not null default '{}' check (cardinality(photo_paths) <= 3),
  status       text not null default 'pending_review'
               check (status in ('pending_review', 'open', 'rejected', 'assigned', 'cancelled')),
  review_note  text check (char_length(review_note) <= 500),
  reviewed_by  uuid references auth.users (id) on delete set null,
  reviewed_at  timestamptz,
  open_until   timestamptz,
  job_id       uuid references public.repair_jobs (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index repair_tasks_customer_idx on public.repair_tasks (customer_id, created_at desc);
create index repair_tasks_status_idx on public.repair_tasks (status, created_at desc);

create trigger repair_tasks_set_updated_at
  before update on public.repair_tasks
  for each row execute function private.set_updated_at();

create table public.repair_task_offers (
  id          bigint generated always as identity primary key,
  task_id     uuid not null references public.repair_tasks (id) on delete cascade,
  partner_id  uuid not null references public.partners (id) on delete cascade,
  amount_ore  integer not null check (amount_ore between 100 and 10000000),
  note        text check (char_length(note) <= 1000),
  status      text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'withdrawn')),
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  decided_at  timestamptz
);
create index repair_task_offers_task_idx on public.repair_task_offers (task_id, id);
create index repair_task_offers_partner_idx on public.repair_task_offers (partner_id, id desc);
create unique index repair_task_offers_one_pending on public.repair_task_offers (task_id, partner_id) where status = 'pending';

-- True when the current user is an active member of an approved shop.
create function private.is_approved_shop_member()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.partner_employees pe
      join public.partners p on p.id = pe.partner_id and p.status = 'approved'
     where pe.user_id = (select auth.uid()) and pe.active);
$$;

-- Who may see a task: its customer, admins, members of approved shops while it
-- is open, and shops that made an offer on it.
create function private.can_view_task(p_task_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.repair_tasks t
     where t.id = p_task_id
       and (t.customer_id = (select auth.uid())
            or private.is_admin()
            or (t.status = 'open' and t.open_until > now() and private.is_approved_shop_member())
            or exists (select 1 from public.repair_task_offers o
                        where o.task_id = t.id and private.is_partner_member(o.partner_id))));
$$;

create function private.task_customer(p_task_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select customer_id from public.repair_tasks where id = p_task_id;
$$;

revoke execute on function private.is_approved_shop_member(), private.can_view_task(uuid), private.task_customer(uuid) from public;
grant execute on function private.is_approved_shop_member(), private.can_view_task(uuid), private.task_customer(uuid) to authenticated;

alter table public.repair_tasks enable row level security;
alter table public.repair_task_offers enable row level security;

create policy repair_tasks_select on public.repair_tasks
  for select to authenticated
  using (private.can_view_task(id));

create policy repair_task_offers_select on public.repair_task_offers
  for select to authenticated
  using (
    private.is_partner_member(partner_id)
    or private.task_customer(task_id) = (select auth.uid())
    or (select private.is_admin())
  );

revoke all on public.repair_tasks, public.repair_task_offers from anon;
revoke insert, update, delete on public.repair_tasks, public.repair_task_offers from authenticated;

-- ---------------------------------------------------------------------------
-- Photos
-- ---------------------------------------------------------------------------
create function private.task_of_photo_path(p_name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case when p_name ~ '^tasks/[0-9a-f-]{36}/[a-z0-9-]+\.(jpg|png|webp)$' then substring(p_name from 7 for 36)::uuid end;
$$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('task-photos', 'task-photos', false, 10485760, array['image/jpeg', 'image/png', 'image/webp']);

create policy task_photos_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'task-photos' and exists (
    select 1 from public.repair_tasks t
     where t.id = private.task_of_photo_path(name)
       and t.customer_id = (select auth.uid()) and t.status = 'pending_review'));
create policy task_photos_select on storage.objects
  for select to authenticated
  using (bucket_id = 'task-photos' and private.can_view_task(private.task_of_photo_path(name)));

-- ---------------------------------------------------------------------------
-- Functions
-- ---------------------------------------------------------------------------

-- The customer posts a task. It waits for an admin before shops see it.
create function public.create_repair_task(
  p_category_slug text,
  p_brand_slug text,
  p_device_model text,
  p_description text,
  p_budget_ore integer,
  p_postcode text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_category uuid;
  v_brand uuid;
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  select id into v_category from public.service_categories where slug = p_category_slug and active;
  if v_category is null then
    raise exception 'choose a repair' using errcode = '22023', hint = 'category';
  end if;
  if nullif(p_brand_slug, '') is not null then
    select id into v_brand from public.brands where slug = p_brand_slug and active;
    if v_brand is null then
      raise exception 'unknown brand' using errcode = '22023', hint = 'brand';
    end if;
  end if;
  if (select count(*) from public.repair_tasks
       where customer_id = v_uid and status in ('pending_review', 'open')) >= 5 then
    raise exception 'too many open tasks' using errcode = '22023', hint = 'too_many';
  end if;
  insert into public.repair_tasks (customer_id, category_id, brand_id, device_model, description, budget_ore, postcode)
  values (v_uid, v_category, v_brand, trim(p_device_model), trim(p_description), p_budget_ore, nullif(trim(p_postcode), ''))
  returning id into v_id;
  perform private.write_audit_log('repair_task.created', 'repair_task', v_id::text, '{}'::jsonb);
  return v_id;
end;
$$;

-- The customer records the photos uploaded for a task that still waits for review.
create function public.set_repair_task_photos(p_task_id uuid, p_paths text[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_path text;
begin
  if not exists (select 1 from public.repair_tasks
                  where id = p_task_id and customer_id = (select auth.uid()) and status = 'pending_review') then
    raise exception 'task not found' using errcode = 'P0002';
  end if;
  if cardinality(coalesce(p_paths, '{}')) > 3 then
    raise exception 'at most 3 photos' using errcode = '22023', hint = 'photos';
  end if;
  foreach v_path in array coalesce(p_paths, '{}') loop
    if private.task_of_photo_path(v_path) is distinct from p_task_id then
      raise exception 'bad path' using errcode = '22023', hint = 'photos';
    end if;
  end loop;
  update public.repair_tasks set photo_paths = coalesce(p_paths, '{}') where id = p_task_id;
end;
$$;

-- Admins approve a waiting task (open for 14 days), or reject / close it.
create function public.review_repair_task(p_task_id uuid, p_approve boolean, p_note text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_task public.repair_tasks;
  v_status text;
begin
  if not private.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  select * into v_task from public.repair_tasks where id = p_task_id for update;
  if v_task.id is null then
    raise exception 'task not found' using errcode = 'P0002';
  end if;
  if p_approve and v_task.status <> 'pending_review' then
    raise exception 'not allowed from %', v_task.status using errcode = '22023', hint = 'transition';
  end if;
  if not p_approve and v_task.status not in ('pending_review', 'open') then
    raise exception 'not allowed from %', v_task.status using errcode = '22023', hint = 'transition';
  end if;
  v_status := case when p_approve then 'open' else 'rejected' end;
  update public.repair_tasks
     set status = v_status,
         review_note = nullif(left(trim(coalesce(p_note, '')), 500), ''),
         reviewed_by = (select auth.uid()), reviewed_at = now(),
         open_until = case when p_approve then now() + interval '14 days' else open_until end
   where id = p_task_id;
  if not p_approve then
    update public.repair_task_offers set status = 'declined', decided_at = now()
     where task_id = p_task_id and status = 'pending';
  end if;
  perform private.write_audit_log('repair_task.reviewed', 'repair_task', p_task_id::text,
    jsonb_build_object('status', v_status));
  return v_status;
end;
$$;

-- The customer withdraws their task while nobody has been picked.
create function public.cancel_repair_task(p_task_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.repair_tasks set status = 'cancelled'
   where id = p_task_id and customer_id = (select auth.uid()) and status in ('pending_review', 'open');
  if not found then
    raise exception 'task not found' using errcode = 'P0002';
  end if;
  update public.repair_task_offers set status = 'declined', decided_at = now()
   where task_id = p_task_id and status = 'pending';
end;
$$;

-- An owner or manager of an approved shop accepts the budget or sends a price.
create function public.send_task_offer(p_task_id uuid, p_partner_id uuid, p_amount_ore integer, p_note text default null)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id bigint;
begin
  if not private.is_partner_member(p_partner_id, array['owner', 'manager']::public.partner_member_role[]) then
    raise exception 'only an owner or manager can send offers' using errcode = '42501';
  end if;
  if not exists (select 1 from public.partners where id = p_partner_id and status = 'approved') then
    raise exception 'shop not available' using errcode = '22023', hint = 'partner';
  end if;
  if not exists (select 1 from public.repair_tasks where id = p_task_id and status = 'open' and open_until > now()) then
    raise exception 'task is not open' using errcode = '22023', hint = 'task';
  end if;
  if p_amount_ore is null or p_amount_ore not between 100 and 10000000 then
    raise exception 'bad amount' using errcode = '22023', hint = 'amount';
  end if;
  update public.repair_task_offers set status = 'withdrawn', decided_at = now()
   where task_id = p_task_id and partner_id = p_partner_id and status = 'pending';
  insert into public.repair_task_offers (task_id, partner_id, amount_ore, note, created_by)
  values (p_task_id, p_partner_id, p_amount_ore, nullif(left(trim(coalesce(p_note, '')), 1000), ''), (select auth.uid()))
  returning id into v_id;
  perform private.write_audit_log('repair_task.offer_sent', 'repair_task', p_task_id::text,
    jsonb_build_object('offer_id', v_id, 'partner_id', p_partner_id, 'amount_ore', p_amount_ore));
  return v_id;
end;
$$;

create function public.withdraw_task_offer(p_offer_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_partner uuid;
begin
  select partner_id into v_partner from public.repair_task_offers where id = p_offer_id and status = 'pending';
  if v_partner is null
     or not private.is_partner_member(v_partner, array['owner', 'manager']::public.partner_member_role[]) then
    raise exception 'offer not found' using errcode = 'P0002';
  end if;
  update public.repair_task_offers set status = 'withdrawn', decided_at = now() where id = p_offer_id;
end;
$$;

-- The customer picks an offer: it becomes a booking accepted by the shop, at
-- the offered price (approved), ready to be paid from the booking page.
create function public.accept_task_offer(
  p_offer_id bigint,
  p_contact_name text,
  p_contact_phone text,
  p_preferred_time timestamptz default null
)
returns table (job_id uuid, reference text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_offer public.repair_task_offers;
  v_task public.repair_tasks;
  v_id uuid;
  v_ref text;
begin
  select * into v_offer from public.repair_task_offers where id = p_offer_id for update;
  if v_offer.id is null then
    raise exception 'offer not found' using errcode = 'P0002';
  end if;
  select * into v_task from public.repair_tasks where id = v_offer.task_id for update;
  if v_task.customer_id is distinct from v_uid then
    raise exception 'offer not found' using errcode = 'P0002';
  end if;
  if v_task.status <> 'open' or v_offer.status <> 'pending' then
    raise exception 'offer is no longer open' using errcode = '22023', hint = 'offer';
  end if;
  if not exists (select 1 from public.partners where id = v_offer.partner_id and status = 'approved') then
    raise exception 'shop not available' using errcode = '22023', hint = 'partner';
  end if;
  if char_length(trim(coalesce(p_contact_name, ''))) not between 1 and 200 then
    raise exception 'name required' using errcode = '22023', hint = 'contact_name';
  end if;
  if char_length(trim(coalesce(p_contact_phone, ''))) not between 6 and 32 then
    raise exception 'phone required' using errcode = '22023', hint = 'contact_phone';
  end if;
  if p_preferred_time is not null and p_preferred_time < now() then
    raise exception 'preferred time is in the past' using errcode = '22023', hint = 'preferred_time';
  end if;

  v_ref := 'RNM-' || to_char(now() at time zone 'Europe/Copenhagen', 'YYYY') || '-'
           || lpad(nextval('public.repair_job_reference_seq')::text, 6, '0');
  insert into public.repair_jobs (
    reference, customer_id, partner_id, category_id, brand_id, device_model, problem_description,
    service_type, preferred_time, contact_name, contact_phone, quoted_price_ore, approved_price_ore, status
  ) values (
    v_ref, v_uid, v_offer.partner_id, v_task.category_id, v_task.brand_id, left(v_task.device_model, 100),
    v_task.description, 'dropoff', p_preferred_time, trim(p_contact_name), trim(p_contact_phone),
    v_offer.amount_ore, v_offer.amount_ore, 'accepted'
  ) returning id into v_id;
  insert into public.repair_job_status_history (job_id, status, changed_by, actor_kind, note, partner_id)
  values (v_id, 'accepted', v_uid, 'customer', 'Offer picked on the task board', v_offer.partner_id);
  insert into public.repair_job_quotes (job_id, amount_ore, note, status, created_by, decided_by, decided_at)
  values (v_id, v_offer.amount_ore, v_offer.note, 'approved', v_offer.created_by, v_uid, now());

  update public.repair_task_offers set status = 'accepted', decided_at = now() where id = p_offer_id;
  update public.repair_task_offers set status = 'declined', decided_at = now()
   where task_id = v_task.id and status = 'pending';
  update public.repair_tasks set status = 'assigned', job_id = v_id where id = v_task.id;
  perform private.write_audit_log('repair_task.offer_accepted', 'repair_task', v_task.id::text,
    jsonb_build_object('offer_id', p_offer_id, 'job_id', v_id, 'reference', v_ref));
  return query select v_id, v_ref;
end;
$$;

revoke execute on function
  public.create_repair_task(text, text, text, text, integer, text),
  public.set_repair_task_photos(uuid, text[]),
  public.review_repair_task(uuid, boolean, text),
  public.cancel_repair_task(uuid),
  public.send_task_offer(uuid, uuid, integer, text),
  public.withdraw_task_offer(bigint),
  public.accept_task_offer(bigint, text, text, timestamptz)
  from public, anon;
grant execute on function
  public.create_repair_task(text, text, text, text, integer, text),
  public.set_repair_task_photos(uuid, text[]),
  public.review_repair_task(uuid, boolean, text),
  public.cancel_repair_task(uuid),
  public.send_task_offer(uuid, uuid, integer, text),
  public.withdraw_task_offer(bigint),
  public.accept_task_offer(bigint, text, text, timestamptz)
  to authenticated;
