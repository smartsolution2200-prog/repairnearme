-- =============================================================================
-- Messages on a booking (spec section 5 "Provider messages", section 6
-- "Customer messages").
--
-- * The customer, members of the assigned shop and admins write short text
--   messages on a job. Everyone who can read the job reads its messages; a
--   shop that no longer has the job (reassigned) no longer sees them.
-- * Messages can be written while the job is open or completed, not after it
--   was declined or cancelled. They cannot be edited or deleted.
-- * Writes go only through post_repair_job_message(). The audit log records
--   that a message was sent, not its text.
-- =============================================================================

create table public.repair_job_messages (
  id          bigint generated always as identity primary key,
  job_id      uuid not null references public.repair_jobs (id) on delete cascade,
  sender_id   uuid references auth.users (id) on delete set null,
  sender_kind text not null check (sender_kind in ('customer', 'partner', 'admin')),
  body        text not null check (char_length(body) between 1 and 2000),
  created_at  timestamptz not null default now()
);
create index repair_job_messages_job_idx on public.repair_job_messages (job_id, id);

alter table public.repair_job_messages enable row level security;

create policy repair_job_messages_select on public.repair_job_messages
  for select to authenticated
  using (exists (
    select 1 from public.repair_jobs j
    where j.id = job_id
      and (j.customer_id = (select auth.uid()) or private.is_partner_member(j.partner_id) or (select private.is_admin()))
  ));

revoke all on public.repair_job_messages from anon;
revoke insert, update, delete on public.repair_job_messages from authenticated;

create function public.post_repair_job_message(p_job_id uuid, p_body text)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_job public.repair_jobs;
  v_kind text;
  v_body text := left(trim(coalesce(p_body, '')), 2000);
  v_id bigint;
begin
  select * into v_job from public.repair_jobs where id = p_job_id;
  if v_job.id is null or v_uid is null then
    raise exception 'job not found' using errcode = 'P0002';
  end if;
  if v_job.customer_id = v_uid then
    v_kind := 'customer';
  elsif private.is_partner_member(v_job.partner_id) then
    v_kind := 'partner';
  elsif private.is_admin() then
    v_kind := 'admin';
  else
    raise exception 'job not found' using errcode = 'P0002';
  end if;
  if v_job.status in ('rejected', 'cancelled') then
    raise exception 'messages are closed for this job' using errcode = '22023', hint = 'closed';
  end if;
  if v_body = '' then
    raise exception 'empty message' using errcode = '22023', hint = 'empty';
  end if;

  insert into public.repair_job_messages (job_id, sender_id, sender_kind, body)
  values (p_job_id, v_uid, v_kind, v_body)
  returning id into v_id;
  perform private.write_audit_log('repair_job.message', 'repair_job', p_job_id::text,
    jsonb_build_object('message_id', v_id, 'by', v_kind));
  return v_id;
end;
$$;

revoke execute on function public.post_repair_job_message(uuid, text) from public, anon;
grant execute on function public.post_repair_job_message(uuid, text) to authenticated;
