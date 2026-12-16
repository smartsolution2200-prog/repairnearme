-- Spare parts shop: how many sellable products each category holds, so the
-- shop only offers brands and models that actually have parts. Same rules as
-- parts_catalog (active, priced, in a ticked category). Read only.
create function public.parts_category_counts()
returns table (id text, products bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select c.id, count(*)
    from public.parts_products p
   cross join lateral unnest(p.category_ids) as c(id)
   where private.parts_shop_ready()
     and p.active and p.cost_cents > 0
     and p.category_ids && (select coalesce(array_agg(x.id), '{}') from public.parts_categories x where x.selected)
   group by c.id;
$$;

revoke all on function public.parts_category_counts() from public;
grant execute on function public.parts_category_counts() to anon, authenticated;
