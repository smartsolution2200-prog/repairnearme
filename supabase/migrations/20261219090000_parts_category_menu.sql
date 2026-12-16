-- Parts shop: picture menu brand -> series -> model.
--
-- * parts_categories.image_url: the category picture MobileSentrix sends
--   (brand logos, series and model pictures), copied by the sync.
-- * parts_browse_level(p_parent): the categories a shopper can open under one
--   parent (null = the top groups), each with its picture and how many
--   sub-categories it has. "Can open" = ticked, under a ticked category, or
--   above one (customers cannot read unticked rows directly, RLS).
-- * parts_browse_trail(p_id): the way from the top down to one category, for
--   the breadcrumb and page title.
-- Both return nothing while the shop is not ready (admins see the preview).
-- Additive only.

alter table public.parts_categories
  add column if not exists image_url text check (image_url is null or image_url ~ '^https://');

create function private.parts_visible_categories()
returns setof text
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
    )
  select up.id from up union select down.id from down;
$$;

create function public.parts_browse_level(p_parent text default null)
returns table (id text, parent_id text, name text, depth integer, "position" integer, image_url text, children integer)
language sql
stable
security definer
set search_path = ''
as $$
  with v as (select private.parts_visible_categories() as id)
  select c.id, c.parent_id, c.name, c.depth, c.position, c.image_url,
         (select count(*)::integer from public.parts_categories k join v vk on vk.id = k.id where k.parent_id = c.id)
    from public.parts_categories c join v on v.id = c.id
   where (p_parent is null and (c.parent_id is null or c.depth = 0)) or c.parent_id = p_parent
   order by c.position
   limit 500;
$$;

create function public.parts_browse_trail(p_id text)
returns table (id text, parent_id text, name text, depth integer, image_url text)
language sql
stable
security definer
set search_path = ''
as $$
  with recursive
    v as (select private.parts_visible_categories() as id),
    t as (
      select c.id, c.parent_id, c.name, c.depth, c.image_url, 0 as n
        from public.parts_categories c join v on v.id = c.id where c.id = p_id
      union all
      select p.id, p.parent_id, p.name, p.depth, p.image_url, t.n + 1
        from public.parts_categories p join t on t.parent_id = p.id join v on v.id = p.id
       where t.n < 10
    )
  select t.id, t.parent_id, t.name, t.depth, t.image_url from t order by t.depth;
$$;

revoke execute on function private.parts_visible_categories() from public, anon, authenticated;
revoke execute on function public.parts_browse_level(text) from public;
revoke execute on function public.parts_browse_trail(text) from public;
grant execute on function public.parts_browse_level(text) to anon, authenticated, service_role;
grant execute on function public.parts_browse_trail(text) to anon, authenticated, service_role;
