-- Spare parts shop: how many sellable products each category holds, so the
-- shop only offers brands and models that actually have parts. Same rules as
-- parts_catalog (active, priced, in a ticked category). Read only. Returns
-- name and parent too: customers may only read ticked categories directly,
-- and brands/models usually sit above or below the ticked ones.
create function public.parts_category_counts()
returns table (id text, name text, parent_id text, products bigint, image_url text)
language sql
stable
security definer
set search_path = ''
as $$
  select k.id, k.name, k.parent_id, count(*),
         (array_agg(p.image_url order by p.in_stock desc, p.name) filter (where p.image_url is not null))[1]
    from public.parts_products p
   cross join lateral unnest(p.category_ids) as c(id)
    join public.parts_categories k on k.id = c.id
   where private.parts_shop_ready()
     and p.active and p.cost_cents > 0
     and p.category_ids && (select coalesce(array_agg(x.id), '{}') from public.parts_categories x where x.selected)
   group by k.id, k.name, k.parent_id, k.position
   order by k.position, k.id;
$$;

revoke all on function public.parts_category_counts() from public;
grant execute on function public.parts_category_counts() to anon, authenticated;


-- Part types for the shop's filter chips (screen, battery, ...), matched on
-- the product name. Unknown types match nothing.
create function private.parts_type_pattern(p_type text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_type
    when 'screen' then '(lcd|oled|display|screen|digitizer)'
    when 'battery' then 'batter'
    when 'back' then '(back cover|back glass|back housing|housing|frame)'
    when 'camera' then 'camera'
    when 'charging' then '(charging|charger|dock|port)'
    when 'small' then '(flex|speaker|button|sim|vibrat|microphone|ic )'
    else '^$never'
  end;
$$;

drop function public.parts_catalog(text, text, uuid[], integer, integer);

create function public.parts_catalog(p_q text default null, p_category text default null, p_ids uuid[] default null,
                                     p_limit integer default 24, p_offset integer default 0, p_type text default null)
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
       and (p_ids is null or p.id = any (p_ids))
       and (p_type is null or p.haystack ~ private.parts_type_pattern(p_type))
       and not exists (select 1 from unnest(v_words) w where position(w in p.haystack) = 0)
     order by p.in_stock desc, p.name, p.id
     limit least(greatest(coalesce(p_limit, 24), 1), 100)
    offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

revoke execute on function public.parts_catalog(text, text, uuid[], integer, integer, text) from public;
grant execute on function public.parts_catalog(text, text, uuid[], integer, integer, text) to anon, authenticated, service_role;
