-- =============================================================================
-- RepairNearMe: book a repair for a specific device model
--
-- * repair_jobs.device_model_id: the catalogue model the customer picked
--   (device_model keeps the text shown to the shop, e.g. "iPhone 11 · OLED").
-- * create_model_repair_request(): books like create_repair_request(), for a
--   model the shop lists a price for. That exact price (model, repair and
--   variant) becomes the job's estimate (quoted_price_ore) instead of the
--   repair's "from" price. create_repair_request() itself is unchanged.
-- =============================================================================

alter table public.repair_jobs
  add column device_model_id uuid references public.device_models (id) on delete set null;

create function public.create_model_repair_request(
  p_partner_id uuid,
  p_category_slug text,
  p_model_slug text,
  p_variant text,
  p_problem text,
  p_service_type public.repair_service_type,
  p_preferred_time timestamptz,
  p_contact_name text,
  p_contact_phone text,
  p_street text default null,
  p_postcode text default null,
  p_city text default null
)
returns table (job_id uuid, reference text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_model public.device_models;
  v_brand_slug text;
  v_price integer;
  v_variant text := coalesce(trim(p_variant), '');
  v_job record;
begin
  select m.* into v_model from public.device_models m
    join public.brands b on b.id = m.brand_id and b.active
   where m.active and m.slug = p_model_slug
   order by b.sort_order limit 1;
  if v_model.id is null then
    raise exception 'model not found' using errcode = '22023', hint = 'model';
  end if;
  select mp.price_ore into v_price
    from public.partner_model_prices mp
    join public.service_categories c on c.id = mp.category_id and c.active
    join public.partners p on p.id = mp.partner_id and p.status = 'approved'
   where mp.partner_id = p_partner_id and mp.model_id = v_model.id
     and c.slug = p_category_slug and mp.variant = v_variant and mp.active;
  if v_price is null then
    raise exception 'no price for this model' using errcode = '22023', hint = 'model';
  end if;
  -- Pass the brand on only if the shop ticked it; it is set from the model below.
  select b.slug into v_brand_slug
    from public.partner_brands pb join public.brands b on b.id = pb.brand_id
   where pb.partner_id = p_partner_id and b.id = v_model.brand_id;

  -- All other checks (signed in, approved shop, service type, repair offered,
  -- time) and the job itself come from create_repair_request().
  select * into v_job from public.create_repair_request(
    p_partner_id, p_category_slug, v_brand_slug,
    left(v_model.name || case when v_variant <> '' then ' · ' || v_variant else '' end, 100),
    p_problem, p_service_type, p_preferred_time, p_contact_name, p_contact_phone,
    p_street, p_postcode, p_city);

  update public.repair_jobs
     set device_model_id = v_model.id, brand_id = v_model.brand_id, quoted_price_ore = v_price
   where id = v_job.job_id;
  return query select v_job.job_id, v_job.reference;
end;
$$;

revoke execute on function public.create_model_repair_request(
  uuid, text, text, text, text, public.repair_service_type, timestamptz, text, text, text, text, text) from public, anon;
grant execute on function public.create_model_repair_request(
  uuid, text, text, text, text, public.repair_service_type, timestamptz, text, text, text, text, text) to authenticated;
