-- =============================================================================
-- RepairNearMe: prices per device model (Phase 2, services and prices)
--
-- * device_models.series: optional grouping shown to customers
--   ("iPhone 15 Series", "Galaxy S Series"). The model catalogue stays
--   admin-managed.
-- * partner_model_prices: a partner's price for one repair on one model, with
--   an optional variant label chosen by the partner ("OLED", "Original").
--   Prices are set by partners, never by the platform.
-- * partner_services.price_from_ore follows the lowest active model price of
--   that repair, so search and "from" prices stay correct.
-- * public.partner_price_list(): public-safe price list of an approved partner.
-- Access: members read, owners and managers write, admins everything.
-- =============================================================================

alter table public.device_models
  add column series text check (series is null or char_length(series) between 1 and 60);

create table public.partner_model_prices (
  partner_id  uuid not null references public.partners (id) on delete cascade,
  model_id    uuid not null references public.device_models (id) on delete restrict,
  category_id uuid not null references public.service_categories (id) on delete restrict,
  variant     text not null default '' check (char_length(variant) <= 60 and variant = btrim(variant)),
  price_ore   integer not null check (price_ore between 0 and 10000000),
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (partner_id, model_id, category_id, variant)
);
create index partner_model_prices_model_id_idx on public.partner_model_prices (model_id);
create index partner_model_prices_category_idx on public.partner_model_prices (partner_id, category_id);

comment on column public.partner_model_prices.price_ore is
  'Price in øre (1 DKK = 100 øre), incl. VAT, for this repair on this model.';
comment on column public.partner_model_prices.variant is
  'Optional label set by the partner, e.g. a part quality ("OLED", "Original"). Empty = standard.';

create trigger partner_model_prices_set_updated_at
  before update on public.partner_model_prices
  for each row execute function private.set_updated_at();

alter table public.partner_model_prices enable row level security;

create policy partner_model_prices_select_member on public.partner_model_prices
  for select to authenticated
  using (private.is_partner_member(partner_id) or (select private.is_admin()));
create policy partner_model_prices_insert on public.partner_model_prices
  for insert to authenticated
  with check (private.is_partner_member(partner_id, array['owner', 'manager']::public.partner_member_role[]) or (select private.is_admin()));
create policy partner_model_prices_update on public.partner_model_prices
  for update to authenticated
  using (private.is_partner_member(partner_id, array['owner', 'manager']::public.partner_member_role[]) or (select private.is_admin()))
  with check (private.is_partner_member(partner_id, array['owner', 'manager']::public.partner_member_role[]) or (select private.is_admin()));
create policy partner_model_prices_delete on public.partner_model_prices
  for delete to authenticated
  using (private.is_partner_member(partner_id, array['owner', 'manager']::public.partner_member_role[]) or (select private.is_admin()));

revoke all on public.partner_model_prices from anon;

-- Keep the repair's "from" price equal to the lowest active model price.
-- Runs once per statement for every (partner, repair) the statement touched.
-- SECURITY DEFINER only to write partner_services for rows RLS already let
-- the caller change in partner_model_prices.
create function private.sync_partner_from_prices(p_pairs jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_min integer;
begin
  for r in
    select distinct (e->>'partner_id')::uuid as partner_id, (e->>'category_id')::uuid as category_id
    from jsonb_array_elements(p_pairs) e
  loop
    select min(price_ore) into v_min
    from public.partner_model_prices
    where partner_id = r.partner_id and category_id = r.category_id and active;
    if v_min is not null then
      insert into public.partner_services (partner_id, category_id, price_from_ore, active)
      values (r.partner_id, r.category_id, v_min, true)
      on conflict (partner_id, category_id)
        do update set price_from_ore = excluded.price_from_ore, active = true;
    else
      update public.partner_services set price_from_ore = null
      where partner_id = r.partner_id and category_id = r.category_id
        and exists (select 1 from public.partner_model_prices m
                    where m.partner_id = r.partner_id and m.category_id = r.category_id);
    end if;
  end loop;
end;
$$;
revoke all on function private.sync_partner_from_prices(jsonb) from public;

create function private.partner_model_prices_sync()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pairs jsonb := '[]'::jsonb;
begin
  if tg_op in ('INSERT', 'UPDATE') then
    v_pairs := v_pairs || coalesce((select jsonb_agg(distinct jsonb_build_object('partner_id', partner_id, 'category_id', category_id)) from new_rows), '[]'::jsonb);
  end if;
  if tg_op in ('UPDATE', 'DELETE') then
    v_pairs := v_pairs || coalesce((select jsonb_agg(distinct jsonb_build_object('partner_id', partner_id, 'category_id', category_id)) from old_rows), '[]'::jsonb);
  end if;
  perform private.sync_partner_from_prices(v_pairs);
  return null;
end;
$$;
revoke all on function private.partner_model_prices_sync() from public;

create trigger partner_model_prices_sync_ins
  after insert on public.partner_model_prices
  referencing new table as new_rows
  for each statement execute function private.partner_model_prices_sync();
create trigger partner_model_prices_sync_upd
  after update on public.partner_model_prices
  referencing old table as old_rows new table as new_rows
  for each statement execute function private.partner_model_prices_sync();
create trigger partner_model_prices_sync_del
  after delete on public.partner_model_prices
  referencing old table as old_rows
  for each statement execute function private.partner_model_prices_sync();

-- Public price list of one approved partner: active prices of active
-- catalogue entries only. Nothing for partners that are not approved.
create function public.partner_price_list(p_partner_id uuid)
returns table (
  brand_slug     text,
  brand_name_da  text,
  brand_name_en  text,
  device_type    text,
  series         text,
  model_slug     text,
  model_name     text,
  category_slug  text,
  variant        text,
  price_ore      integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select b.slug, b.name_da, b.name_en, dt.slug, m.series, m.slug, m.name, c.slug, mp.variant, mp.price_ore
  from public.partner_model_prices mp
  join public.partners p on p.id = mp.partner_id and p.status = 'approved'
  join public.device_models m on m.id = mp.model_id and m.active
  join public.brands b on b.id = m.brand_id and b.active
  join public.device_types dt on dt.id = m.device_type_id
  join public.service_categories c on c.id = mp.category_id and c.active
  where mp.partner_id = p_partner_id and mp.active
  order by b.sort_order, m.sort_order, m.name, c.sort_order, mp.price_ore
  limit 20000;
$$;

revoke execute on function public.partner_price_list(uuid) from public;
grant execute on function public.partner_price_list(uuid) to anon, authenticated;
