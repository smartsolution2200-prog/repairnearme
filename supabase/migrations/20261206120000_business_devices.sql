-- =============================================================================
-- RepairNearMe: company devices (spec section 9: "Register company devices",
-- "Track all company devices"), Phase 6 step 2
--
-- * business_devices: a company's phones, tablets and computers, with a name,
--   brand, model, optional serial/IMEI and who uses it. Owners and company
--   administrators add, edit and retire devices; every active member sees them
--   (employees pick one when booking).
-- * repair_jobs.business_device_id: the device a company repair is for.
--   link_job_to_business() now takes an optional device of that company.
-- * Owners and company administrators can read the company's repairs (job,
--   status history, quotes and messages), read only. Writes stay with the
--   customer who booked, the shop and admins.
-- =============================================================================

create table public.business_devices (
  id            uuid primary key default gen_random_uuid(),
  business_id   uuid not null references public.business_accounts (id) on delete cascade,
  label         text not null check (char_length(label) between 1 and 100),
  brand_id      uuid references public.brands (id) on delete set null,
  device_model  text check (char_length(device_model) <= 100),
  serial_number text check (char_length(serial_number) <= 64),
  assigned_to   text check (char_length(assigned_to) <= 200),
  notes         text check (char_length(notes) <= 500),
  active        boolean not null default true,
  created_by    uuid references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index business_devices_business_id_idx on public.business_devices (business_id, label);
create unique index business_devices_serial_unique on public.business_devices (business_id, lower(serial_number))
  where serial_number is not null;
create trigger business_devices_set_updated_at
  before update on public.business_devices
  for each row execute function private.set_updated_at();

alter table public.repair_jobs
  add column business_device_id uuid references public.business_devices (id) on delete set null;
create index repair_jobs_business_device_idx on public.repair_jobs (business_device_id)
  where business_device_id is not null;

alter table public.business_devices enable row level security;
create policy business_devices_select on public.business_devices
  for select to authenticated
  using (private.is_business_member(business_id) or (select private.is_admin()));
revoke all on public.business_devices from anon;
revoke insert, update, delete on public.business_devices from authenticated;

-- Owners and company administrators of the company a repair was booked for.
create function private.is_company_viewer(p_business_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_business_id is not null
     and private.is_business_member(p_business_id, array['owner', 'admin']::public.business_member_role[]);
$$;
revoke execute on function private.is_company_viewer(uuid) from public, anon;
grant execute on function private.is_company_viewer(uuid) to authenticated;

alter policy repair_jobs_select on public.repair_jobs
  using (
    customer_id = (select auth.uid())
    or private.is_partner_member(partner_id)
    or (select private.is_admin())
    or private.is_company_viewer(business_id)
  );

alter policy repair_job_status_history_select on public.repair_job_status_history
  using (exists (
    select 1 from public.repair_jobs j
    where j.id = job_id
      and (j.customer_id = (select auth.uid()) or private.is_partner_member(j.partner_id) or (select private.is_admin())
           or private.is_company_viewer(j.business_id))
  ));

alter policy repair_job_quotes_select on public.repair_job_quotes
  using (exists (
    select 1 from public.repair_jobs j
    where j.id = job_id
      and (j.customer_id = (select auth.uid()) or private.is_partner_member(j.partner_id) or (select private.is_admin())
           or private.is_company_viewer(j.business_id))
  ));

alter policy repair_job_messages_select on public.repair_job_messages
  using (exists (
    select 1 from public.repair_jobs j
    where j.id = job_id
      and (j.customer_id = (select auth.uid()) or private.is_partner_member(j.partner_id) or (select private.is_admin())
           or private.is_company_viewer(j.business_id))
  ));

-- Add or edit a company device (owners and company administrators).
create function public.save_business_device(
  p_business_id uuid,
  p_device_id uuid,
  p_label text,
  p_brand_slug text,
  p_device_model text,
  p_serial_number text,
  p_assigned_to text,
  p_notes text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_label text := btrim(coalesce(p_label, ''));
  v_model text := nullif(btrim(coalesce(p_device_model, '')), '');
  v_serial text := nullif(regexp_replace(coalesce(p_serial_number, ''), '[[:space:]]', '', 'g'), '');
  v_assigned text := nullif(btrim(coalesce(p_assigned_to, '')), '');
  v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
  v_brand uuid;
  v_id uuid;
begin
  if not (private.is_business_member(p_business_id, array['owner', 'admin']::public.business_member_role[]) or private.is_admin()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if char_length(v_label) not between 1 and 100 then raise exception 'invalid label' using errcode = '22023', hint = 'label'; end if;
  if char_length(v_model) > 100 then raise exception 'invalid model' using errcode = '22023', hint = 'deviceModel'; end if;
  if char_length(v_serial) > 64 then raise exception 'invalid serial' using errcode = '22023', hint = 'serialNumber'; end if;
  if char_length(v_assigned) > 200 then raise exception 'invalid name' using errcode = '22023', hint = 'assignedTo'; end if;
  if char_length(v_notes) > 500 then raise exception 'invalid notes' using errcode = '22023', hint = 'notes'; end if;
  if nullif(p_brand_slug, '') is not null then
    select id into v_brand from public.brands where slug = p_brand_slug and active;
    if v_brand is null then raise exception 'unknown brand' using errcode = '22023', hint = 'brand'; end if;
  end if;
  if v_serial is not null and exists (
    select 1 from public.business_devices
    where business_id = p_business_id and lower(serial_number) = lower(v_serial) and id is distinct from p_device_id
  ) then
    raise exception 'serial already registered' using errcode = '23505', hint = 'serial_taken';
  end if;

  if p_device_id is null then
    insert into public.business_devices (business_id, label, brand_id, device_model, serial_number, assigned_to, notes, created_by)
    values (p_business_id, v_label, v_brand, v_model, v_serial, v_assigned, v_notes, (select auth.uid()))
    returning id into v_id;
    perform private.write_audit_log('business.device_added', 'business_account', p_business_id::text, jsonb_build_object('device_id', v_id));
  else
    update public.business_devices
       set label = v_label, brand_id = v_brand, device_model = v_model, serial_number = v_serial,
           assigned_to = v_assigned, notes = v_notes
     where id = p_device_id and business_id = p_business_id
    returning id into v_id;
    if v_id is null then raise exception 'device not found' using errcode = 'P0002'; end if;
    perform private.write_audit_log('business.device_changed', 'business_account', p_business_id::text, jsonb_build_object('device_id', v_id));
  end if;
  return v_id;
end;
$$;

-- Retire a device (it stays in the history) or bring it back.
create function public.set_business_device_active(p_device_id uuid, p_active boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.business_devices;
begin
  select * into v from public.business_devices where id = p_device_id for update;
  if v.id is null then raise exception 'device not found' using errcode = 'P0002'; end if;
  if not (private.is_business_member(v.business_id, array['owner', 'admin']::public.business_member_role[]) or private.is_admin()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.business_devices set active = coalesce(p_active, true) where id = v.id;
  perform private.write_audit_log('business.device_changed', 'business_account', v.business_id::text,
    jsonb_build_object('device_id', v.id, 'active', coalesce(p_active, true)));
end;
$$;

-- Booking for the company, optionally for one of its active devices.
drop function public.link_job_to_business(uuid, uuid);
create function public.link_job_to_business(p_job_id uuid, p_business_id uuid, p_device_id uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.repair_jobs;
begin
  select * into v from public.repair_jobs where id = p_job_id for update;
  if v.id is null or v.customer_id <> (select auth.uid()) then
    raise exception 'booking not found' using errcode = 'P0002';
  end if;
  if not private.is_business_member(p_business_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if v.business_id is not null or v.status <> 'requested' then
    raise exception 'booking cannot be moved' using errcode = '42501';
  end if;
  if p_device_id is not null and not exists (
    select 1 from public.business_devices d where d.id = p_device_id and d.business_id = p_business_id and d.active
  ) then
    raise exception 'device not found' using errcode = 'P0002', hint = 'device';
  end if;
  update public.repair_jobs set business_id = p_business_id, business_device_id = p_device_id where id = v.id;
  perform private.write_audit_log('repair_job.business_linked', 'repair_job', v.id::text,
    jsonb_build_object('business_id', p_business_id, 'device_id', p_device_id));
end;
$$;

-- The company's repairs, now with the device.
drop function public.business_jobs(uuid);
create function public.business_jobs(p_business_id uuid)
returns table (job_id uuid, reference text, status public.repair_job_status, created_at timestamptz,
               status_changed_at timestamptz, booked_by text, shop text, category_id uuid, brand_id uuid,
               device_model text, service_type public.repair_service_type, device_id uuid, device_label text)
language sql
stable
security definer
set search_path = ''
as $$
  select j.id, j.reference, j.status, j.created_at, j.status_changed_at,
         coalesce(nullif(pr.full_name, ''), u.email::text), p.display_name, j.category_id, j.brand_id,
         j.device_model, j.service_type, d.id, d.label
  from public.repair_jobs j
  join public.partners p on p.id = j.partner_id
  left join auth.users u on u.id = j.customer_id
  left join public.profiles pr on pr.id = j.customer_id
  left join public.business_devices d on d.id = j.business_device_id
  where j.business_id = p_business_id
    and (private.is_business_member(p_business_id, array['owner', 'admin']::public.business_member_role[]) or private.is_admin())
  order by j.created_at desc
  limit 500;
$$;

revoke execute on function public.save_business_device(uuid, uuid, text, text, text, text, text, text) from public, anon;
revoke execute on function public.set_business_device_active(uuid, boolean) from public, anon;
revoke execute on function public.link_job_to_business(uuid, uuid, uuid) from public, anon;
revoke execute on function public.business_jobs(uuid) from public, anon;
grant execute on function public.save_business_device(uuid, uuid, text, text, text, text, text, text) to authenticated;
grant execute on function public.set_business_device_active(uuid, boolean) to authenticated;
grant execute on function public.link_job_to_business(uuid, uuid, uuid) to authenticated;
grant execute on function public.business_jobs(uuid) to authenticated;
