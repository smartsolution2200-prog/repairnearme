-- =============================================================================
-- RepairNearMe: search by device model
--
-- public.partner_model_offers(): for a list of partners and one device model,
-- the public prices of approved partners for that model (each repair and
-- variant). Used by the search to keep only shops that list the model and to
-- show their exact prices.
-- =============================================================================

create function public.partner_model_offers(p_partner_ids uuid[], p_model_id uuid)
returns table (
  partner_id    uuid,
  category_slug text,
  variant       text,
  price_ore     integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select mp.partner_id, c.slug, mp.variant, mp.price_ore
  from public.partner_model_prices mp
  join public.partners p on p.id = mp.partner_id and p.status = 'approved'
  join public.device_models m on m.id = mp.model_id and m.active
  join public.service_categories c on c.id = mp.category_id and c.active
  where mp.partner_id = any (p_partner_ids[1:100])
    and mp.model_id = p_model_id
    and mp.active
  order by mp.partner_id, c.sort_order, mp.price_ore;
$$;

revoke execute on function public.partner_model_offers(uuid[], uuid) from public;
grant execute on function public.partner_model_offers(uuid[], uuid) to anon, authenticated;
