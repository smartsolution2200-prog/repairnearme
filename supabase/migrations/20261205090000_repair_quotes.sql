-- =============================================================================
-- Repair quotations (spec 2.B steps 7-10, section 5 "Quotation sent /
-- Customer approval required / Repair approved").
--
-- * After the shop has the device (device received, or the technician is with
--   the customer), a shop member sends a price. A new price replaces an open
--   one (the old one is marked withdrawn). Only one open price per job.
-- * The customer approves or declines it. An approved price is copied to
--   repair_jobs.approved_price_ore.
-- * The repair may only start when the latest price is approved, or, when no
--   price was sent, the booking had a listed "from" price. A booking made with
--   "price on quote" therefore always needs an approved price first.
-- * When the latest price is declined, the shop can send a new price or hand
--   the device back without repair (the return step for that service type).
-- * Read: the same people who can read the job. No direct writes.
-- * No payment is taken (no payment provider yet).
-- =============================================================================

alter table public.repair_jobs
  add column approved_price_ore integer check (approved_price_ore is null or approved_price_ore >= 0);

create table public.repair_job_quotes (
  id          bigint generated always as identity primary key,
  job_id      uuid not null references public.repair_jobs (id) on delete cascade,
  amount_ore  integer not null check (amount_ore between 0 and 10000000),
  note        text check (char_length(note) <= 1000),
  status      text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'withdrawn')),
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  decided_by  uuid references auth.users (id) on delete set null,
  decided_at  timestamptz
);
create index repair_job_quotes_job_idx on public.repair_job_quotes (job_id, id);
create unique index repair_job_quotes_one_pending on public.repair_job_quotes (job_id) where status = 'pending';

alter table public.repair_job_quotes enable row level security;

create policy repair_job_quotes_select on public.repair_job_quotes
  for select to authenticated
  using (exists (
    select 1 from public.repair_jobs j
    where j.id = job_id
      and (j.customer_id = (select auth.uid()) or private.is_partner_member(j.partner_id) or (select private.is_admin()))
  ));

revoke all on public.repair_job_quotes from anon;
revoke insert, update, delete on public.repair_job_quotes from authenticated;

-- The step that hands the device back without a repair.
create function private.repair_job_return_step(p_type public.repair_service_type)
returns public.repair_job_status
language sql
immutable
set search_path = ''
as $$
  select case p_type
    when 'dropoff' then 'ready_for_collection'::public.repair_job_status
    when 'pickup' then 'out_for_delivery'::public.repair_job_status
    else 'completed'::public.repair_job_status
  end;
$$;

-- The status of the latest price for a job (null when none was sent).
create function private.repair_job_quote_status(p_job_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select q.status from public.repair_job_quotes q
   where q.job_id = p_job_id and q.status <> 'withdrawn'
   order by q.id desc limit 1;
$$;

create function public.send_repair_quote(p_job_id uuid, p_amount_ore integer, p_note text default null)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_job public.repair_jobs;
  v_id bigint;
begin
  select * into v_job from public.repair_jobs where id = p_job_id for update;
  if v_job.id is null or v_uid is null or not private.is_partner_member(v_job.partner_id) then
    raise exception 'job not found' using errcode = 'P0002';
  end if;
  if v_job.status not in ('device_received', 'technician_on_the_way') then
    raise exception 'no price can be sent from %', v_job.status using errcode = '22023', hint = 'transition';
  end if;
  if p_amount_ore is null or p_amount_ore < 0 or p_amount_ore > 10000000 then
    raise exception 'invalid amount' using errcode = '22023', hint = 'amount';
  end if;

  update public.repair_job_quotes set status = 'withdrawn'
   where job_id = p_job_id and status = 'pending';
  insert into public.repair_job_quotes (job_id, amount_ore, note, created_by)
  values (p_job_id, p_amount_ore, nullif(left(trim(coalesce(p_note, '')), 1000), ''), v_uid)
  returning id into v_id;
  perform private.write_audit_log('repair_job.quote_sent', 'repair_job', p_job_id::text,
    jsonb_build_object('quote_id', v_id, 'amount_ore', p_amount_ore));
  return v_id;
end;
$$;

create function public.answer_repair_quote(p_quote_id bigint, p_approve boolean)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_quote public.repair_job_quotes;
  v_job public.repair_jobs;
  v_status text := case when p_approve then 'approved' else 'declined' end;
begin
  select * into v_quote from public.repair_job_quotes where id = p_quote_id for update;
  if v_quote.id is not null then
    select * into v_job from public.repair_jobs where id = v_quote.job_id for update;
  end if;
  if v_quote.id is null or v_uid is null or v_job.customer_id is distinct from v_uid then
    raise exception 'price not found' using errcode = 'P0002';
  end if;
  if v_quote.status <> 'pending' or v_job.status not in ('device_received', 'technician_on_the_way') or p_approve is null then
    raise exception 'price already answered' using errcode = '22023', hint = 'answered';
  end if;

  update public.repair_job_quotes
     set status = v_status, decided_by = v_uid, decided_at = now()
   where id = p_quote_id;
  if p_approve then
    update public.repair_jobs set approved_price_ore = v_quote.amount_ore where id = v_job.id;
  end if;
  perform private.write_audit_log('repair_job.quote_' || v_status, 'repair_job', v_job.id::text,
    jsonb_build_object('quote_id', p_quote_id, 'amount_ore', v_quote.amount_ore));
  return v_status;
end;
$$;

-- Same as before, plus the price rules for partners (see the header).
create or replace function public.set_repair_job_status(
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
  v_quote text;
  v_allowed public.repair_job_status[];
begin
  select * into v_job from public.repair_jobs where id = p_job_id for update;
  if v_job.id is null or v_uid is null then
    raise exception 'job not found' using errcode = 'P0002';
  end if;

  if private.is_partner_member(v_job.partner_id) then
    v_kind := 'partner';
    v_allowed := private.repair_job_next(v_job.status, v_job.service_type);
    if v_job.status in ('device_received', 'technician_on_the_way') then
      v_quote := private.repair_job_quote_status(v_job.id);
      if v_quote is not distinct from 'declined' then
        v_allowed := array[private.repair_job_return_step(v_job.service_type)];
      elsif p_status = 'in_repair'
            and not (v_quote is not distinct from 'approved' or (v_quote is null and v_job.quoted_price_ore is not null)) then
        raise exception 'an approved price is needed first' using errcode = '22023', hint = 'quote';
      end if;
    end if;
    if not p_status = any (v_allowed) then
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
  -- An open price ends with the job's price step.
  update public.repair_job_quotes set status = 'withdrawn'
   where job_id = p_job_id and status = 'pending';
  insert into public.repair_job_status_history (job_id, status, changed_by, actor_kind, note, partner_id)
  values (p_job_id, p_status, v_uid, v_kind, v_note, v_job.partner_id);
  perform private.write_audit_log('repair_job.status', 'repair_job', p_job_id::text,
    jsonb_build_object('from', v_job.status, 'to', p_status, 'by', v_kind));
  return p_status;
end;
$$;

revoke execute on function private.repair_job_return_step(public.repair_service_type) from public, anon, authenticated;
revoke execute on function private.repair_job_quote_status(uuid) from public, anon, authenticated;
revoke execute on function public.send_repair_quote(uuid, integer, text) from public, anon;
revoke execute on function public.answer_repair_quote(bigint, boolean) from public, anon;
grant execute on function public.send_repair_quote(uuid, integer, text) to authenticated;
grant execute on function public.answer_repair_quote(bigint, boolean) to authenticated;
