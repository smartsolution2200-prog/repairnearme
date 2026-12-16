-- Parts shop: browse by device (brand -> series -> model) and filter by part type.
--
-- * parts_browse_categories(): the category tree a shopper may walk. Customers
--   can only read selected categories directly (RLS), but to pick "Apple ->
--   iPhone -> iPhone 15 Pro" they also need the parents of what the admin
--   selected and the models under it. Returns nothing while the shop is not
--   ready (same rule as parts_catalog, admins see it in preview).
-- * parts_catalog_filtered(): parts_catalog plus p_any, a list of words of
--   which at least one must appear in the product (used for the part-type
--   filters: screen = "lcd assembly" or "oled assembly" ...).
-- Additive only: nothing existing is changed or dropped.

create function public.parts_browse_categories()
returns table (id text, parent_id text, name text, depth integer, "position" integer, selected boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with recursive
    sel as (select c.id from public.parts_categories c where c.selected and private.parts_shop_ready()),
    up as (
      select c.id, c.parent_id from public.parts_categories c join sel on sel.id = c.id
      union
      select p.id, p.parent_id from public.parts_categories p join up on up.parent_id = p.id
    ),
    down as (
      select c.id from public.parts_categories c join sel on sel.id = c.id
      union
      select k.id from public.parts_categories k join down on k.parent_id = down.id
    ),
    visible as (select up.id from up union select down.id from down)
  select c.id, c.parent_id, c.name, c.depth, c.position, c.selected
    from public.parts_categories c join visible v on v.id = c.id
   order by c.position
   limit 3000;
$$;

create function public.parts_catalog_filtered(p_q text default null, p_category text default null, p_any text[] default null,
                                              p_limit integer default 24, p_offset integer default 0)
returns table (id uuid, sku text, name text, manufacturer text, model text, image_url text,
               in_stock boolean, price_ore integer, price_ex_vat_ore integer, trade boolean, total_count bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s public.parts_shop_settings;
  v_words text[];
  v_any text[];
  v_selected text[];
  v_trade boolean := private.parts_is_trade();
begin
  if not private.parts_shop_ready() then
    return;
  end if;
  select * into s from public.parts_shop_settings where parts_shop_settings.id;
  select coalesce(array_agg(c.id), '{}') into v_selected from public.parts_categories c where c.selected;
  v_words := array_remove(regexp_split_to_array(lower(trim(coalesce(left(p_q, 100), ''))), '\s+'), '');
  select array_agg(lower(left(a, 40))) into v_any
    from (select a from unnest(coalesce(p_any, '{}')) a where trim(a) <> '' limit 20) x;
  return query
    select p.id, p.sku, p.name, p.manufacturer, p.model, p.image_url, p.in_stock,
           private.parts_price_ore(p.cost_cents, s, v_trade),
           round(private.parts_price_ore(p.cost_cents, s, v_trade)::numeric * 10000 / (10000 + s.vat_bp))::integer,
           v_trade, count(*) over ()
      from public.parts_products p
     where p.active and p.cost_cents > 0
       and p.category_ids && v_selected
       and (p_category is null or p_category = any (p.category_ids)
            or exists (select 1 from public.parts_categories c
                        where c.parent_id = p_category and c.id = any (p.category_ids)))
       and (v_any is null or exists (select 1 from unnest(v_any) a where position(a in p.haystack) > 0))
       and not exists (select 1 from unnest(v_words) w where position(w in p.haystack) = 0)
     order by p.in_stock desc, p.name, p.id
     limit least(greatest(coalesce(p_limit, 24), 1), 100)
    offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

revoke execute on function public.parts_browse_categories() from public;
revoke execute on function public.parts_catalog_filtered(text, text, text[], integer, integer) from public;
grant execute on function public.parts_browse_categories() to anon, authenticated, service_role;
grant execute on function public.parts_catalog_filtered(text, text, text[], integer, integer) to anon, authenticated, service_role;
