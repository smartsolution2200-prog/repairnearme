-- =============================================================================
-- RepairNearMe: standard (default) price list
--
-- * default_model_prices: one platform price list per model, repair and
--   variant. Admins edit it (one price, or in bulk: %, +/- kr or a fixed price
--   for a whole device type, brand or repair).
-- * A new shop starts with these prices (trigger on partners insert). Shops
--   can change or switch off their own prices as before.
-- * public.apply_default_prices(shop or all shops, 'missing' | 'replace'):
--   admins push the standard list to shops; a shop's owner/manager can fill
--   in the prices it is missing for its own shop.
-- * public.copy_partner_prices_to_default(shop): admin makes a shop's active
--   price list the new standard list.
-- Prices are in øre, incl. VAT. Nothing here is hardcoded: values live in the table.
-- =============================================================================

create table public.default_model_prices (
  model_id    uuid not null references public.device_models (id) on delete cascade,
  category_id uuid not null references public.service_categories (id) on delete restrict,
  variant     text not null default '' check (char_length(variant) <= 60 and variant = btrim(variant)),
  price_ore   integer not null check (price_ore between 0 and 10000000),
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (model_id, category_id, variant)
);
create index default_model_prices_category_idx on public.default_model_prices (category_id);

comment on table public.default_model_prices is
  'Standard price list: new shops start with it; admins can push it to shops. Øre incl. VAT.';

create trigger default_model_prices_set_updated_at
  before update on public.default_model_prices
  for each row execute function private.set_updated_at();

alter table public.default_model_prices enable row level security;

-- Shops may look at the standard list; only admins change it.
create policy default_model_prices_select on public.default_model_prices
  for select to authenticated using (true);
create policy default_model_prices_admin_insert on public.default_model_prices
  for insert to authenticated with check ((select private.is_admin()));
create policy default_model_prices_admin_update on public.default_model_prices
  for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy default_model_prices_admin_delete on public.default_model_prices
  for delete to authenticated using ((select private.is_admin()));

revoke all on public.default_model_prices from anon;
grant select, insert, update, delete on public.default_model_prices to authenticated;

-- ---------------------------------------------------------------------------
-- New shop: start with the standard prices of active models.
-- SECURITY DEFINER: the new shop has no members yet when the row is inserted.
-- ---------------------------------------------------------------------------
create function private.partner_default_prices_on_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.partner_model_prices (partner_id, model_id, category_id, variant, price_ore, active)
  select new.id, d.model_id, d.category_id, d.variant, d.price_ore, true
  from public.default_model_prices d
  join public.device_models m on m.id = d.model_id and m.active
  where d.active
  on conflict do nothing;
  return null;
end;
$$;
revoke all on function private.partner_default_prices_on_insert() from public;

create trigger partners_default_prices
  after insert on public.partners
  for each row execute function private.partner_default_prices_on_insert();

-- ---------------------------------------------------------------------------
-- Push the standard list to one shop or (admin, p_partner_id null) all shops.
-- 'missing': add only prices the shop does not have yet (its own prices win).
-- 'replace': overwrite the shop's price for every standard row (switches it on).
-- Returns the number of shop prices added or changed.
-- ---------------------------------------------------------------------------
create function public.apply_default_prices(p_partner_id uuid, p_mode text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin boolean := (select private.is_admin());
  v_count integer;
begin
  if p_mode not in ('missing', 'replace') then
    raise exception 'mode must be missing or replace' using errcode = '22023';
  end if;
  if not v_admin then
    if p_partner_id is null or p_mode <> 'missing'
       or not private.is_partner_member(p_partner_id, array['owner', 'manager']::public.partner_member_role[]) then
      raise exception 'not allowed' using errcode = '42501';
    end if;
  end if;

  if p_mode = 'missing' then
    with ins as (
      insert into public.partner_model_prices (partner_id, model_id, category_id, variant, price_ore, active)
      select p.id, d.model_id, d.category_id, d.variant, d.price_ore, true
      from public.partners p
      cross join public.default_model_prices d
      join public.device_models m on m.id = d.model_id and m.active
      where d.active and (p_partner_id is null or p.id = p_partner_id)
      on conflict do nothing
      returning 1
    )
    select count(*) into v_count from ins;
  else
    with up as (
      insert into public.partner_model_prices (partner_id, model_id, category_id, variant, price_ore, active)
      select p.id, d.model_id, d.category_id, d.variant, d.price_ore, true
      from public.partners p
      cross join public.default_model_prices d
      join public.device_models m on m.id = d.model_id and m.active
      where d.active and (p_partner_id is null or p.id = p_partner_id)
      on conflict (partner_id, model_id, category_id, variant)
        do update set price_ore = excluded.price_ore, active = true
        where public.partner_model_prices.price_ore is distinct from excluded.price_ore
           or not public.partner_model_prices.active
      returning 1
    )
    select count(*) into v_count from up;
  end if;
  return v_count;
end;
$$;
revoke all on function public.apply_default_prices(uuid, text) from public, anon;
grant execute on function public.apply_default_prices(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Admin: make one shop's active prices the standard list (adds and updates;
-- standard rows the shop does not have are kept).
-- ---------------------------------------------------------------------------
create function public.copy_partner_prices_to_default(p_partner_id uuid)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_count integer;
begin
  if not (select private.is_admin()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  with up as (
    insert into public.default_model_prices (model_id, category_id, variant, price_ore, active)
    select model_id, category_id, variant, price_ore, true
    from public.partner_model_prices
    where partner_id = p_partner_id and active
    on conflict (model_id, category_id, variant)
      do update set price_ore = excluded.price_ore, active = true
    returning 1
  )
  select count(*) into v_count from up;
  return v_count;
end;
$$;
revoke all on function public.copy_partner_prices_to_default(uuid) from public, anon;
grant execute on function public.copy_partner_prices_to_default(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Admin: change many standard prices at once. Filters are optional (null = all).
-- p_mode: 'percent' (p_value = +/- %), 'add' (p_value = +/- kr), 'set' (p_value = kr).
-- p_end_9: round the result to whole kroner ending in 9 (e.g. 1.099 kr).
-- Results are kept between 0 and 100.000 kr. Returns the number of prices changed.
-- ---------------------------------------------------------------------------
create function public.bulk_update_default_prices(
  p_device_type text, p_brand text, p_category uuid, p_mode text, p_value numeric, p_end_9 boolean default false
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_count integer;
begin
  if not (select private.is_admin()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_mode not in ('percent', 'add', 'set') or p_value is null
     or (p_mode = 'percent' and p_value not between -90 and 500)
     or (p_mode = 'add' and abs(p_value) > 100000)
     or (p_mode = 'set' and p_value not between 0 and 100000) then
    raise exception 'invalid change' using errcode = '22023';
  end if;

  with target as (
    select d.model_id, d.category_id, d.variant, d.price_ore
    from public.default_model_prices d
    join public.device_models m on m.id = d.model_id
    join public.device_types t on t.id = m.device_type_id
    join public.brands b on b.id = m.brand_id
    where (p_device_type is null or t.slug = p_device_type)
      and (p_brand is null or b.slug = p_brand)
      and (p_category is null or d.category_id = p_category)
  ),
  calc as (
    select model_id, category_id, variant,
           case p_mode
             when 'percent' then price_ore * (1 + p_value / 100)
             when 'add' then price_ore + p_value * 100
             else p_value * 100
           end as raw
    from target
  ),
  rounded as (
    select model_id, category_id, variant,
           least(10000000, greatest(0,
             case when p_end_9 and raw >= 1000
                  then (round((round(raw / 100) + 1) / 10) * 10 - 1) * 100
                  else round(raw / 100) * 100
             end))::integer as price_ore
    from calc
  ),
  up as (
    update public.default_model_prices d set price_ore = r.price_ore
    from rounded r
    where d.model_id = r.model_id and d.category_id = r.category_id and d.variant = r.variant
      and d.price_ore <> r.price_ore
    returning 1
  )
  select count(*) into v_count from up;
  return v_count;
end;
$$;
revoke all on function public.bulk_update_default_prices(text, text, uuid, text, numeric, boolean) from public, anon;
grant execute on function public.bulk_update_default_prices(text, text, uuid, text, numeric, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- Admin list with names, in a fixed order, one page at a time.
-- ---------------------------------------------------------------------------
create function public.default_price_list(
  p_device_type text, p_brand text, p_category uuid, p_search text, p_limit integer, p_offset integer
)
returns table (
  model_id uuid, category_id uuid, variant text, price_ore integer, active boolean,
  model_name text, series text, brand_name text, device_type_name text, category_name text, total bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  select d.model_id, d.category_id, d.variant, d.price_ore, d.active,
         m.name, m.series, b.name_da, t.name_da, c.name_da, count(*) over ()
  from public.default_model_prices d
  join public.device_models m on m.id = d.model_id
  join public.device_types t on t.id = m.device_type_id
  join public.brands b on b.id = m.brand_id
  join public.service_categories c on c.id = d.category_id
  where (p_device_type is null or t.slug = p_device_type)
    and (p_brand is null or b.slug = p_brand)
    and (p_category is null or d.category_id = p_category)
    and (p_search is null or m.name ilike '%' || replace(replace(p_search, '%', ''), '_', '') || '%')
  order by t.sort_order, b.sort_order, m.sort_order, m.name, c.sort_order, d.variant, d.model_id, d.category_id
  limit least(greatest(coalesce(p_limit, 100), 1), 200) offset greatest(coalesce(p_offset, 0), 0);
$$;
revoke all on function public.default_price_list(text, text, uuid, text, integer, integer) from public, anon;
grant execute on function public.default_price_list(text, text, uuid, text, integer, integer) to authenticated;
