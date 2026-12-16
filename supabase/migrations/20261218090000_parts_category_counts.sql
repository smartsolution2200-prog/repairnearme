-- Spare parts shop: how many sellable products each category holds, so the
-- shop only offers brands and models that actually have parts. Same rules as
-- parts_catalog (active, priced, in a ticked category). Read only. Returns
-- name and parent too: customers may only read ticked categories directly,
-- and brands/models usually sit above or below the ticked ones.
create function public.parts_category_counts()
returns table (id text, name text, parent_id text, products bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select k.id, k.name, k.parent_id, count(*)
    from public.parts_products p
   cross join lateral unnest(p.category_ids) as c(id)
    join public.parts_categories k on k.id = c.id
   where private.parts_shop_ready()
     and p.active and p.cost_cents > 0
     and p.category_ids && (select coalesce(array_agg(x.id), '{}') from public.parts_categories x where x.selected)
   group by k.id, k.name, k.parent_id, k.position
   order by k.position;
$$;

revoke all on function public.parts_category_counts() from public;
grant execute on function public.parts_category_counts() to anon, authenticated;
