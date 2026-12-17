-- Admin: show or hide the parts webshop with one button (owner 2026-12-17).
-- Only flips parts_shop_settings.enabled; every other setting is kept.
create function public.admin_set_parts_shop_enabled(p_enabled boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.parts_shop_settings
     set enabled = coalesce(p_enabled, false), updated_by = (select auth.uid()), updated_at = now()
   where id;
  perform private.write_audit_log('parts_shop.visibility', 'parts_shop', 'settings',
    jsonb_build_object('enabled', coalesce(p_enabled, false)));
  return coalesce(p_enabled, false);
end;
$$;
revoke execute on function public.admin_set_parts_shop_enabled(boolean) from public, anon;
grant execute on function public.admin_set_parts_shop_enabled(boolean) to authenticated;
