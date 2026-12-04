-- =============================================================================
-- RepairNearMe: partner repair services, prices and brands (Phase 2, step 3)
--
-- * partner_services: the repair categories a partner offers, each with an
--   optional starting price in øre (DKK, incl. VAT) and an optional typical
--   duration. No price means "price on quote". Prices are set by partners,
--   never by the platform.
-- * partner_brands: the device brands a partner repairs.
-- * public.partner_offers(): public-safe summary for approved partners only,
--   used by the search to filter by category and brand and to show
--   "from <price>".
-- Access: members read, owners and managers write, admins everything.
-- =============================================================================

create table public.partner_services (
  partner_id       uuid not null references public.partners (id) on delete cascade,
  category_id      uuid not null references public.service_categories (id) on delete restrict,
  price_from_ore   integer check (price_from_ore is null or price_from_ore between 0 and 10000000),
  duration_minutes integer check (duration_minutes is null or duration_minutes between 5 and 20160),
  active           boolean not null default true,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  primary key (partner_id, category_id)
);
create index partner_services_category_id_idx on public.partner_services (category_id);

comment on column public.partner_services.price_from_ore is
  'Starting price in øre (1 DKK = 100 øre), incl. VAT. Null = price on quote.';

create trigger partner_services_set_updated_at
  before update on public.partner_services
  for each row execute function private.set_updated_at();

create table public.partner_brands (
  partner_id uuid not null references public.partners (id) on delete cascade,
  brand_id   uuid not null references public.brands (id) on delete restrict,
  created_at timestamptz not null default now(),
  primary key (partner_id, brand_id)
);
create index partner_brands_brand_id_idx on public.partner_brands (brand_id);

alter table public.partner_services enable row level security;
alter table public.partner_brands enable row level security;

create policy partner_services_select_member on public.partner_services
  for select to authenticated
  using (private.is_partner_member(partner_id) or (select private.is_admin()));
create policy partner_services_insert on public.partner_services
  for insert to authenticated
  with check (private.is_partner_member(partner_id, array['owner', 'manager']::public.partner_member_role[]) or (select private.is_admin()));
create policy partner_services_update on public.partner_services
  for update to authenticated
  using (private.is_partner_member(partner_id, array['owner', 'manager']::public.partner_member_role[]) or (select private.is_admin()))
  with check (private.is_partner_member(partner_id, array['owner', 'manager']::public.partner_member_role[]) or (select private.is_admin()));
create policy partner_services_delete on public.partner_services
  for delete to authenticated
  using (private.is_partner_member(partner_id, array['owner', 'manager']::public.partner_member_role[]) or (select private.is_admin()));

create policy partner_brands_select_member on public.partner_brands
  for select to authenticated
  using (private.is_partner_member(partner_id) or (select private.is_admin()));
create policy partner_brands_insert on public.partner_brands
  for insert to authenticated
  with check (private.is_partner_member(partner_id, array['owner', 'manager']::public.partner_member_role[]) or (select private.is_admin()));
create policy partner_brands_delete on public.partner_brands
  for delete to authenticated
  using (private.is_partner_member(partner_id, array['owner', 'manager']::public.partner_member_role[]) or (select private.is_admin()));

revoke all on public.partner_services, public.partner_brands from anon;

-- Public summary of what approved partners offer. Only active services of
-- active catalogue entries are included; nothing for non-approved partners.
create function public.partner_offers(p_partner_ids uuid[])
returns table (
  partner_id       uuid,
  category_slugs   text[],
  brand_slugs      text[],
  prices           jsonb
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    p.id,
    coalesce((
      select array_agg(c.slug order by c.sort_order)
      from public.partner_services s
      join public.service_categories c on c.id = s.category_id and c.active
      where s.partner_id = p.id and s.active
    ), '{}'),
    coalesce((
      select array_agg(b.slug order by b.sort_order)
      from public.partner_brands pb
      join public.brands b on b.id = pb.brand_id and b.active
      where pb.partner_id = p.id
    ), '{}'),
    -- {"category-slug": price_from_ore, ...} for categories with a price.
    coalesce((
      select jsonb_object_agg(c.slug, s.price_from_ore)
      from public.partner_services s
      join public.service_categories c on c.id = s.category_id and c.active
      where s.partner_id = p.id and s.active and s.price_from_ore is not null
    ), '{}'::jsonb)
  from public.partners p
  where p.id = any (p_partner_ids[1:100])
    and p.status = 'approved';
$$;

revoke execute on function public.partner_offers(uuid[]) from public;
grant execute on function public.partner_offers(uuid[]) to anon, authenticated;
