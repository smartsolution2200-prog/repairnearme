-- =============================================================================
-- RepairNearMe: commission rules (spec section 2.C admin "Commissions", section 8
-- "Build configurable commission calculations")
--
-- * commission_rules: percentage or fixed commission, for the whole platform,
--   one shop, one repair category, or one shop and category. A rule with start
--   and/or end dates is a time-limited (promotional) rule.
-- * The rule that applies is the most specific one: shop + category, then shop,
--   then category, then platform-wide. At the same level a dated rule beats an
--   undated one, then the newest wins.
-- * Only admins add and change rules (functions below, audit logged). Shop
--   owners and managers can read the rules that can apply to them (their own,
--   category and platform-wide), never another shop's.
-- * No payments are taken yet: these rules only configure and preview the
--   commission. Nothing is charged or paid out from them.
-- =============================================================================

create type public.commission_kind as enum ('percent', 'fixed');

create table public.commission_rules (
  id          uuid primary key default gen_random_uuid(),
  partner_id  uuid references public.partners (id) on delete cascade,
  category_id uuid references public.service_categories (id) on delete restrict,
  kind        public.commission_kind not null,
  -- Percent in basis points (1500 = 15 %), or a fixed amount in øre.
  percent_bp  integer check (percent_bp between 0 and 10000),
  fixed_ore   integer check (fixed_ore between 0 and 100000000),
  starts_on   date,
  ends_on     date,
  note        text check (char_length(note) <= 300),
  active      boolean not null default true,
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check ((kind = 'percent' and percent_bp is not null and fixed_ore is null)
      or (kind = 'fixed' and fixed_ore is not null and percent_bp is null)),
  check (ends_on is null or starts_on is null or ends_on >= starts_on)
);
-- One standing (undated) active rule per scope; dated rules may overlap.
create unique index commission_rules_scope_unique on public.commission_rules (
  coalesce(partner_id, '00000000-0000-0000-0000-000000000000'::uuid),
  coalesce(category_id, '00000000-0000-0000-0000-000000000000'::uuid)
) where active and starts_on is null and ends_on is null;
create index commission_rules_partner_idx on public.commission_rules (partner_id) where partner_id is not null;
create trigger commission_rules_set_updated_at
  before update on public.commission_rules
  for each row execute function private.set_updated_at();

alter table public.commission_rules enable row level security;
create policy commission_rules_select on public.commission_rules
  for select to authenticated
  using (
    (select private.is_admin())
    or (partner_id is null and exists (
          select 1 from public.partner_employees pe
          where pe.user_id = (select auth.uid()) and pe.active and pe.role in ('owner', 'manager')))
    or (partner_id is not null and private.is_partner_member(partner_id, array['owner', 'manager']::public.partner_member_role[]))
  );
revoke all on public.commission_rules from anon;
revoke insert, update, delete on public.commission_rules from authenticated;

-- The rule that applies to a shop and category on a day (null when none).
create function private.commission_rule_for(p_partner_id uuid, p_category_id uuid, p_on date)
returns public.commission_rules
language sql
stable
security definer
set search_path = ''
as $$
  select r.*
  from public.commission_rules r
  where r.active
    and (r.partner_id is null or r.partner_id = p_partner_id)
    and (r.category_id is null or r.category_id = p_category_id)
    and (r.starts_on is null or r.starts_on <= p_on)
    and (r.ends_on is null or r.ends_on >= p_on)
  order by (r.partner_id is not null) desc,
           (r.category_id is not null) desc,
           (r.starts_on is not null or r.ends_on is not null) desc,
           r.created_at desc, r.id
  limit 1;
$$;
revoke execute on function private.commission_rule_for(uuid, uuid, date) from public, anon;

-- Commission on an amount for a shop and category (admins, or the shop's owners
-- and managers). A fixed commission is never more than the amount.
create function public.commission_preview(p_partner_id uuid, p_category_id uuid, p_amount_ore integer, p_on date default null)
returns table (rule_id uuid, kind public.commission_kind, percent_bp integer, fixed_ore integer,
               commission_ore integer, partner_ore integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  r public.commission_rules;
  v integer;
begin
  if not ((select private.is_admin())
          or private.is_partner_member(p_partner_id, array['owner', 'manager']::public.partner_member_role[])) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_amount_ore is null or p_amount_ore < 0 or p_amount_ore > 100000000 then
    raise exception 'amount out of range' using errcode = '22023', hint = 'amount';
  end if;
  r := private.commission_rule_for(p_partner_id, p_category_id, coalesce(p_on, (now() at time zone 'Europe/Copenhagen')::date));
  if r.id is null then
    return;
  end if;
  v := case r.kind
         when 'percent' then round(p_amount_ore::numeric * r.percent_bp / 10000)::integer
         else least(r.fixed_ore, p_amount_ore)
       end;
  return query select r.id, r.kind, r.percent_bp, r.fixed_ore, v, p_amount_ore - v;
end;
$$;

-- Adds (p_rule_id null) or changes a rule. Admins only.
create function public.save_commission_rule(
  p_rule_id uuid, p_partner_id uuid, p_category_id uuid, p_kind public.commission_kind,
  p_percent_bp integer, p_fixed_ore integer, p_starts_on date, p_ends_on date, p_note text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_note text := nullif(btrim(regexp_replace(coalesce(p_note, ''), '\s+', ' ', 'g')), '');
begin
  if not (select private.is_admin()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_kind = 'percent' and (p_percent_bp is null or p_percent_bp not between 0 and 10000) then
    raise exception 'percent out of range' using errcode = '22023', hint = 'value';
  end if;
  if p_kind = 'fixed' and (p_fixed_ore is null or p_fixed_ore not between 0 and 100000000) then
    raise exception 'amount out of range' using errcode = '22023', hint = 'value';
  end if;
  if p_starts_on is not null and p_ends_on is not null and p_ends_on < p_starts_on then
    raise exception 'end before start' using errcode = '22023', hint = 'dates';
  end if;
  if char_length(v_note) > 300 then
    raise exception 'note too long' using errcode = '22023', hint = 'note';
  end if;
  if p_partner_id is not null and not exists (select 1 from public.partners where id = p_partner_id) then
    raise exception 'unknown shop' using errcode = 'P0002';
  end if;
  if p_category_id is not null and not exists (select 1 from public.service_categories where id = p_category_id) then
    raise exception 'unknown category' using errcode = 'P0002';
  end if;

  if p_rule_id is null then
    insert into public.commission_rules (partner_id, category_id, kind, percent_bp, fixed_ore, starts_on, ends_on, note, created_by)
    values (p_partner_id, p_category_id, p_kind,
            case when p_kind = 'percent' then p_percent_bp end,
            case when p_kind = 'fixed' then p_fixed_ore end,
            p_starts_on, p_ends_on, v_note, (select auth.uid()))
    returning id into v_id;
  else
    update public.commission_rules
       set partner_id = p_partner_id, category_id = p_category_id, kind = p_kind,
           percent_bp = case when p_kind = 'percent' then p_percent_bp end,
           fixed_ore = case when p_kind = 'fixed' then p_fixed_ore end,
           starts_on = p_starts_on, ends_on = p_ends_on, note = v_note
     where id = p_rule_id
    returning id into v_id;
    if v_id is null then
      raise exception 'unknown rule' using errcode = 'P0002';
    end if;
  end if;

  perform private.write_audit_log(case when p_rule_id is null then 'commission.created' else 'commission.updated' end,
    'commission_rule', v_id::text,
    jsonb_build_object('partner_id', p_partner_id, 'category_id', p_category_id, 'kind', p_kind,
                       'percent_bp', case when p_kind = 'percent' then p_percent_bp end,
                       'fixed_ore', case when p_kind = 'fixed' then p_fixed_ore end,
                       'starts_on', p_starts_on, 'ends_on', p_ends_on));
  return v_id;
end;
$$;

-- Switches a rule off (kept for history) or on again. Admins only.
create function public.set_commission_rule_active(p_rule_id uuid, p_active boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select private.is_admin()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.commission_rules set active = coalesce(p_active, false) where id = p_rule_id;
  if not found then
    raise exception 'unknown rule' using errcode = 'P0002';
  end if;
  perform private.write_audit_log(case when p_active then 'commission.switched_on' else 'commission.switched_off' end,
    'commission_rule', p_rule_id::text, '{}'::jsonb);
end;
$$;

revoke execute on function public.commission_preview(uuid, uuid, integer, date) from public, anon;
revoke execute on function public.save_commission_rule(uuid, uuid, uuid, public.commission_kind, integer, integer, date, date, text) from public, anon;
revoke execute on function public.set_commission_rule_active(uuid, boolean) from public, anon;
grant execute on function public.commission_preview(uuid, uuid, integer, date) to authenticated;
grant execute on function public.save_commission_rule(uuid, uuid, uuid, public.commission_kind, integer, integer, date, date, text) to authenticated;
grant execute on function public.set_commission_rule_active(uuid, boolean) to authenticated;
