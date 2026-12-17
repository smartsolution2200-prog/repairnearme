-- =============================================================================
-- RepairNearMe: private (freelance) technician applications and vetting
--
-- * technician_applications: one per user. The applicant sends it through
--   submit_technician_application() (status 'applied'); after that only admins
--   change it, through admin_review_technician_application():
--     applied -> interview -> trial -> approved, and rejected from any open step.
--   Approval needs a passed test repair, the criminal record seen (a tick and a
--   date only: the document itself is never stored) and a signed contract. The
--   approved technician joins the chosen partner (normally RepairNearMe's own
--   shop) as a 'technician' team member, so the existing job flow applies.
-- * Certificates: private bucket technician-files, path
--   applications/<application id>/<name>.(pdf|jpg|png), at most 3 files of
--   10 MB. The applicant uploads them once, right after sending; only the
--   applicant and admins can read them (admins through signed URLs).
-- * vetted_technicians(): which of the given users carry the
--   "RepairNearMe-tekniker" badge, for admins, the user and their teammates.
-- * Every admin change goes to the audit log.
-- =============================================================================

create table public.technician_applications (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null unique references auth.users (id) on delete cascade,
  status             text not null default 'applied'
                     check (status in ('applied', 'interview', 'trial', 'approved', 'rejected')),
  full_name          text not null check (char_length(full_name) between 2 and 120),
  phone              text not null check (phone ~ '^\+?[0-9]{8,15}$'),
  email              text not null check (char_length(email) <= 254 and email = lower(email)
                       and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  area               text not null check (char_length(area) between 2 and 200),
  cvr                text check (cvr ~ '^[0-9]{8}$'),
  device_types       text[] not null check (cardinality(device_types) between 1 and 20),
  repair_types       text[] not null check (cardinality(repair_types) between 1 and 40),
  years_experience   integer not null check (years_experience between 0 and 60),
  experience         text not null check (char_length(experience) between 20 and 2000),
  own_tools          boolean not null,
  transport          text not null check (transport in ('car', 'bike', 'public')),
  ref1_name          text not null check (char_length(ref1_name) between 2 and 120),
  ref1_phone         text not null check (ref1_phone ~ '^\+?[0-9]{8,15}$'),
  ref2_name          text not null check (char_length(ref2_name) between 2 and 120),
  ref2_phone         text not null check (ref2_phone ~ '^\+?[0-9]{8,15}$'),
  consent_record     boolean not null check (consent_record),
  consent_test       boolean not null check (consent_test),
  consent_gdpr       boolean not null check (consent_gdpr),
  file_paths         text[] not null default '{}' check (cardinality(file_paths) <= 3),
  admin_notes        text check (char_length(admin_notes) <= 4000),
  test_result        text check (test_result in ('passed', 'failed')),
  test_note          text check (char_length(test_note) <= 1000),
  record_seen_on     date,
  contract_signed_on date,
  partner_id         uuid references public.partners (id) on delete set null,
  decided_at         timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index technician_applications_status_idx on public.technician_applications (status, created_at);

create trigger technician_applications_set_updated_at
  before update on public.technician_applications
  for each row execute function private.set_updated_at();

alter table public.technician_applications enable row level security;
-- Read only: the applicant sees their own, admins see all. Writes go through the functions below.
create policy technician_applications_select on public.technician_applications
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));
revoke all on public.technician_applications from anon;
revoke insert, update, delete on public.technician_applications from authenticated;

-- The applicant sends the application once.
create function public.submit_technician_application(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_id uuid;
  v_devices text[] := array(select jsonb_array_elements_text(coalesce(p->'device_types', '[]'::jsonb)));
  v_repairs text[] := array(select jsonb_array_elements_text(coalesce(p->'repair_types', '[]'::jsonb)));
begin
  if v_uid is null then
    raise exception 'sign in to apply' using errcode = '42501';
  end if;
  if exists (select 1 from public.technician_applications where user_id = v_uid) then
    raise exception 'already applied' using errcode = '23505', hint = 'exists';
  end if;
  if exists (select 1 from unnest(v_devices) d where d not in (select slug from public.device_types where active))
     or exists (select 1 from unnest(v_repairs) r where r not in (select slug from public.service_categories where active)) then
    raise exception 'unknown skill' using errcode = '22023', hint = 'skills';
  end if;
  insert into public.technician_applications (
    user_id, full_name, phone, email, area, cvr, device_types, repair_types, years_experience, experience,
    own_tools, transport, ref1_name, ref1_phone, ref2_name, ref2_phone, consent_record, consent_test, consent_gdpr)
  values (
    v_uid, p->>'full_name', p->>'phone', lower(p->>'email'), p->>'area', nullif(p->>'cvr', ''),
    v_devices, v_repairs, (p->>'years_experience')::integer, p->>'experience',
    (p->>'own_tools')::boolean, p->>'transport', p->>'ref1_name', p->>'ref1_phone', p->>'ref2_name', p->>'ref2_phone',
    coalesce((p->>'consent_record')::boolean, false), coalesce((p->>'consent_test')::boolean, false),
    coalesce((p->>'consent_gdpr')::boolean, false))
  returning id into v_id;
  perform private.write_audit_log('technician_application.submitted', 'technician_application', v_id::text, '{}'::jsonb);
  return v_id;
end;
$$;

-- Application id from a file path, or null when the path is not one of ours.
create function private.technician_file_application(p_name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case when p_name ~ '^applications/[0-9a-f-]{36}/[a-z0-9-]+\.(pdf|jpg|png)$' then substring(p_name from 14 for 36)::uuid end;
$$;

-- The applicant records the uploaded files, once, while the application is new.
create function public.set_technician_application_files(p_application uuid, p_paths text[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if cardinality(p_paths) > 3
     or exists (select 1 from unnest(p_paths) x where private.technician_file_application(x) is distinct from p_application) then
    raise exception 'bad file paths' using errcode = '22023';
  end if;
  update public.technician_applications
     set file_paths = p_paths
   where id = p_application and user_id = (select auth.uid()) and status = 'applied' and file_paths = '{}';
  if not found then
    raise exception 'application not found' using errcode = 'P0002';
  end if;
end;
$$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('technician-files', 'technician-files', false, 10485760, array['application/pdf', 'image/jpeg', 'image/png']);

create policy technician_files_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'technician-files' and exists (
    select 1 from public.technician_applications a
     where a.id = private.technician_file_application(name) and a.user_id = (select auth.uid())
       and a.status = 'applied' and a.file_paths = '{}'));
create policy technician_files_select on storage.objects
  for select to authenticated
  using (bucket_id = 'technician-files' and exists (
    select 1 from public.technician_applications a
     where a.id = private.technician_file_application(name) and (a.user_id = (select auth.uid()) or (select private.is_admin()))));

-- Admin review. p_action:
--   notes     p_note = the notes
--   test      p_value = passed | failed, p_note = what was tested
--   record    p_value = yes | no (criminal record seen today / not seen)
--   contract  p_value = yes | no (contract signed today / not signed)
--   status    p_value = interview | trial | approved | rejected; approved needs p_partner
-- Returns the user id, the status and whether the status changed (for the e-mail).
create function public.admin_review_technician_application(
  p_application uuid, p_action text, p_value text default null, p_note text default null, p_partner uuid default null)
returns table (user_id uuid, status text, status_changed boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.technician_applications;
  v_next text := p_value;
begin
  if not private.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  select * into a from public.technician_applications t where t.id = p_application for update;
  if a.id is null then
    raise exception 'application not found' using errcode = 'P0002';
  end if;
  if a.status in ('approved', 'rejected') and p_action <> 'notes' then
    raise exception 'the application is closed' using errcode = '22023', hint = 'closed';
  end if;

  if p_action = 'notes' then
    update public.technician_applications t set admin_notes = nullif(left(coalesce(p_note, ''), 4000), '') where t.id = a.id;
  elsif p_action = 'test' then
    if p_value not in ('passed', 'failed') then raise exception 'bad value' using errcode = '22023'; end if;
    update public.technician_applications t set test_result = p_value, test_note = nullif(left(coalesce(p_note, ''), 1000), '') where t.id = a.id;
  elsif p_action = 'record' then
    if p_value not in ('yes', 'no') then raise exception 'bad value' using errcode = '22023'; end if;
    update public.technician_applications t set record_seen_on = case when p_value = 'yes' then current_date end where t.id = a.id;
  elsif p_action = 'contract' then
    if p_value not in ('yes', 'no') then raise exception 'bad value' using errcode = '22023'; end if;
    update public.technician_applications t set contract_signed_on = case when p_value = 'yes' then current_date end where t.id = a.id;
  elsif p_action = 'status' then
    if not ((a.status = 'applied' and v_next in ('interview', 'rejected'))
         or (a.status = 'interview' and v_next in ('trial', 'rejected'))
         or (a.status = 'trial' and v_next in ('approved', 'rejected'))) then
      raise exception 'not allowed from this step' using errcode = '22023', hint = 'transition';
    end if;
    if v_next = 'approved' then
      if a.test_result is distinct from 'passed' or a.record_seen_on is null or a.contract_signed_on is null then
        raise exception 'test, record and contract are needed first' using errcode = '22023', hint = 'requirements';
      end if;
      if p_partner is null or not exists (select 1 from public.partners pa where pa.id = p_partner and pa.status = 'approved') then
        raise exception 'choose an approved shop' using errcode = '22023', hint = 'partner';
      end if;
      insert into public.partner_employees (partner_id, user_id, role, active)
      values (p_partner, a.user_id, 'technician', true)
      on conflict on constraint partner_employees_partner_id_user_id_key do update set active = true;
    end if;
    update public.technician_applications t
       set status = v_next,
           partner_id = case when v_next = 'approved' then p_partner else t.partner_id end,
           decided_at = case when v_next in ('approved', 'rejected') then now() else t.decided_at end
     where t.id = a.id;
  else
    raise exception 'unknown action' using errcode = '22023';
  end if;

  perform private.write_audit_log('technician_application.' || p_action, 'technician_application', a.id::text,
    jsonb_strip_nulls(jsonb_build_object('value', p_value, 'from', a.status, 'partner_id', p_partner)));
  return query select a.user_id, coalesce(case when p_action = 'status' then v_next end, a.status),
    p_action = 'status';
end;
$$;

-- Which of these users are approved RepairNearMe technicians. Admins see all;
-- others only themselves and the people they share a shop with.
create function public.vetted_technicians(p_users uuid[])
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select a.user_id from public.technician_applications a
   where a.user_id = any (p_users) and a.status = 'approved'
     and (private.is_admin() or a.user_id = (select auth.uid()) or exists (
       select 1 from public.partner_employees me
         join public.partner_employees them on them.partner_id = me.partner_id
        where me.user_id = (select auth.uid()) and me.active and them.user_id = a.user_id));
$$;

revoke execute on function public.submit_technician_application(jsonb) from public, anon;
revoke execute on function public.set_technician_application_files(uuid, text[]) from public, anon;
revoke execute on function public.admin_review_technician_application(uuid, text, text, text, uuid) from public, anon;
revoke execute on function public.vetted_technicians(uuid[]) from public, anon;
grant execute on function public.submit_technician_application(jsonb) to authenticated;
grant execute on function public.set_technician_application_files(uuid, text[]) to authenticated;
grant execute on function public.admin_review_technician_application(uuid, text, text, text, uuid) to authenticated;
grant execute on function public.vetted_technicians(uuid[]) to authenticated;
