-- Admin: give a part its own name. The name is kept in parts_product_overrides
-- and a trigger puts it back whenever the MobileSentrix sync rewrites the
-- product, so every page, cart, order and search uses it with no other change.

alter table public.parts_product_overrides
  add column title text check (title is null or char_length(title) between 2 and 200),
  -- MobileSentrix's own name, to show the admin and to go back to.
  add column original_name text;

create function private.parts_keep_title() returns trigger
language plpgsql security definer set search_path to '' as $$
declare
  v_title text;
begin
  select o.title into v_title from public.parts_product_overrides o where o.product_id = new.id and o.title is not null;
  if v_title is not null and new.name is distinct from v_title then
    update public.parts_product_overrides set original_name = new.name where product_id = new.id;
    new.name := v_title;
  end if;
  return new;
end;
$$;
alter function private.parts_keep_title() owner to postgres;
revoke all on function private.parts_keep_title() from public, anon, authenticated;

create trigger parts_products_keep_title before update of name on public.parts_products
  for each row execute function private.parts_keep_title();

-- Null or empty = back to MobileSentrix's name.
create function public.admin_set_part_title(p_id uuid, p_title text)
returns void language plpgsql security definer set search_path to '' as $$
declare
  v_name text;
  o public.parts_product_overrides;
  v_title text := nullif(regexp_replace(trim(coalesce(p_title, '')), '\s+', ' ', 'g'), '');
begin
  if not private.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if v_title is not null and char_length(v_title) not between 2 and 200 then
    raise exception 'bad title' using errcode = '22023';
  end if;
  select p.name into v_name from public.parts_products p where p.id = p_id for update;
  if v_name is null then
    raise exception 'product not found' using errcode = 'P0002';
  end if;
  select * into o from public.parts_product_overrides x where x.product_id = p_id;
  if o.title is not distinct from v_title then
    return;
  end if;
  insert into public.parts_product_overrides (product_id, title, original_name, updated_by)
  values (p_id, v_title, v_name, (select auth.uid()))
  on conflict (product_id) do update set
    title = excluded.title,
    original_name = coalesce(public.parts_product_overrides.original_name, excluded.original_name),
    updated_by = excluded.updated_by, updated_at = now();
  -- Put the shown name in place (the trigger keeps it there after syncs).
  update public.parts_products p
     set name = coalesce(v_title, (select x.original_name from public.parts_product_overrides x where x.product_id = p_id), v_name)
   where p.id = p_id;
  if v_title is null then
    update public.parts_product_overrides set original_name = null where product_id = p_id;
  end if;
  perform private.write_audit_log('parts_product.title', 'parts_products', p_id::text,
    jsonb_build_object('from', coalesce(o.title, v_name), 'to', coalesce(v_title, o.original_name)));
end;
$$;
alter function public.admin_set_part_title(uuid, text) owner to postgres;
revoke all on function public.admin_set_part_title(uuid, text) from public, anon;
grant execute on function public.admin_set_part_title(uuid, text) to authenticated;

-- Same as before, plus the own name and a 'renamed' list.
drop function public.admin_part_overrides(uuid[], text);
create function public.admin_part_overrides(p_ids uuid[] default null, p_list text default null)
returns table (id uuid, sku text, name text, hidden boolean, price_ore integer, trade_price_ex_ore integer,
               auto_ore integer, cost_ore integer, total_count bigint, title text, original_name text)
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
           ceil(p.cost_cents * s.eur_dkk * (10000 + s.vat_bp) / 10000)::integer,
           count(*) over (), o.title, o.original_name
      from public.parts_products p
      left join public.parts_product_overrides o on o.product_id = p.id
     where case when p_ids is not null then p.id = any (p_ids)
                when p_list = 'hidden' then o.hidden
                when p_list = 'priced' then o.price_ore is not null or o.trade_price_ex_ore is not null
                when p_list = 'renamed' then o.title is not null
                else false end
     order by o.updated_at desc nulls last, p.name
     limit 200;
end;
$$;
alter function public.admin_part_overrides(uuid[], text) owner to postgres;
revoke all on function public.admin_part_overrides(uuid[], text) from public, anon;
grant execute on function public.admin_part_overrides(uuid[], text) to authenticated;

notify pgrst, 'reload schema';
