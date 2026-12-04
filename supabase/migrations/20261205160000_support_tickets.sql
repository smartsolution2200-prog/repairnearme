-- =============================================================================
-- Help and problem reports (spec 2.A "Request help or report an issue",
-- customer "Support", admin "Customer Support" and "Manage customer
-- complaints"; table list "support_tickets").
--
-- * Any signed-in user opens a case with a topic and a message, optionally
--   about one booking. A booking can only be named by its customer or by a
--   member of its shop.
-- * A case is a private conversation between the person who opened it and
--   RepairNearMe's admins. The shop does not see a customer's case.
-- * Status: open -> in_progress (an admin answered) -> resolved. A reply from
--   the person who opened it on a resolved case opens it again.
-- * Writes only through the functions below. The audit log records what
--   happened, never the text.
-- =============================================================================

create table public.support_tickets (
  id          bigint generated always as identity primary key,
  created_by  uuid references auth.users (id) on delete set null,
  opener_kind text not null check (opener_kind in ('customer', 'partner')),
  job_id      uuid references public.repair_jobs (id) on delete set null,
  partner_id  uuid references public.partners (id) on delete set null,
  topic       text not null check (topic in ('booking', 'quality', 'price', 'shop', 'account', 'other')),
  status      text not null default 'open' check (status in ('open', 'in_progress', 'resolved')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  resolved_at timestamptz
);
create index support_tickets_created_by_idx on public.support_tickets (created_by, created_at desc);
create index support_tickets_status_idx on public.support_tickets (status, updated_at desc);

create table public.support_ticket_messages (
  id          bigint generated always as identity primary key,
  ticket_id   bigint not null references public.support_tickets (id) on delete cascade,
  sender_id   uuid references auth.users (id) on delete set null,
  sender_kind text not null check (sender_kind in ('customer', 'partner', 'admin')),
  body        text not null check (char_length(body) between 1 and 2000),
  created_at  timestamptz not null default now()
);
create index support_ticket_messages_ticket_idx on public.support_ticket_messages (ticket_id, id);

alter table public.support_tickets enable row level security;
alter table public.support_ticket_messages enable row level security;

create policy support_tickets_select on public.support_tickets
  for select to authenticated
  using (created_by = (select auth.uid()) or (select private.is_admin()));

create policy support_ticket_messages_select on public.support_ticket_messages
  for select to authenticated
  using (exists (
    select 1 from public.support_tickets t
    where t.id = ticket_id and (t.created_by = (select auth.uid()) or (select private.is_admin()))
  ));

revoke all on public.support_tickets, public.support_ticket_messages from anon;
revoke insert, update, delete on public.support_tickets, public.support_ticket_messages from authenticated;

create function public.create_support_ticket(p_topic text, p_message text, p_job_id uuid default null)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_job public.repair_jobs;
  v_kind text := 'customer';
  v_body text := left(trim(coalesce(p_message, '')), 2000);
  v_id bigint;
begin
  if v_uid is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if p_topic is null or p_topic not in ('booking', 'quality', 'price', 'shop', 'account', 'other') then
    raise exception 'unknown topic' using errcode = '22023', hint = 'topic';
  end if;
  if char_length(v_body) < 10 then
    raise exception 'message too short' using errcode = '22023', hint = 'message';
  end if;
  if p_job_id is not null then
    select * into v_job from public.repair_jobs where id = p_job_id;
    if v_job.id is null then
      raise exception 'job not found' using errcode = 'P0002';
    elsif v_job.customer_id = v_uid then
      v_kind := 'customer';
    elsif private.is_partner_member(v_job.partner_id) then
      v_kind := 'partner';
    else
      raise exception 'job not found' using errcode = 'P0002';
    end if;
  elsif exists (select 1 from public.partner_employees e where e.user_id = v_uid) then
    v_kind := 'partner';
  end if;
  -- Guard against floods: a person can have at most 10 cases waiting.
  if (select count(*) from public.support_tickets t where t.created_by = v_uid and t.status <> 'resolved') >= 10 then
    raise exception 'too many open cases' using errcode = '54000', hint = 'too_many';
  end if;

  insert into public.support_tickets (created_by, opener_kind, job_id, partner_id, topic)
  values (v_uid, v_kind, v_job.id, v_job.partner_id, p_topic)
  returning id into v_id;
  insert into public.support_ticket_messages (ticket_id, sender_id, sender_kind, body)
  values (v_id, v_uid, v_kind, v_body);
  perform private.write_audit_log('support.ticket_created', 'support_ticket', v_id::text,
    jsonb_build_object('topic', p_topic, 'job_id', v_job.id, 'by', v_kind));
  return v_id;
end;
$$;

create function public.post_support_message(p_ticket_id bigint, p_body text)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_t public.support_tickets;
  v_kind text;
  v_body text := left(trim(coalesce(p_body, '')), 2000);
  v_id bigint;
begin
  select * into v_t from public.support_tickets where id = p_ticket_id;
  if v_t.id is null or v_uid is null then
    raise exception 'case not found' using errcode = 'P0002';
  end if;
  if v_t.created_by = v_uid then
    v_kind := v_t.opener_kind;
  elsif private.is_admin() then
    v_kind := 'admin';
  else
    raise exception 'case not found' using errcode = 'P0002';
  end if;
  if v_body = '' then
    raise exception 'empty message' using errcode = '22023', hint = 'empty';
  end if;

  insert into public.support_ticket_messages (ticket_id, sender_id, sender_kind, body)
  values (p_ticket_id, v_uid, v_kind, v_body)
  returning id into v_id;
  update public.support_tickets
     set status = case
           when v_kind = 'admin' and status = 'open' then 'in_progress'
           when v_kind <> 'admin' and status = 'resolved' then 'open'
           else status end,
         resolved_at = case when v_kind <> 'admin' and status = 'resolved' then null else resolved_at end,
         updated_at = now()
   where id = p_ticket_id;
  perform private.write_audit_log('support.message', 'support_ticket', p_ticket_id::text,
    jsonb_build_object('message_id', v_id, 'by', v_kind));
  return v_id;
end;
$$;

create function public.set_support_ticket_status(p_ticket_id bigint, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_found bigint;
begin
  if not private.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  if p_status is null or p_status not in ('open', 'in_progress', 'resolved') then
    raise exception 'unknown status' using errcode = '22023', hint = 'status';
  end if;
  update public.support_tickets
     set status = p_status,
         resolved_at = case when p_status = 'resolved' then now() else null end,
         updated_at = now()
   where id = p_ticket_id
  returning id into v_found;
  if v_found is null then
    raise exception 'case not found' using errcode = 'P0002';
  end if;
  perform private.write_audit_log('support.status', 'support_ticket', p_ticket_id::text,
    jsonb_build_object('status', p_status));
end;
$$;

revoke execute on function public.create_support_ticket(text, text, uuid) from public, anon;
revoke execute on function public.post_support_message(bigint, text) from public, anon;
revoke execute on function public.set_support_ticket_status(bigint, text) from public, anon;
grant execute on function public.create_support_ticket(text, text, uuid) to authenticated;
grant execute on function public.post_support_message(bigint, text) to authenticated;
grant execute on function public.set_support_ticket_status(bigint, text) to authenticated;
