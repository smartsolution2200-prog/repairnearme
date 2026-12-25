-- =============================================================================
-- Standard phone prices only for shops that do those repairs
--
-- Every new shop used to get the whole standard price list, which also switched
-- on all electronics repairs. Now that every trade can join, a plumber would be
-- shown for phone repairs. The standard prices now come with the trades ticked in
-- the application, and "send to all shops" only reaches shops that offer the repair.
-- Shops that are already here keep their repairs and prices.
-- =============================================================================

drop trigger partners_default_prices on public.partners;
drop function private.partner_default_prices_on_insert();

create or replace function public.set_application_trades(p_partner_id uuid, p_category_slugs text[], p_radius_km numeric)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if not private.is_partner_member(p_partner_id, array['owner']::public.partner_member_role[])
     or not exists (select 1 from public.partners where id = p_partner_id and status = 'pending') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  insert into public.partner_services (partner_id, category_id, active)
  select p_partner_id, c.id, true from public.service_categories c
   where c.active and c.slug = any (p_category_slugs)
  on conflict (partner_id, category_id) do update set active = true;
  get diagnostics v_count = row_count;
  -- The standard prices, only for the device repairs that were ticked.
  insert into public.partner_model_prices (partner_id, model_id, category_id, variant, price_ore, active)
  select p_partner_id, d.model_id, d.category_id, d.variant, d.price_ore, true
    from public.default_model_prices d
    join public.device_models m on m.id = d.model_id and m.active
    join public.service_categories c on c.id = d.category_id
   where d.active and c.active and c.slug = any (p_category_slugs)
  on conflict do nothing;
  if p_radius_km between 1 and 500
     and not exists (select 1 from public.service_areas where partner_id = p_partner_id) then
    insert into public.service_areas (partner_id, center, radius_km)
    select p_partner_id, l.location, p_radius_km from public.partner_locations l
     where l.partner_id = p_partner_id limit 1;
  end if;
  return v_count;
end;
$$;

create or replace function public.apply_default_prices(p_partner_id uuid, p_mode text)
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
      where d.active and (p.id = p_partner_id or (p_partner_id is null and exists (
        select 1 from public.partner_services s
         where s.partner_id = p.id and s.category_id = d.category_id and s.active)))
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
      where d.active and (p.id = p_partner_id or (p_partner_id is null and exists (
        select 1 from public.partner_services s
         where s.partner_id = p.id and s.category_id = d.category_id and s.active)))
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
