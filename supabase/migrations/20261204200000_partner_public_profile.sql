-- =============================================================================
-- RepairNearMe: public partner profile (Phase 2, step 5)
--
-- public.partner_public_profile(): the public-safe details of one approved
-- partner for its profile page: name, logo, description, service options,
-- area (postcode and city; the street only if the partner chose to show its
-- exact address), the largest active service radius and the weekly opening
-- hours. Contact details (email, phone, website) are not public: customers
-- book and talk to partners through the platform. Repairs, prices and brands
-- come from public.partner_offers().
-- Returns no row for partners that are not approved.
-- =============================================================================

create function public.partner_public_profile(p_partner_id uuid)
returns table (
  partner_id        uuid,
  display_name      text,
  logo_path         text,
  description       text,
  offers_dropoff    boolean,
  offers_pickup     boolean,
  offers_home_visit boolean,
  street            text,
  postcode          text,
  city              text,
  service_radius_km numeric,
  opening_hours     jsonb
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    p.id,
    p.display_name,
    p.logo_path,
    p.description,
    p.offers_dropoff,
    p.offers_pickup,
    p.offers_home_visit,
    case when loc.show_exact_address then loc.street else null end,
    loc.postcode,
    loc.city,
    (select max(sa.radius_km) from public.service_areas sa where sa.partner_id = p.id and sa.active),
    coalesce((
      select jsonb_agg(jsonb_build_object(
               'weekday', h.weekday,
               'closed', h.closed,
               'opens_at', to_char(h.opens_at, 'HH24:MI'),
               'closes_at', to_char(h.closes_at, 'HH24:MI'))
             order by h.weekday)
      from public.partner_opening_hours h
      where h.partner_id = p.id
    ), '[]'::jsonb)
  from public.partners p
  left join lateral (
    select l.street, l.postcode, l.city, l.show_exact_address
    from public.partner_locations l
    where l.partner_id = p.id
    order by l.created_at
    limit 1
  ) loc on true
  where p.id = p_partner_id
    and p.status = 'approved';
$$;

revoke execute on function public.partner_public_profile(uuid) from public;
grant execute on function public.partner_public_profile(uuid) to anon, authenticated;
