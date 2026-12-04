-- =============================================================================
-- RepairNearMe: partner applications (Phase 2, step 1)
--
-- * partners.contact_name: the contact person named in the application.
-- * public.submit_partner_application(): one call that creates the partner
--   (always pending, applicant becomes owner via the existing trigger) and its
--   shop location in a single transaction. SECURITY INVOKER, so every insert
--   is still checked by RLS and the partners_guard trigger.
-- * A user can have at most one application waiting for review.
-- =============================================================================

alter table public.partners
  add column contact_name text check (char_length(contact_name) between 1 and 120);

comment on column public.partners.contact_name is
  'Contact person given in the partner application.';

create function public.submit_partner_application(
  p_legal_name        text,
  p_display_name      text,
  p_cvr               text,
  p_email             text,
  p_phone             text,
  p_website           text,
  p_description       text,
  p_contact_name      text,
  p_street            text,
  p_postcode          text,
  p_city              text,
  p_lat               double precision,
  p_lng               double precision,
  p_offers_dropoff    boolean,
  p_offers_pickup     boolean,
  p_offers_home_visit boolean
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_partner_id uuid;
begin
  if v_uid is null then
    raise exception 'sign in to apply' using errcode = '42501';
  end if;

  -- One open application per user.
  if exists (
    select 1
    from public.partner_employees pe
    join public.partners p on p.id = pe.partner_id
    where pe.user_id = v_uid and pe.role = 'owner' and p.status = 'pending'
  ) then
    raise exception 'you already have an application waiting for review'
      using errcode = 'P0001', hint = 'pending_exists';
  end if;

  if p_lat is null or p_lng is null
     or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception 'invalid coordinates' using errcode = '22023';
  end if;

  insert into public.partners (
    legal_name, display_name, cvr, email, phone, website, description,
    contact_name, offers_dropoff, offers_pickup, offers_home_visit
  ) values (
    btrim(p_legal_name), btrim(p_display_name), btrim(p_cvr), lower(btrim(p_email)),
    nullif(btrim(p_phone), ''), nullif(btrim(p_website), ''), nullif(btrim(p_description), ''),
    btrim(p_contact_name), coalesce(p_offers_dropoff, false), coalesce(p_offers_pickup, false),
    coalesce(p_offers_home_visit, false)
  )
  returning id into v_partner_id;

  insert into public.partner_locations (partner_id, street, postcode, city, location)
  values (
    v_partner_id, btrim(p_street), btrim(p_postcode), btrim(p_city),
    extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography
  );

  return v_partner_id;
end;
$$;

revoke all on function public.submit_partner_application(
  text, text, text, text, text, text, text, text, text, text, text,
  double precision, double precision, boolean, boolean, boolean
) from public, anon;
grant execute on function public.submit_partner_application(
  text, text, text, text, text, text, text, text, text, text, text,
  double precision, double precision, boolean, boolean, boolean
) to authenticated;
