-- Admin: hide single parts from the webshop and set a price by hand.
-- Kept in its own table so the MobileSentrix sync (which rewrites
-- parts_products) can never undo either.

create table public.parts_product_overrides (
  product_id         uuid primary key references public.parts_products (id) on delete cascade,
  hidden             boolean not null default false,
  -- Price for private customers, incl. VAT. Null = automatic price.
  price_ore          integer check (price_ore between 100 and 10000000),
  -- Price for trade customers, ex VAT (what they see). Null = same as everyone else.
  trade_price_ex_ore integer check (trade_price_ex_ore between 100 and 10000000),
  updated_by         uuid references auth.users (id) on delete set null,
  updated_at         timestamptz not null default now()
);
create index parts_product_overrides_hidden_idx on public.parts_product_overrides (product_id) where hidden;
alter table public.parts_product_overrides owner to postgres;
-- Only reached through the functions below.
alter table public.parts_product_overrides enable row level security;
revoke all on public.parts_product_overrides from anon, authenticated;

-- The price a customer pays, incl. VAT: the manual price, else the automatic one.
create function private.parts_sell_ore(p_id uuid, p_cost_cents integer, s public.parts_shop_settings, p_trade boolean)
returns integer language sql stable set search_path to '' as $$
  select coalesce(
    (select case when p_trade and o.trade_price_ex_ore is not null
                 then round(o.trade_price_ex_ore::numeric * (10000 + s.vat_bp) / 10000)::integer
                 else o.price_ore end
       from public.parts_product_overrides o where o.product_id = p_id),
    private.parts_price_ore(p_cost_cents, s, p_trade));
$$;
alter function private.parts_sell_ore(uuid, integer, public.parts_shop_settings, boolean) owner to postgres;
revoke all on function private.parts_sell_ore(uuid, integer, public.parts_shop_settings, boolean) from public, anon, authenticated;

-- Listing, search and category pages: hidden parts only show for admins.
CREATE OR REPLACE FUNCTION public.parts_catalog_filtered(p_q text DEFAULT NULL::text, p_category text DEFAULT NULL::text, p_any text[] DEFAULT NULL::text[], p_limit integer DEFAULT 24, p_offset integer DEFAULT 0)
 RETURNS TABLE(id uuid, sku text, name text, manufacturer text, model text, image_url text, in_stock boolean, quantity integer, price_ore integer, price_ex_vat_ore integer, trade boolean, total_count bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET enable_seqscan TO 'off'
AS $function$
declare
  s public.parts_shop_settings;
  v_words text[];
  v_long text;
  v_any text[];
  v_selected text[];
  v_cats text[] := private.parts_category_set(p_category);
  v_trade boolean := private.parts_is_trade();
  v_limit integer := least(greatest(coalesce(p_limit, 24), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_total bigint;
  v_where text;
begin
  if not private.parts_shop_ready() then
    return;
  end if;
  select * into s from public.parts_shop_settings where parts_shop_settings.id;
  select coalesce(array_agg(c.id), '{}') into v_selected from public.parts_categories c where c.selected;
  v_words := array_remove(regexp_split_to_array(lower(trim(coalesce(left(p_q, 100), ''))), '\s+'), '');
  -- The longest word goes through the trigram index; the others are checked on those rows.
  select w into v_long from unnest(v_words) w order by length(w) desc limit 1;
  select array_agg(lower(left(a, 40))) into v_any
    from (select a from unnest(coalesce(p_any, '{}')) a where trim(a) <> '' limit 20) x;
  -- Built as text so every call gets a plan for its own words and category
  -- (trigram index for a rare word, a plain scan for a common one). All values
  -- go in through format(%L).
  v_where := format(
    $w$ where p.active and p.cost_cents > 0 and p.category_ids && %L::text[] %s %s %s %s %s $w$,
    v_selected,
    case when v_cats is not null then format(' and p.category_ids && %L::text[]', v_cats) else '' end,
    case when v_long is not null then format(' and p.haystack like %L', private.parts_like(v_long)) else '' end,
    case when v_any is not null then format(' and exists (select 1 from unnest(%L::text[]) a where position(a in p.haystack) > 0)', v_any) else '' end,
    case when cardinality(v_words) > 1 then format(' and not exists (select 1 from unnest(%L::text[]) w where position(w in p.haystack) = 0)', v_words) else '' end,
    case when not private.is_admin() then ' and not exists (select 1 from public.parts_product_overrides o where o.product_id = p.id and o.hidden)' else '' end);
  -- Count first, then fetch and price only the page (top-N sort, no window over every match).
  execute 'select count(*) from public.parts_products p' || v_where into v_total;
  if v_total = 0 then
    return;
  end if;
  return query execute format(
    $q$select p.id, p.sku, p.name, p.manufacturer, p.model, p.image_url, p.in_stock, p.quantity,
              private.parts_sell_ore(p.id, p.cost_cents, $1, $2),
              round(private.parts_sell_ore(p.id, p.cost_cents, $1, $2)::numeric * 10000 / (10000 + ($1).vat_bp))::integer,
              $2, $3
         from (select p.id, p.in_stock, p.name from public.parts_products p %s
                order by p.in_stock desc, p.name, p.id limit %s offset %s) pg
         join public.parts_products p on p.id = pg.id
        order by pg.in_stock desc, pg.name, pg.id$q$, v_where, v_limit, v_offset)
    using s, v_trade, v_total;
end;
$function$

;

-- Cart, checkout and orders: hidden parts cannot be bought by anyone.
CREATE OR REPLACE FUNCTION public.parts_catalog(p_q text DEFAULT NULL::text, p_category text DEFAULT NULL::text, p_ids uuid[] DEFAULT NULL::uuid[], p_limit integer DEFAULT 24, p_offset integer DEFAULT 0)
 RETURNS TABLE(id uuid, sku text, name text, manufacturer text, model text, image_url text, in_stock boolean, quantity integer, price_ore integer, price_ex_vat_ore integer, trade boolean, total_count bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  s public.parts_shop_settings;
  v_trade boolean := private.parts_is_trade();
begin
  if p_ids is null then
    return query select * from public.parts_catalog_filtered(p_q, p_category, null, p_limit, p_offset);
    return;
  end if;
  -- Given parts (cart, checkout, order): price exactly these.
  if not private.parts_shop_ready() then
    return;
  end if;
  select * into s from public.parts_shop_settings where parts_shop_settings.id;
  return query
    select p.id, p.sku, p.name, p.manufacturer, p.model, p.image_url, p.in_stock, p.quantity,
           private.parts_sell_ore(p.id, p.cost_cents, s, v_trade),
           round(private.parts_sell_ore(p.id, p.cost_cents, s, v_trade)::numeric * 10000 / (10000 + s.vat_bp))::integer,
           v_trade, count(*) over ()
      from public.parts_products p
     where p.id = any (p_ids) and p.active and p.cost_cents > 0
       and not exists (select 1 from public.parts_product_overrides o where o.product_id = p.id and o.hidden)
       and p.category_ids && (select coalesce(array_agg(c.id), '{}') from public.parts_categories c where c.selected)
     order by p.in_stock desc, p.name, p.id
     limit least(greatest(coalesce(p_limit, 24), 1), 100);
end;
$function$

;

create function public.admin_set_part_hidden(p_id uuid, p_hidden boolean)
returns void language plpgsql security definer set search_path to '' as $$
declare
  v_old boolean;
  v_name text;
begin
  if not private.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select p.name into v_name from public.parts_products p where p.id = p_id for update;
  if v_name is null then
    raise exception 'product not found' using errcode = 'P0002';
  end if;
  select o.hidden into v_old from public.parts_product_overrides o where o.product_id = p_id;
  if coalesce(v_old, false) = coalesce(p_hidden, false) then
    return;
  end if;
  insert into public.parts_product_overrides (product_id, hidden, updated_by)
  values (p_id, p_hidden, (select auth.uid()))
  on conflict (product_id) do update set hidden = excluded.hidden, updated_by = excluded.updated_by, updated_at = now();
  perform private.write_audit_log(case when p_hidden then 'parts_product.hide' else 'parts_product.unhide' end,
    'parts_products', p_id::text, jsonb_build_object('name', v_name));
end;
$$;

-- Both null = back to the automatic price.
create function public.admin_set_part_price(p_id uuid, p_price_ore integer, p_trade_ex_ore integer)
returns void language plpgsql security definer set search_path to '' as $$
declare
  o public.parts_product_overrides;
  v_name text;
begin
  if not private.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select p.name into v_name from public.parts_products p where p.id = p_id for update;
  if v_name is null then
    raise exception 'product not found' using errcode = 'P0002';
  end if;
  select * into o from public.parts_product_overrides x where x.product_id = p_id;
  if o.price_ore is not distinct from p_price_ore and o.trade_price_ex_ore is not distinct from p_trade_ex_ore then
    return;
  end if;
  insert into public.parts_product_overrides (product_id, price_ore, trade_price_ex_ore, updated_by)
  values (p_id, p_price_ore, p_trade_ex_ore, (select auth.uid()))
  on conflict (product_id) do update set price_ore = excluded.price_ore, trade_price_ex_ore = excluded.trade_price_ex_ore,
    updated_by = excluded.updated_by, updated_at = now();
  perform private.write_audit_log('parts_product.price', 'parts_products', p_id::text,
    jsonb_build_object('name', v_name,
      'from', jsonb_build_object('price_ore', o.price_ore, 'trade_price_ex_ore', o.trade_price_ex_ore),
      'to', jsonb_build_object('price_ore', p_price_ore, 'trade_price_ex_ore', p_trade_ex_ore)));
end;
$$;

-- For the admin bar (p_ids) and the lists on /admin/parts (p_list: 'hidden' or 'priced').
create function public.admin_part_overrides(p_ids uuid[] default null, p_list text default null)
returns table (id uuid, sku text, name text, hidden boolean, price_ore integer, trade_price_ex_ore integer,
               auto_ore integer, cost_ore integer, total_count bigint)
language plpgsql stable security definer set search_path to '' as $$
declare
  s public.parts_shop_settings;
begin
  if not private.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into s from public.parts_shop_settings x where x.id;
  return query
    select p.id, p.sku, p.name, coalesce(o.hidden, false), o.price_ore, o.trade_price_ex_ore,
           private.parts_price_ore(p.cost_cents, s, false),
           -- What we pay MobileSentrix, in kr incl. VAT, to compare with the selling price.
           ceil(p.cost_cents * s.eur_dkk * (10000 + s.vat_bp) / 10000)::integer,
           count(*) over ()
      from public.parts_products p
      left join public.parts_product_overrides o on o.product_id = p.id
     where case when p_ids is not null then p.id = any (p_ids)
                when p_list = 'hidden' then o.hidden
                when p_list = 'priced' then o.price_ore is not null or o.trade_price_ex_ore is not null
                else false end
     order by o.updated_at desc nulls last, p.name
     limit 200;
end;
$$;

alter function public.admin_set_part_hidden(uuid, boolean) owner to postgres;
alter function public.admin_set_part_price(uuid, integer, integer) owner to postgres;
alter function public.admin_part_overrides(uuid[], text) owner to postgres;
revoke all on function public.admin_set_part_hidden(uuid, boolean) from public, anon;
revoke all on function public.admin_set_part_price(uuid, integer, integer) from public, anon;
revoke all on function public.admin_part_overrides(uuid[], text) from public, anon;
grant execute on function public.admin_set_part_hidden(uuid, boolean) to authenticated;
grant execute on function public.admin_set_part_price(uuid, integer, integer) to authenticated;
grant execute on function public.admin_part_overrides(uuid[], text) to authenticated;

notify pgrst, 'reload schema';
