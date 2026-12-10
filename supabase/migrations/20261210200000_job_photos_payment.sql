-- =============================================================================
-- RepairNearMe: repair photos/videos and "paid at the shop" (owner 2026-12-10)
--
-- * The shop (or an admin) adds photos or short videos to a repair at each
--   stage: intake (as received), before repair, after repair, other. They are
--   condition evidence for customer, shop and admin, with who and when.
-- * Files live in the private bucket job-media under jobs/<job id>/. Anyone
--   who may read the repair may view them; only the shop's members and admins
--   may add them (through add_job_media, which records the row).
-- * paid_at: the shop marks a repair as paid at the shop (no online payment
--   yet). It is a record of what the shop says happened; nothing is charged.
-- =============================================================================

create table public.repair_job_media (
  id          bigint generated always as identity primary key,
  job_id      uuid not null references public.repair_jobs (id) on delete cascade,
  stage       text not null check (stage in ('intake', 'before', 'after', 'other')),
  kind        text not null check (kind in ('photo', 'video')),
  path        text not null unique check (path ~ '^jobs/[0-9a-f-]{36}/[a-z0-9-]+\.(jpg|png|webp|mp4|webm)$'),
  note        text check (char_length(note) <= 300),
  uploaded_by uuid references auth.users (id) on delete set null,
  uploader_kind text not null check (uploader_kind in ('partner', 'admin')),
  created_at  timestamptz not null default now()
);
create index repair_job_media_job_idx on public.repair_job_media (job_id, id);

alter table public.repair_job_media enable row level security;
create policy repair_job_media_select on public.repair_job_media
  for select to authenticated
  using (exists (
    select 1 from public.repair_jobs j
    where j.id = job_id
      and (j.customer_id = (select auth.uid()) or private.is_partner_member(j.partner_id) or (select private.is_admin())
           or private.is_company_viewer(j.business_id))
  ));
revoke all on public.repair_job_media from anon;
revoke insert, update, delete on public.repair_job_media from authenticated;

-- The repair a storage path belongs to (null when the path is not jobs/<uuid>/...).
create function private.job_of_media_path(p_name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case when p_name ~ '^jobs/[0-9a-f-]{36}/' then substring(p_name from 6 for 36)::uuid end;
$$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('job-media', 'job-media', false, 20971520,
        array['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm']);

create policy job_media_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'job-media' and exists (
    select 1 from public.repair_jobs j
    where j.id = private.job_of_media_path(name)
      and (private.is_partner_member(j.partner_id) or (select private.is_admin()))));
create policy job_media_select on storage.objects
  for select to authenticated
  using (bucket_id = 'job-media' and exists (
    select 1 from public.repair_jobs j
    where j.id = private.job_of_media_path(name)
      and (j.customer_id = (select auth.uid()) or private.is_partner_member(j.partner_id) or (select private.is_admin())
           or private.is_company_viewer(j.business_id))));

create function public.add_job_media(p_job_id uuid, p_stage text, p_kind text, p_path text, p_note text default null)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job public.repair_jobs;
  v_kind text;
  v_id bigint;
begin
  select * into v_job from public.repair_jobs where id = p_job_id;
  if v_job.id is null then
    raise exception 'job not found' using errcode = 'P0002';
  end if;
  if private.is_partner_member(v_job.partner_id) then
    v_kind := 'partner';
  elsif private.is_admin() then
    v_kind := 'admin';
  else
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if private.job_of_media_path(p_path) is distinct from p_job_id then
    raise exception 'bad path' using errcode = '22023';
  end if;
  insert into public.repair_job_media (job_id, stage, kind, path, note, uploaded_by, uploader_kind)
  values (p_job_id, p_stage, p_kind, p_path, nullif(left(trim(coalesce(p_note, '')), 300), ''), (select auth.uid()), v_kind)
  returning id into v_id;
  perform private.write_audit_log('repair_job.media_added', 'repair_job', p_job_id::text,
    jsonb_build_object('media_id', v_id, 'stage', p_stage, 'kind', p_kind));
  return v_id;
end;
$$;

alter table public.repair_jobs add column paid_at timestamptz;

create function public.set_job_paid(p_job_id uuid, p_paid boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job public.repair_jobs;
begin
  select * into v_job from public.repair_jobs where id = p_job_id;
  if v_job.id is null or not (private.is_partner_member(v_job.partner_id) or private.is_admin()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.repair_jobs set paid_at = case when p_paid then coalesce(paid_at, now()) end where id = p_job_id;
  perform private.write_audit_log(case when p_paid then 'repair_job.paid_at_shop' else 'repair_job.paid_undone' end,
    'repair_job', p_job_id::text, '{}'::jsonb);
end;
$$;

revoke execute on function private.job_of_media_path(text) from public, anon;
grant execute on function private.job_of_media_path(text) to authenticated;
revoke execute on function public.add_job_media(uuid, text, text, text, text) from public, anon;
revoke execute on function public.set_job_paid(uuid, boolean) from public, anon;
grant execute on function public.add_job_media(uuid, text, text, text, text) to authenticated;
grant execute on function public.set_job_paid(uuid, boolean) to authenticated;
