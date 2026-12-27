-- Product pages in the webshop: the supplier's description as plain text and a
-- few details, and one function that returns everything the page shows.
alter table public.parts_products
  -- Null = not asked for yet; '' = the supplier has none.
  add column description text check (char_length(description) <= 4000),
  add column details jsonb not null default '{}' check (jsonb_typeof(details) = 'object');

-- Price, stock and visibility come from parts_catalog, so the page can never show
-- a hidden item or another price than the cart. Nothing about what it cost us.
create function public.parts_product(p_id uuid)
returns table (id uuid, sku text, name text, manufacturer text, model text, image_url text, in_stock boolean, quantity integer,
               price_ore integer, price_ex_vat_ore integer, trade boolean, own boolean, description text, details jsonb, category_id text)
language sql stable security definer set search_path = '' as $$
  select k.id, k.sku, k.name, k.manufacturer, k.model, k.image_url, k.in_stock, k.quantity,
         k.price_ore, k.price_ex_vat_ore, k.trade, p.supplier_id like 'own-%', p.description, p.details,
         (select c.id from public.parts_categories c
           where c.id = any (p.category_ids) and c.id in (select private.parts_visible_categories())
           order by c.depth desc, c.position limit 1)
    from public.parts_catalog(null, null, array[p_id], 1, 0) k
    join public.parts_products p on p.id = k.id
   where p_id is not null;
$$;
revoke execute on function public.parts_product(uuid) from public;
grant execute on function public.parts_product(uuid) to anon, authenticated, service_role;

notify pgrst, 'reload schema';
