-- =============================================================================
-- RepairNearMe: core schema (Phase 1, step 2)
--
-- Scope: auth-linked profiles, roles, partners (with admin approval),
-- partner employees, partner locations, customer addresses, service areas,
-- the repair catalogue, audit logs and a public partner search function.
-- Bookings, jobs, payments, commissions, drivers and business accounts come
-- in later phases.
--
-- Security model (CLAUDE.md, spec sections 2, 13, 14):
--   * Row Level Security is enabled on every table.
--   * Customers see only their own data; partner staff only their partner.
--   * Only admins approve partners, grant roles or edit the catalogue.
--   * Role-check helpers live in the non-exposed `private` schema, are
--     SECURITY DEFINER and use an empty search_path.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Extensions and schemas
-- -----------------------------------------------------------------------------
create extension if not exists postgis with schema extensions;

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Types
-- -----------------------------------------------------------------------------
create type public.partner_status as enum ('pending', 'approved', 'rejected', 'suspended');
create type public.partner_member_role as enum ('owner', 'manager', 'technician');

-- -----------------------------------------------------------------------------
-- Generic trigger: keep updated_at current
-- -----------------------------------------------------------------------------
create function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- =============================================================================
-- Roles
-- =============================================================================
create table public.roles (
  code       text primary key check (code ~ '^[a-z_]+$'),
  scope      text not null check (scope in ('platform', 'partner', 'business')),
  name_da    text not null,
  name_en    text not null,
  created_at timestamptz not null default now()
);
comment on table public.roles is
  'Lookup of all role codes. Platform roles are granted in user_roles; partner roles in partner_employees; business roles in business_employees (Phase 6).';

-- Reference data required by foreign keys (not demo data).
insert into public.roles (code, scope, name_da, name_en) values
  ('customer',           'platform', 'Kunde',              'Customer'),
  ('driver',             'platform', 'Chauffør',           'Driver'),
  ('admin',              'platform', 'Administrator',      'Administrator'),
  ('partner_owner',      'partner',  'Partnerejer',        'Partner owner'),
  ('partner_manager',    'partner',  'Partnerleder',       'Partner manager'),
  ('partner_technician', 'partner',  'Tekniker',           'Technician'),
  ('business_owner',     'business', 'Virksomhedsejer',    'Business owner'),
  ('business_admin',     'business', 'Virksomhedsadministrator', 'Company administrator'),
  ('business_employee',  'business', 'Medarbejder',        'Employee');

-- =============================================================================
-- Profiles (one per auth user)
-- =============================================================================
create table public.profiles (
  id               uuid primary key references auth.users (id) on delete cascade,
  full_name        text check (char_length(full_name) <= 200),
  phone            text check (char_length(phone) <= 32),
  preferred_locale text not null default 'da' check (preferred_locale in ('da', 'en')),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function private.set_updated_at();

-- =============================================================================
-- Platform roles per user
-- =============================================================================
create table public.user_roles (
  user_id    uuid not null references auth.users (id) on delete cascade,
  role_code  text not null references public.roles (code),
  granted_by uuid references auth.users (id) on delete set null,
  granted_at timestamptz not null default now(),
  primary key (user_id, role_code),
  -- Only platform-scoped roles belong here.
  constraint user_roles_platform_only check (role_code in ('customer', 'driver', 'admin'))
);
create index user_roles_role_code_idx on public.user_roles (role_code);

-- =============================================================================
-- Partners
-- =============================================================================
create table public.partners (
  id                uuid primary key default gen_random_uuid(),
  legal_name        text not null check (char_length(legal_name) between 1 and 200),
  display_name      text not null check (char_length(display_name) between 1 and 120),
  cvr               text not null unique check (cvr ~ '^[0-9]{8}$'),
  email             text not null check (char_length(email) <= 254 and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  phone             text check (char_length(phone) <= 32),
  website           text check (website is null or (char_length(website) <= 300 and website ~ '^https?://')),
  description       text check (char_length(description) <= 2000),
  logo_path         text check (char_length(logo_path) <= 500),
  status            public.partner_status not null default 'pending',
  status_reason     text check (char_length(status_reason) <= 1000),
  offers_dropoff    boolean not null default false,
  offers_pickup     boolean not null default false,
  offers_home_visit boolean not null default false,
  approved_by       uuid references auth.users (id) on delete set null,
  approved_at       timestamptz,
  created_by        uuid references auth.users (id) on delete set null default auth.uid(),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index partners_status_idx on public.partners (status);
create index partners_created_by_idx on public.partners (created_by);

create trigger partners_set_updated_at
  before update on public.partners
  for each row execute function private.set_updated_at();

-- =============================================================================
-- Partner employees (partner-scoped roles)
-- =============================================================================
create table public.partner_employees (
  id         uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.partners (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  role       public.partner_member_role not null,
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (partner_id, user_id)
);
create index partner_employees_user_id_idx on public.partner_employees (user_id);

create trigger partner_employees_set_updated_at
  before update on public.partner_employees
  for each row execute function private.set_updated_at();

-- =============================================================================
-- Partner locations (shop addresses; never exposed directly to the public)
-- =============================================================================
create table public.partner_locations (
  id                 uuid primary key default gen_random_uuid(),
  partner_id         uuid not null references public.partners (id) on delete cascade,
  street             text not null check (char_length(street) between 1 and 200),
  postcode           text not null check (char_length(postcode) between 3 and 10),
  city               text not null check (char_length(city) between 1 and 100),
  country            text not null default 'DK' check (country ~ '^[A-Z]{2}$'),
  location           extensions.geography(Point, 4326) not null,
  show_exact_address boolean not null default false,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index partner_locations_partner_id_idx on public.partner_locations (partner_id);
create index partner_locations_location_idx on public.partner_locations using gist (location);

create trigger partner_locations_set_updated_at
  before update on public.partner_locations
  for each row execute function private.set_updated_at();

-- =============================================================================
-- Customer addresses
-- =============================================================================
create table public.addresses (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  label      text check (char_length(label) <= 60),
  street     text not null check (char_length(street) between 1 and 200),
  postcode   text not null check (char_length(postcode) between 3 and 10),
  city       text not null check (char_length(city) between 1 and 100),
  country    text not null default 'DK' check (country ~ '^[A-Z]{2}$'),
  location   extensions.geography(Point, 4326),
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index addresses_user_id_idx on public.addresses (user_id);
create index addresses_location_idx on public.addresses using gist (location);
-- At most one default address per user.
create unique index addresses_one_default_per_user on public.addresses (user_id) where is_default;

create trigger addresses_set_updated_at
  before update on public.addresses
  for each row execute function private.set_updated_at();

-- =============================================================================
-- Service areas (where a partner offers pickup / home visits)
-- =============================================================================
create table public.service_areas (
  id         uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.partners (id) on delete cascade,
  name       text check (char_length(name) <= 100),
  center     extensions.geography(Point, 4326) not null,
  radius_km  numeric(6, 2) not null check (radius_km > 0),
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index service_areas_partner_id_idx on public.service_areas (partner_id);
create index service_areas_center_idx on public.service_areas using gist (center);

create trigger service_areas_set_updated_at
  before update on public.service_areas
  for each row execute function private.set_updated_at();

-- =============================================================================
-- Catalogue (spec section 11)
-- =============================================================================
create table public.service_categories (
  id         uuid primary key default gen_random_uuid(),
  slug       text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name_da    text not null check (char_length(name_da) between 1 and 120),
  name_en    text not null check (char_length(name_en) between 1 and 120),
  active     boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.device_types (
  id         uuid primary key default gen_random_uuid(),
  slug       text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name_da    text not null check (char_length(name_da) between 1 and 120),
  name_en    text not null check (char_length(name_en) between 1 and 120),
  active     boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.brands (
  id         uuid primary key default gen_random_uuid(),
  slug       text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name_da    text not null check (char_length(name_da) between 1 and 120),
  name_en    text not null check (char_length(name_en) between 1 and 120),
  active     boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.device_models (
  id             uuid primary key default gen_random_uuid(),
  brand_id       uuid not null references public.brands (id) on delete restrict,
  device_type_id uuid not null references public.device_types (id) on delete restrict,
  slug           text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name           text not null check (char_length(name) between 1 and 120),
  active         boolean not null default true,
  sort_order     integer not null default 0,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (brand_id, slug)
);
create index device_models_device_type_id_idx on public.device_models (device_type_id);

create trigger service_categories_set_updated_at before update on public.service_categories
  for each row execute function private.set_updated_at();
create trigger device_types_set_updated_at before update on public.device_types
  for each row execute function private.set_updated_at();
create trigger brands_set_updated_at before update on public.brands
  for each row execute function private.set_updated_at();
create trigger device_models_set_updated_at before update on public.device_models
  for each row execute function private.set_updated_at();

-- =============================================================================
-- Audit logs (append-only)
-- =============================================================================
create table public.audit_logs (
  id          bigint generated always as identity primary key,
  actor_id    uuid,  -- no FK: the log must survive user deletion
  action      text not null check (char_length(action) <= 100),
  entity_type text not null check (char_length(entity_type) <= 100),
  entity_id   text,
  details     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
create index audit_logs_entity_idx on public.audit_logs (entity_type, entity_id);
create index audit_logs_actor_id_idx on public.audit_logs (actor_id);
create index audit_logs_created_at_idx on public.audit_logs (created_at);

create function private.audit_logs_block_changes()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'audit_logs is append-only' using errcode = '42501';
end;
$$;

create trigger audit_logs_no_update
  before update or delete on public.audit_logs
  for each row execute function private.audit_logs_block_changes();
create trigger audit_logs_no_truncate
  before truncate on public.audit_logs
  for each statement execute function private.audit_logs_block_changes();

revoke insert, update, delete, truncate on public.audit_logs from anon, authenticated;

-- =============================================================================
-- Role-check helpers (SECURITY DEFINER, empty search_path)
-- =============================================================================
create function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.user_roles ur
    where ur.user_id = (select auth.uid()) and ur.role_code = 'admin'
  );
$$;

create function private.has_role(p_role text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.user_roles ur
    where ur.user_id = (select auth.uid()) and ur.role_code = p_role
  );
$$;

-- True when the current user is an active member of the partner, optionally
-- limited to the given partner roles.
create function private.is_partner_member(
  p_partner_id uuid,
  p_roles public.partner_member_role[] default null
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.partner_employees pe
    where pe.partner_id = p_partner_id
      and pe.user_id = (select auth.uid())
      and pe.active
      and (p_roles is null or pe.role = any (p_roles))
  );
$$;

-- Writes one audit row. Not callable by API users.
create function private.write_audit_log(
  p_action text,
  p_entity_type text,
  p_entity_id text,
  p_details jsonb default '{}'::jsonb
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values ((select auth.uid()), p_action, p_entity_type, p_entity_id, coalesce(p_details, '{}'::jsonb));
$$;

-- =============================================================================
-- Triggers: new user, partner rules, audit
-- =============================================================================

-- New auth user -> profile + customer role.
create function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_locale text := new.raw_user_meta_data ->> 'preferred_locale';
begin
  insert into public.profiles (id, full_name, preferred_locale)
  values (
    new.id,
    nullif(left(trim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), 200), ''),
    case when v_locale in ('da', 'en') then v_locale else 'da' end
  );
  insert into public.user_roles (user_id, role_code) values (new.id, 'customer');
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- Partner guard (SECURITY INVOKER on purpose: current_user is the API role).
-- API users who are not admins:
--   * on insert: application always starts as pending and is owned by them;
--   * on update: cannot change status, approval, CVR or creator fields.
-- Admins: approving sets approved_by / approved_at.
create function private.partners_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_untrusted boolean := current_user in ('anon', 'authenticated') and not private.is_admin();
begin
  if tg_op = 'INSERT' then
    if v_untrusted then
      new.status := 'pending';
      new.status_reason := null;
      new.approved_by := null;
      new.approved_at := null;
      new.created_by := (select auth.uid());
    end if;
    return new;
  end if;

  -- UPDATE
  if v_untrusted then
    if new.status is distinct from old.status
       or new.status_reason is distinct from old.status_reason
       or new.approved_by is distinct from old.approved_by
       or new.approved_at is distinct from old.approved_at
       or new.cvr is distinct from old.cvr
       or new.created_by is distinct from old.created_by then
      raise exception 'only an administrator can change partner status, approval, CVR or creator'
        using errcode = '42501';
    end if;
  elsif new.status is distinct from old.status then
    if new.status = 'approved' then
      new.approved_by := (select auth.uid());
      new.approved_at := now();
    end if;
  end if;
  return new;
end;
$$;

create trigger partners_guard
  before insert or update on public.partners
  for each row execute function private.partners_guard();

-- After a non-admin submits an application, make them its owner.
create function private.partners_after_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.created_by is not null and new.created_by = (select auth.uid()) and not private.is_admin() then
    insert into public.partner_employees (partner_id, user_id, role)
    values (new.id, new.created_by, 'owner');
  end if;
  perform private.write_audit_log(
    'partner.application_submitted', 'partner', new.id::text,
    jsonb_build_object('status', new.status, 'cvr', new.cvr)
  );
  return new;
end;
$$;

create trigger partners_after_insert
  after insert on public.partners
  for each row execute function private.partners_after_insert();

create function private.partners_audit_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.write_audit_log(
    'partner.status_changed', 'partner', new.id::text,
    jsonb_build_object('from', old.status, 'to', new.status, 'reason', new.status_reason)
  );
  return new;
end;
$$;

create trigger partners_audit_status
  after update of status on public.partners
  for each row
  when (old.status is distinct from new.status)
  execute function private.partners_audit_status();

create function private.user_roles_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform private.write_audit_log('role.granted', 'user', new.user_id::text,
      jsonb_build_object('role', new.role_code));
    return new;
  else
    perform private.write_audit_log('role.revoked', 'user', old.user_id::text,
      jsonb_build_object('role', old.role_code));
    return old;
  end if;
end;
$$;

create trigger user_roles_audit
  after insert or delete on public.user_roles
  for each row execute function private.user_roles_audit();

-- Record who granted a role.
create function private.user_roles_set_granted_by()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.granted_by := (select auth.uid());
  return new;
end;
$$;

create trigger user_roles_set_granted_by
  before insert on public.user_roles
  for each row execute function private.user_roles_set_granted_by();

-- =============================================================================
-- Public partner search (location search groundwork, spec section 3)
-- Returns only approved partners and only public-safe fields. When a partner
-- hides its exact address, the street is omitted and the point and distance
-- are computed from coordinates rounded to 2 decimals (about 1 km).
-- =============================================================================
create function public.search_partners_near(
  p_lat double precision,
  p_lng double precision,
  p_radius_km double precision,
  p_limit integer default 50
)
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
  latitude          double precision,
  longitude         double precision,
  is_exact_location boolean,
  distance_km       double precision
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_point extensions.geography;
begin
  if p_lat is null or p_lng is null
     or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception 'invalid coordinates' using errcode = '22023';
  end if;
  if p_radius_km is null or p_radius_km <= 0 then
    raise exception 'radius must be greater than 0' using errcode = '22023';
  end if;

  v_point := extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography;

  return query
  with candidates as (
    select
      p.id                as c_id,
      p.display_name      as c_display_name,
      p.logo_path         as c_logo_path,
      p.description       as c_description,
      p.offers_dropoff    as c_offers_dropoff,
      p.offers_pickup     as c_offers_pickup,
      p.offers_home_visit as c_offers_home_visit,
      loc.street          as c_street,
      loc.postcode        as c_postcode,
      loc.city            as c_city,
      coalesce(loc.show_exact_address, false) as c_exact,
      case
        when loc.id is null then null
        when loc.show_exact_address then extensions.st_y(loc.location::extensions.geometry)
        else round(extensions.st_y(loc.location::extensions.geometry)::numeric, 2)::double precision
      end as c_lat,
      case
        when loc.id is null then null
        when loc.show_exact_address then extensions.st_x(loc.location::extensions.geometry)
        else round(extensions.st_x(loc.location::extensions.geometry)::numeric, 2)::double precision
      end as c_lng
    from public.partners p
    left join lateral (
      select l.id, l.street, l.postcode, l.city, l.location, l.show_exact_address
      from public.partner_locations l
      where l.partner_id = p.id
      order by extensions.st_distance(l.location, v_point)
      limit 1
    ) loc on true
    where p.status = 'approved'
      and (
        (loc.id is not null and extensions.st_dwithin(loc.location, v_point, p_radius_km * 1000))
        or exists (
          select 1 from public.service_areas sa
          where sa.partner_id = p.id
            and sa.active
            and extensions.st_dwithin(sa.center, v_point, (sa.radius_km * 1000)::double precision)
        )
      )
  ),
  scored as (
    select
      c.*,
      case
        when c.c_lat is null then null
        else round((extensions.st_distance(
          extensions.st_setsrid(extensions.st_makepoint(c.c_lng, c.c_lat), 4326)::extensions.geography,
          v_point
        ) / 1000)::numeric, 1)::double precision
      end as c_distance
    from candidates c
  )
  select
    s.c_id, s.c_display_name, s.c_logo_path, s.c_description,
    s.c_offers_dropoff, s.c_offers_pickup, s.c_offers_home_visit,
    case when s.c_exact then s.c_street else null end,
    s.c_postcode, s.c_city, s.c_lat, s.c_lng, s.c_exact, s.c_distance
  from scored s
  order by s.c_distance asc nulls last, s.c_display_name asc
  limit greatest(1, least(coalesce(p_limit, 50), 200));
end;
$$;

-- =============================================================================
-- Function privileges
-- =============================================================================
revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_admin() to anon, authenticated;
grant execute on function private.has_role(text) to anon, authenticated;
grant execute on function private.is_partner_member(uuid, public.partner_member_role[]) to anon, authenticated;

revoke execute on function public.search_partners_near(double precision, double precision, double precision, integer) from public;
grant execute on function public.search_partners_near(double precision, double precision, double precision, integer) to anon, authenticated;

-- =============================================================================
-- Row Level Security
-- =============================================================================
alter table public.roles              enable row level security;
alter table public.profiles           enable row level security;
alter table public.user_roles         enable row level security;
alter table public.partners           enable row level security;
alter table public.partner_employees  enable row level security;
alter table public.partner_locations  enable row level security;
alter table public.addresses          enable row level security;
alter table public.service_areas      enable row level security;
alter table public.service_categories enable row level security;
alter table public.device_types       enable row level security;
alter table public.brands             enable row level security;
alter table public.device_models      enable row level security;
alter table public.audit_logs         enable row level security;

-- roles: signed-in users read; admins write.
create policy roles_select on public.roles
  for select to authenticated using (true);
create policy roles_admin_write on public.roles
  for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

-- profiles: own row; admins all. Rows are created by the signup trigger.
create policy profiles_select_own on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or (select private.is_admin()));
create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = (select auth.uid()) or (select private.is_admin()))
  with check (id = (select auth.uid()) or (select private.is_admin()));

-- user_roles: read own; only admins grant or revoke.
create policy user_roles_select_own on public.user_roles
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));
create policy user_roles_admin_insert on public.user_roles
  for insert to authenticated with check ((select private.is_admin()));
create policy user_roles_admin_delete on public.user_roles
  for delete to authenticated using ((select private.is_admin()));

-- partners: no public access to the base table (use search_partners_near).
-- The creator may read their own application (also needed for INSERT ...
-- RETURNING, which is checked before the owner row is added).
create policy partners_select_member on public.partners
  for select to authenticated
  using (
    private.is_partner_member(id)
    or created_by = (select auth.uid())
    or (select private.is_admin())
  );
create policy partners_insert_application on public.partners
  for insert to authenticated
  with check (
    (select private.is_admin())
    or (created_by = (select auth.uid()) and status = 'pending')
  );
create policy partners_update_owner_manager on public.partners
  for update to authenticated
  using (private.is_partner_member(id, array['owner', 'manager']::public.partner_member_role[]) or (select private.is_admin()))
  with check (private.is_partner_member(id, array['owner', 'manager']::public.partner_member_role[]) or (select private.is_admin()));
create policy partners_delete_admin on public.partners
  for delete to authenticated using ((select private.is_admin()));

-- partner_employees: members see their team; owners manage it.
create policy partner_employees_select_member on public.partner_employees
  for select to authenticated
  using (private.is_partner_member(partner_id) or (select private.is_admin()));
create policy partner_employees_owner_insert on public.partner_employees
  for insert to authenticated
  with check (private.is_partner_member(partner_id, array['owner']::public.partner_member_role[]) or (select private.is_admin()));
create policy partner_employees_owner_update on public.partner_employees
  for update to authenticated
  using (private.is_partner_member(partner_id, array['owner']::public.partner_member_role[]) or (select private.is_admin()))
  with check (private.is_partner_member(partner_id, array['owner']::public.partner_member_role[]) or (select private.is_admin()));
create policy partner_employees_owner_delete on public.partner_employees
  for delete to authenticated
  using (private.is_partner_member(partner_id, array['owner']::public.partner_member_role[]) or (select private.is_admin()));

-- partner_locations: owner/manager manage; other members read; admins all.
create policy partner_locations_select_member on public.partner_locations
  for select to authenticated
  using (private.is_partner_member(partner_id) or (select private.is_admin()));
create policy partner_locations_insert on public.partner_locations
  for insert to authenticated
  with check (private.is_partner_member(partner_id, array['owner', 'manager']::public.partner_member_role[]) or (select private.is_admin()));
create policy partner_locations_update on public.partner_locations
  for update to authenticated
  using (private.is_partner_member(partner_id, array['owner', 'manager']::public.partner_member_role[]) or (select private.is_admin()))
  with check (private.is_partner_member(partner_id, array['owner', 'manager']::public.partner_member_role[]) or (select private.is_admin()));
create policy partner_locations_delete on public.partner_locations
  for delete to authenticated
  using (private.is_partner_member(partner_id, array['owner', 'manager']::public.partner_member_role[]) or (select private.is_admin()));

-- service_areas: same rules as partner_locations.
create policy service_areas_select_member on public.service_areas
  for select to authenticated
  using (private.is_partner_member(partner_id) or (select private.is_admin()));
create policy service_areas_insert on public.service_areas
  for insert to authenticated
  with check (private.is_partner_member(partner_id, array['owner', 'manager']::public.partner_member_role[]) or (select private.is_admin()));
create policy service_areas_update on public.service_areas
  for update to authenticated
  using (private.is_partner_member(partner_id, array['owner', 'manager']::public.partner_member_role[]) or (select private.is_admin()))
  with check (private.is_partner_member(partner_id, array['owner', 'manager']::public.partner_member_role[]) or (select private.is_admin()));
create policy service_areas_delete on public.service_areas
  for delete to authenticated
  using (private.is_partner_member(partner_id, array['owner', 'manager']::public.partner_member_role[]) or (select private.is_admin()));

-- addresses: only the owning customer; admins may read for support.
create policy addresses_select_own on public.addresses
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));
create policy addresses_insert_own on public.addresses
  for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy addresses_update_own on public.addresses
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy addresses_delete_own on public.addresses
  for delete to authenticated
  using (user_id = (select auth.uid()));

-- Catalogue: anyone reads active rows; admins read all and write.
create policy service_categories_select on public.service_categories
  for select to anon, authenticated using (active or (select private.is_admin()));
create policy service_categories_admin_write on public.service_categories
  for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

create policy device_types_select on public.device_types
  for select to anon, authenticated using (active or (select private.is_admin()));
create policy device_types_admin_write on public.device_types
  for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

create policy brands_select on public.brands
  for select to anon, authenticated using (active or (select private.is_admin()));
create policy brands_admin_write on public.brands
  for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

create policy device_models_select on public.device_models
  for select to anon, authenticated using (active or (select private.is_admin()));
create policy device_models_admin_write on public.device_models
  for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

-- audit_logs: admins read; nobody writes through the API.
create policy audit_logs_admin_select on public.audit_logs
  for select to authenticated using ((select private.is_admin()));
