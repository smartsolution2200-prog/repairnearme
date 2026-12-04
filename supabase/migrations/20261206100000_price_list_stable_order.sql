-- =============================================================================
-- RepairNearMe: stable order for partner_price_list()
--
-- The API returns at most 1,000 rows per request, so the app reads a shop's
-- price list in pages. Paging needs a fully fixed order: ties (same model,
-- repair and price) are now broken by model id, repair id and option.
-- Same columns, same access rules.
-- =============================================================================

create or replace function public.partner_price_list(p_partner_id uuid)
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
  order by b.sort_order, b.id, m.sort_order, m.name, m.id, c.sort_order, c.id, mp.price_ore, mp.variant
  limit 20000;
$$;
