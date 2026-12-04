-- =============================================================================
-- RepairNearMe: replace a partner's model price list in one step
--
-- public.replace_partner_model_prices(partner, rows): rows is a JSON array of
-- {model_id, category_id, variant, price_ore}. Every listed price is saved
-- and active; prices not in the list are switched off (kept, not deleted).
-- Runs as the caller (SECURITY INVOKER), so row-level security decides:
-- only the partner's owners and managers, or admins, can change prices.
-- One statement batch, so a failure changes nothing.
-- =============================================================================

create function public.replace_partner_model_prices(p_partner_id uuid, p_rows jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_count integer;
begin
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 20000 then
    raise exception 'rows must be an array of at most 20000 prices' using errcode = '22023';
  end if;
  if not (private.is_partner_member(p_partner_id, array['owner', 'manager']::public.partner_member_role[])
          or (select private.is_admin())) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  with n as (
    select distinct on (model_id, category_id, coalesce(variant, ''))
           model_id, category_id, coalesce(btrim(variant), '') as variant, price_ore
    from jsonb_to_recordset(p_rows) as r(model_id uuid, category_id uuid, variant text, price_ore integer)
    order by model_id, category_id, coalesce(variant, ''), price_ore
  ),
  ins as (
    insert into public.partner_model_prices (partner_id, model_id, category_id, variant, price_ore, active)
    select p_partner_id, model_id, category_id, variant, price_ore, true from n
    on conflict (partner_id, model_id, category_id, variant)
      do update set price_ore = excluded.price_ore, active = true
    returning 1
  ),
  off as (
    update public.partner_model_prices mp set active = false
     where mp.partner_id = p_partner_id and mp.active
       and not exists (select 1 from n
                       where n.model_id = mp.model_id and n.category_id = mp.category_id
                         and n.variant = mp.variant)
    returning 1
  )
  select (select count(*) from ins) into v_count;
  return v_count;
end;
$$;

revoke execute on function public.replace_partner_model_prices(uuid, jsonb) from public, anon;
grant execute on function public.replace_partner_model_prices(uuid, jsonb) to authenticated;
