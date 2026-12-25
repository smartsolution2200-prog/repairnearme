-- The webshop categories that search engines should know: every category a
-- visitor can open (brand, series, model) that has at least one part for sale,
-- in itself or in a direct sub-category (the same rule as its page).
-- Returns nothing while the shop is not open. Additive only.

create function public.parts_indexable_categories()
returns table (id text)
language sql
stable
security definer
set search_path = ''
as $$
  with
    v as (select private.parts_visible_categories() as id),
    sel as (select coalesce(array_agg(c.id), '{}') as ids from public.parts_categories c where c.selected),
    stocked as (
      select distinct u.id
        from public.parts_products p
       cross join lateral unnest(p.category_ids) u(id)
       where private.parts_shop_ready()
         and p.active and p.cost_cents > 0
         and p.category_ids && (select sel.ids from sel)
         and not exists (select 1 from public.parts_product_overrides o where o.product_id = p.id and o.hidden)
    )
  select c.id
    from public.parts_categories c join v on v.id = c.id
   where c.depth >= 1 and c.parent_id is not null
     and (exists (select 1 from stocked s where s.id = c.id)
          or exists (select 1 from public.parts_categories k join stocked s on s.id = k.id where k.parent_id = c.id))
   order by c.id;
$$;

revoke execute on function public.parts_indexable_categories() from public;
grant execute on function public.parts_indexable_categories() to anon, authenticated, service_role;
