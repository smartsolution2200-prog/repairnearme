-- Parts shop: Hide/Publish (owner 2026-12-16). "enabled" is now the Publish
-- switch. While hidden, admins still see and can test the shop (preview) once
-- everything else is set up; customers see nothing.
create or replace function private.parts_shop_ready()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select (s.enabled or private.is_admin())
       and s.eur_dkk is not null and s.seller_partner_id is not null
       and (s.pickup_enabled or s.shipping_enabled)
       and exists (select 1 from public.partner_payment_settings p
                    where p.partner_id = s.seller_partner_id and p.mobilepay_enabled and p.mobilepay_msn is not null)
       and exists (select 1 from private.parts_supplier_credentials c where c.connected)
    from public.parts_shop_settings s where s.id), false);
$$;
