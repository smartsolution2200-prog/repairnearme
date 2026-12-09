-- =============================================================================
-- RepairNearMe: commission on completed repairs (spec section 2.C "Commissions",
-- section 8 "Build configurable commission calculations")
--
-- * When a repair job becomes 'completed', one commission entry is written for
--   it, using the commission rule that applies on that day (Copenhagen time).
--   The rule's values are copied, so later rule changes don't alter history.
-- * The base amount is the approved price, else the booking's listed price.
--   Without a price a percent commission can't be worked out: the entry is kept
--   with commission_ore null so the admin sees it needs a price.
-- * No money moves here. Customers pay the shop directly; RepairNearMe sends
--   each shop an invoice for its monthly commission. An admin marks a shop's
--   month as invoiced and as paid, by hand, once that really happened.
-- * Read: admins, and the shop's owners and managers for their own entries.
--   No direct writes.
-- =============================================================================

create table public.commission_entries (
  id             uuid primary key default gen_random_uuid(),
  job_id         uuid not null unique references public.repair_jobs (id) on delete restrict,
  partner_id     uuid not null references public.partners (id) on delete restrict,
  category_id    uuid not null references public.service_categories (id) on delete restrict,
  completed_on   date not null,
  base_ore       integer check (base_ore is null or base_ore >= 0),
  rule_id        uuid references public.commission_rules (id) on delete set null,
  kind           public.commission_kind,
  percent_bp     integer,
  fixed_ore      integer,
  commission_ore integer check (commission_ore is null or commission_ore >= 0),
  invoiced_at    timestamptz,
  paid_at        timestamptz,
  created_at     timestamptz not null default now()
);
create index commission_entries_partner_idx on public.commission_entries (partner_id, completed_on desc);
create index commission_entries_month_idx on public.commission_entries (completed_on);

alter table public.commission_entries enable row level security;
create policy commission_entries_select on public.commission_entries
  for select to authenticated
  using (
    (select private.is_admin())
    or private.is_partner_member(partner_id, array['owner', 'manager']::public.partner_member_role[])
  );
revoke all on public.commission_entries from anon;
revoke insert, update, delete on public.commission_entries from authenticated;

-- Commission on an amount under a rule (null when it can't be worked out).
create function private.commission_amount(r public.commission_rules, p_amount_ore integer)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case
    when r.id is null then null
    when r.kind = 'percent' then case when p_amount_ore is null then null
                                      else round(p_amount_ore::numeric * r.percent_bp / 10000)::integer end
    when p_amount_ore is null then r.fixed_ore
    else least(r.fixed_ore, p_amount_ore)
  end;
$$;
revoke execute on function private.commission_amount(public.commission_rules, integer) from public, anon, authenticated;

create function private.record_commission_entry()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_on date := (now() at time zone 'Europe/Copenhagen')::date;
  v_base integer := coalesce(new.approved_price_ore, new.quoted_price_ore);
  r public.commission_rules;
begin
  r := private.commission_rule_for(new.partner_id, new.category_id, v_on);
  insert into public.commission_entries
    (job_id, partner_id, category_id, completed_on, base_ore, rule_id, kind, percent_bp, fixed_ore, commission_ore)
  values (new.id, new.partner_id, new.category_id, v_on, v_base, r.id, r.kind, r.percent_bp, r.fixed_ore,
          private.commission_amount(r, v_base))
  on conflict (job_id) do nothing;
  return new;
end;
$$;
revoke execute on function private.record_commission_entry() from public, anon, authenticated;

create trigger repair_jobs_record_commission
  after update of status on public.repair_jobs
  for each row
  when (new.status = 'completed' and old.status is distinct from 'completed')
  execute function private.record_commission_entry();

-- Jobs completed before this migration get their entry now (rule of today).
insert into public.commission_entries
  (job_id, partner_id, category_id, completed_on, base_ore, rule_id, kind, percent_bp, fixed_ore, commission_ore)
select j.id, j.partner_id, j.category_id, (j.status_changed_at at time zone 'Europe/Copenhagen')::date,
       coalesce(j.approved_price_ore, j.quoted_price_ore), r.id, r.kind, r.percent_bp, r.fixed_ore,
       private.commission_amount(r, coalesce(j.approved_price_ore, j.quoted_price_ore))
from public.repair_jobs j
cross join lateral private.commission_rule_for(j.partner_id, j.category_id,
  (j.status_changed_at at time zone 'Europe/Copenhagen')::date) r
where j.status = 'completed'
on conflict (job_id) do nothing;

-- Marks one shop's month as invoiced or paid (or undoes it). Admins only.
-- p_step: 'invoiced' or 'paid'. p_done false clears it.
create function public.mark_commission_month(p_partner_id uuid, p_month date, p_step text, p_done boolean)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_from date := date_trunc('month', p_month)::date;
  v_to date := (date_trunc('month', p_month) + interval '1 month')::date;
  v_count integer;
begin
  if not (select private.is_admin()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_step not in ('invoiced', 'paid') or p_partner_id is null or p_month is null then
    raise exception 'bad request' using errcode = '22023';
  end if;
  if p_step = 'invoiced' then
    update public.commission_entries
       set invoiced_at = case when p_done then coalesce(invoiced_at, now()) end,
           paid_at = case when p_done then paid_at end
     where partner_id = p_partner_id and completed_on >= v_from and completed_on < v_to;
  else
    update public.commission_entries
       set paid_at = case when p_done then coalesce(paid_at, now()) end,
           invoiced_at = case when p_done then coalesce(invoiced_at, now()) else invoiced_at end
     where partner_id = p_partner_id and completed_on >= v_from and completed_on < v_to;
  end if;
  get diagnostics v_count = row_count;
  perform private.write_audit_log('commission.month_' || p_step || case when p_done then '' else '_undone' end,
    'partner', p_partner_id::text, jsonb_build_object('month', to_char(v_from, 'YYYY-MM'), 'entries', v_count));
  return v_count;
end;
$$;
revoke execute on function public.mark_commission_month(uuid, date, text, boolean) from public, anon;
grant execute on function public.mark_commission_month(uuid, date, text, boolean) to authenticated;
