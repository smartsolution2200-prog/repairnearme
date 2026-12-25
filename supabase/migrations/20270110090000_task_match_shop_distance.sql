-- Repair requests: a shop without a service area also matches pickup and
-- home-visit requests near its shop (same distance setting, task_match_km, as
-- for drop-off). Before this, such a shop never saw a pickup-only request.
-- Signature, owner and grants are unchanged (create or replace).
create or replace function private.partner_matches_task(p_partner_id uuid, p_task_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.repair_tasks t
      join public.service_categories c on c.id = t.category_id
      join public.partners p on p.id = p_partner_id and p.status = 'approved'
     where t.id = p_task_id
       and exists (
         select 1 from public.partner_services ps
           join public.service_categories pc on pc.id = ps.category_id
          where ps.partner_id = p.id and ps.active
            and (ps.category_id = t.category_id or (c.is_other and pc.main_id = c.main_id)))
       and (('dropoff' = any (t.service_types) and p.offers_dropoff)
            or ('pickup' = any (t.service_types) and p.offers_pickup)
            or ('home_visit' = any (t.service_types) and p.offers_home_visit))
       and (t.location is null
            or exists (
              select 1 from public.service_areas sa
               where sa.partner_id = p.id and sa.active
                 and extensions.st_dwithin(sa.center, t.location, (sa.radius_km * 1000)::double precision))
            or ((('dropoff' = any (t.service_types) and p.offers_dropoff)
                 or not exists (select 1 from public.service_areas sa2 where sa2.partner_id = p.id and sa2.active))
                and exists (
              select 1 from public.partner_locations l
               where l.partner_id = p.id
                 and extensions.st_dwithin(l.location, t.location, 1000 * coalesce(
                   (select case when s.value ~ '^[0-9]{1,4}$' then s.value::double precision end
                      from public.site_settings s where s.key = 'task_match_km'), 0))))));
$$;
