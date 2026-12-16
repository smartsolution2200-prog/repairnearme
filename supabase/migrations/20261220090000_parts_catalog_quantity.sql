-- Parts shop: the catalogue also returns how many of each part the supplier
-- has in stock (parts_products.quantity), so the shop can show "12 på lager".
-- Both catalogue functions only gain an output column; filters and prices
-- are unchanged. The cost price stays hidden.

drop function public.parts_catalog_filtered(text, text, text[], integer, integer);

create function public.parts_catalog_filtered(p_q text default null, p_category text default null, p_any text[] default null,
                                              p_limit integer default 24, p_offset integer default 0)
returns table (id uuid, sku text, name text, manufacturer text, model text, image_url text,
               in_stock boolean, quantity integer, price_ore integer, price_ex_vat_ore integer, trade boolean, total_count bigint)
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
    select p.id, p.sku, p.name, p.manufacturer, p.model, p.image_url, p.in_stock, p.quantity,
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

revoke execute on function public.parts_catalog_filtered(text, text, text[], integer, integer) from public;
grant execute on function public.parts_catalog_filtered(text, text, text[], integer, integer) to anon, authenticated, service_role;

-- The same for parts_catalog (search, front page and order page).
drop function public.parts_catalog(text, text, uuid[], integer, integer);

create function public.parts_catalog(p_q text default null, p_category text default null, p_ids uuid[] default null,
                                     p_limit integer default 24, p_offset integer default 0)
returns table (id uuid, sku text, name text, manufacturer text, model text, image_url text,
               in_stock boolean, quantity integer, price_ore integer, price_ex_vat_ore integer, trade boolean, total_count bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s public.parts_shop_settings;
  v_words text[];
  v_selected text[];
  v_trade boolean := private.parts_is_trade();
begin
  if not private.parts_shop_ready() then
    return;
  end if;
  select * into s from public.parts_shop_settings where parts_shop_settings.id;
  select coalesce(array_agg(c.id), '{}') into v_selected from public.parts_categories c where c.selected;
  v_words := array_remove(regexp_split_to_array(lower(trim(coalesce(left(p_q, 100), ''))), '\s+'), '');
  return query
    select p.id, p.sku, p.name, p.manufacturer, p.model, p.image_url, p.in_stock, p.quantity,
           private.parts_price_ore(p.cost_cents, s, v_trade),
           round(private.parts_price_ore(p.cost_cents, s, v_trade)::numeric * 10000 / (10000 + s.vat_bp))::integer,
           v_trade, count(*) over ()
      from public.parts_products p
     where p.active and p.cost_cents > 0
       and p.category_ids && v_selected
       and (p_category is null or p_category = any (p.category_ids)
            or exists (select 1 from public.parts_categories c
                        where c.parent_id = p_category and c.id = any (p.category_ids)))
       and (p_ids is null or p.id = any (p_ids))
       and not exists (select 1 from unnest(v_words) w where position(w in p.haystack) = 0)
     order by p.in_stock desc, p.name, p.id
     limit least(greatest(coalesce(p_limit, 24), 1), 100)
    offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

revoke execute on function public.parts_catalog(text, text, uuid[], integer, integer) from public;
grant execute on function public.parts_catalog(text, text, uuid[], integer, integer) to anon, authenticated, service_role;
