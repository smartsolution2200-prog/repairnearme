-- =============================================================================
-- RepairNearMe: business customer accounts (spec section 9, Phase 6 step 1)
--
-- * business_accounts: a company with its CVR number, address and invoice
--   email. Whoever registers it becomes its owner.
-- * business_employees: members with a role: owner, admin (company
--   administrator) or employee (spec: "Business owner, Company administrator,
--   Employee").
-- * business_invites: an owner invites company administrators or employees
--   by email, an administrator invites employees. The person accepts after
--   signing in with that email. No email is sent yet (no email provider).
-- * repair_jobs.business_id: a booking an employee made for the company.
--   Owners and administrators see the company's bookings through
--   business_jobs(); employees still see only their own bookings.
-- * All writes go through the functions below. A company sees only its own
--   members, invites and bookings; admins see all companies.
-- =============================================================================

create type public.business_member_role as enum ('owner', 'admin', 'employee');

create table public.business_accounts (
  id            uuid primary key default gen_random_uuid(),
  name          text not null check (char_length(name) between 2 and 200),
  cvr           text not null unique check (cvr ~ '^[0-9]{8}$'),
  street        text not null check (char_length(street) between 2 and 200),
  postcode      text not null check (postcode ~ '^[0-9]{4}$'),
  city          text not null check (char_length(city) between 2 and 100),
  invoice_email text not null check (char_length(invoice_email) <= 254 and invoice_email = lower(invoice_email)
                  and invoice_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  created_by    uuid references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create trigger business_accounts_set_updated_at
  before update on public.business_accounts
  for each row execute function private.set_updated_at();

create table public.business_employees (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.business_accounts (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  role        public.business_member_role not null,
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (business_id, user_id)
);
create index business_employees_user_id_idx on public.business_employees (user_id);
create trigger business_employees_set_updated_at
  before update on public.business_employees
  for each row execute function private.set_updated_at();

create table public.business_invites (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.business_accounts (id) on delete cascade,
  email       text not null check (char_length(email) <= 254 and email = lower(email)
                and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  role        public.business_member_role not null check (role in ('admin', 'employee')),
  invited_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  accepted_at timestamptz,
  accepted_by uuid references auth.users (id) on delete set null,
  revoked_at  timestamptz
);
create index business_invites_business_id_idx on public.business_invites (business_id);
create index business_invites_email_idx on public.business_invites (email);
create unique index business_invites_one_open on public.business_invites (business_id, email)
  where accepted_at is null and revoked_at is null;

alter table public.repair_jobs
  add column business_id uuid references public.business_accounts (id) on delete set null;
create index repair_jobs_business_id_idx on public.repair_jobs (business_id, created_at desc)
  where business_id is not null;

-- Is the signed-in user an active member (optionally with one of the roles)?
create function private.is_business_member(
  p_business_id uuid,
  p_roles public.business_member_role[] default null
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.business_employees be
    where be.business_id = p_business_id
      and be.user_id = (select auth.uid())
      and be.active
      and (p_roles is null or be.role = any (p_roles))
  );
$$;
revoke execute on function private.is_business_member(uuid, public.business_member_role[]) from public, anon;
grant execute on function private.is_business_member(uuid, public.business_member_role[]) to authenticated;

alter table public.business_accounts enable row level security;
alter table public.business_employees enable row level security;
alter table public.business_invites enable row level security;

create policy business_accounts_select on public.business_accounts
  for select to authenticated
  using (private.is_business_member(id) or (select private.is_admin()));
create policy business_employees_select on public.business_employees
  for select to authenticated
  using (private.is_business_member(business_id) or (select private.is_admin()));
create policy business_invites_select on public.business_invites
  for select to authenticated
  using (private.is_business_member(business_id, array['owner', 'admin']::public.business_member_role[])
         or (select private.is_admin()));

-- No direct writes: everything goes through the functions below.
revoke all on public.business_accounts, public.business_employees, public.business_invites from anon;
revoke insert, update, delete on public.business_accounts, public.business_employees, public.business_invites
  from authenticated;

-- Checks and tidies the company fields; raises 22023 with the field name as hint.
create function private.business_fields(
  p_name text, p_cvr text, p_street text, p_postcode text, p_city text, p_invoice_email text
)
returns text[]
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text[] := array[
    btrim(coalesce(p_name, '')),
    regexp_replace(coalesce(p_cvr, ''), '[[:space:]-]', '', 'g'),
    btrim(coalesce(p_street, '')),
    btrim(coalesce(p_postcode, '')),
    btrim(coalesce(p_city, '')),
    lower(btrim(coalesce(p_invoice_email, '')))
  ];
begin
  if char_length(v[1]) not between 2 and 200 then raise exception 'invalid name' using errcode = '22023', hint = 'name'; end if;
  if v[2] !~ '^[0-9]{8}$' then raise exception 'invalid cvr' using errcode = '22023', hint = 'cvr'; end if;
  if char_length(v[3]) not between 2 and 200 then raise exception 'invalid street' using errcode = '22023', hint = 'street'; end if;
  if v[4] !~ '^[0-9]{4}$' then raise exception 'invalid postcode' using errcode = '22023', hint = 'postcode'; end if;
  if char_length(v[5]) not between 2 and 100 then raise exception 'invalid city' using errcode = '22023', hint = 'city'; end if;
  if char_length(v[6]) > 254 or v[6] !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'invalid email' using errcode = '22023', hint = 'invoiceEmail';
  end if;
  return v;
end;
$$;

-- Register a company; the caller becomes its owner.
create function public.create_business_account(
  p_name text, p_cvr text, p_street text, p_postcode text, p_city text, p_invoice_email text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v text[];
  v_id uuid;
begin
  if v_uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  v := private.business_fields(p_name, p_cvr, p_street, p_postcode, p_city, p_invoice_email);
  if exists (select 1 from public.business_accounts where cvr = v[2]) then
    raise exception 'cvr already registered' using errcode = '23505', hint = 'cvr_taken';
  end if;
  insert into public.business_accounts (name, cvr, street, postcode, city, invoice_email, created_by)
  values (v[1], v[2], v[3], v[4], v[5], v[6], v_uid)
  returning id into v_id;
  insert into public.business_employees (business_id, user_id, role) values (v_id, v_uid, 'owner');
  perform private.write_audit_log('business.created', 'business_account', v_id::text, jsonb_build_object('cvr', v[2]));
  return v_id;
end;
$$;

-- Owners and company administrators edit the company details.
create function public.update_business_account(
  p_business_id uuid, p_name text, p_cvr text, p_street text, p_postcode text, p_city text, p_invoice_email text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v text[];
begin
  if not (private.is_business_member(p_business_id, array['owner', 'admin']::public.business_member_role[]) or private.is_admin()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  v := private.business_fields(p_name, p_cvr, p_street, p_postcode, p_city, p_invoice_email);
  if exists (select 1 from public.business_accounts where cvr = v[2] and id <> p_business_id) then
    raise exception 'cvr already registered' using errcode = '23505', hint = 'cvr_taken';
  end if;
  update public.business_accounts
     set name = v[1], cvr = v[2], street = v[3], postcode = v[4], city = v[5], invoice_email = v[6]
   where id = p_business_id;
  if not found then raise exception 'company not found' using errcode = 'P0002'; end if;
  perform private.write_audit_log('business.updated', 'business_account', p_business_id::text, '{}'::jsonb);
end;
$$;

-- Owners invite administrators or employees; administrators invite employees.
create function public.invite_business_member(p_business_id uuid, p_email text, p_role public.business_member_role)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_id uuid;
begin
  if p_role not in ('admin', 'employee') then
    raise exception 'invalid role' using errcode = '22023', hint = 'role';
  end if;
  if not (private.is_business_member(p_business_id, array['owner']::public.business_member_role[])
          or (p_role = 'employee' and private.is_business_member(p_business_id, array['admin']::public.business_member_role[]))
          or private.is_admin()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if char_length(v_email) > 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'invalid email' using errcode = '22023', hint = 'email';
  end if;
  if exists (
    select 1 from public.business_employees be join auth.users u on u.id = be.user_id
    where be.business_id = p_business_id and be.active and lower(u.email) = v_email
  ) then
    raise exception 'already a member' using errcode = '23505', hint = 'already_member';
  end if;
  if exists (select 1 from public.business_invites
             where business_id = p_business_id and email = v_email and accepted_at is null and revoked_at is null) then
    raise exception 'already invited' using errcode = '23505', hint = 'already_invited';
  end if;
  insert into public.business_invites (business_id, email, role, invited_by)
  values (p_business_id, v_email, p_role, (select auth.uid()))
  returning id into v_id;
  perform private.write_audit_log('business.invite_created', 'business_account', p_business_id::text,
    jsonb_build_object('role', p_role));
  return v_id;
end;
$$;

-- Withdraw an open invite (owners; administrators for employee invites).
create function public.revoke_business_invite(p_invite_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.business_invites;
begin
  select * into v from public.business_invites where id = p_invite_id and accepted_at is null and revoked_at is null for update;
  if v.id is null then raise exception 'invite not found' using errcode = 'P0002'; end if;
  if not (private.is_business_member(v.business_id, array['owner']::public.business_member_role[])
          or (v.role = 'employee' and private.is_business_member(v.business_id, array['admin']::public.business_member_role[]))
          or private.is_admin()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.business_invites set revoked_at = now() where id = v.id;
  perform private.write_audit_log('business.invite_revoked', 'business_account', v.business_id::text,
    jsonb_build_object('role', v.role));
end;
$$;

-- Accept an invite sent to the signed-in user's email address.
create function public.accept_business_invite(p_invite_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_email text;
  v public.business_invites;
begin
  if v_uid is null then raise exception 'sign in to accept' using errcode = '42501'; end if;
  select lower(email) into v_email from auth.users where id = v_uid;
  select * into v from public.business_invites
    where id = p_invite_id and accepted_at is null and revoked_at is null for update;
  if v.id is null or v.email <> v_email then
    raise exception 'invite not found' using errcode = 'P0002';
  end if;
  insert into public.business_employees (business_id, user_id, role, active)
  values (v.business_id, v_uid, v.role, true)
  on conflict (business_id, user_id) do update
    set role = case when public.business_employees.role = 'owner' then 'owner'::public.business_member_role
                    else excluded.role end,
        active = true;
  update public.business_invites set accepted_at = now(), accepted_by = v_uid where id = v.id;
  perform private.write_audit_log('business.invite_accepted', 'business_account', v.business_id::text,
    jsonb_build_object('role', v.role));
  return v.business_id;
end;
$$;

-- Open invites for the signed-in user's email, with the company name.
create function public.my_business_invites()
returns table (invite_id uuid, business_name text, role public.business_member_role, created_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select i.id, b.name, i.role, i.created_at
  from public.business_invites i
  join public.business_accounts b on b.id = i.business_id
  where i.accepted_at is null and i.revoked_at is null
    and i.email = (select lower(u.email) from auth.users u where u.id = (select auth.uid()))
  order by i.created_at;
$$;

-- Owners change a member's role (admin/employee) or switch them off. The
-- owner row itself is never changed here, so a company always keeps its owner.
create function public.set_business_member(p_member_id uuid, p_role public.business_member_role, p_active boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.business_employees;
begin
  select * into v from public.business_employees where id = p_member_id for update;
  if v.id is null then raise exception 'member not found' using errcode = 'P0002'; end if;
  if not (private.is_business_member(v.business_id, array['owner']::public.business_member_role[]) or private.is_admin()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if v.role = 'owner' then
    raise exception 'the owner cannot be changed here' using errcode = '42501', hint = 'owner';
  end if;
  if p_role not in ('admin', 'employee') or p_active is null then
    raise exception 'invalid role' using errcode = '22023', hint = 'role';
  end if;
  update public.business_employees set role = p_role, active = p_active where id = v.id;
  perform private.write_audit_log('business.member_changed', 'business_account', v.business_id::text,
    jsonb_build_object('from_role', v.role, 'to_role', p_role, 'active', p_active));
end;
$$;

-- Members of a company with names and emails, for its members (and admins).
create function public.business_team(p_business_id uuid)
returns table (member_id uuid, user_id uuid, full_name text, email text, role public.business_member_role,
               active boolean, joined_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select be.id, be.user_id, pr.full_name, u.email::text, be.role, be.active, be.created_at
  from public.business_employees be
  join auth.users u on u.id = be.user_id
  left join public.profiles pr on pr.id = be.user_id
  where be.business_id = p_business_id
    and (private.is_business_member(p_business_id) or private.is_admin())
  order by be.active desc, be.role, be.created_at;
$$;

-- An employee marks their own new booking as made for the company.
create function public.link_job_to_business(p_job_id uuid, p_business_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.repair_jobs;
begin
  select * into v from public.repair_jobs where id = p_job_id for update;
  if v.id is null or v.customer_id <> (select auth.uid()) then
    raise exception 'booking not found' using errcode = 'P0002';
  end if;
  if not private.is_business_member(p_business_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if v.business_id is not null or v.status <> 'requested' then
    raise exception 'booking cannot be moved' using errcode = '42501';
  end if;
  update public.repair_jobs set business_id = p_business_id where id = v.id;
  perform private.write_audit_log('repair_job.business_linked', 'repair_job', v.id::text,
    jsonb_build_object('business_id', p_business_id));
end;
$$;

-- The company's bookings, for owners and company administrators (and admins).
-- Only what the company needs to follow its devices; no shop-internal notes.
create function public.business_jobs(p_business_id uuid)
returns table (job_id uuid, reference text, status public.repair_job_status, created_at timestamptz,
               status_changed_at timestamptz, booked_by text, shop text, category_id uuid, brand_id uuid,
               device_model text, service_type public.repair_service_type)
language sql
stable
security definer
set search_path = ''
as $$
  select j.id, j.reference, j.status, j.created_at, j.status_changed_at,
         coalesce(nullif(pr.full_name, ''), u.email::text), p.display_name, j.category_id, j.brand_id,
         j.device_model, j.service_type
  from public.repair_jobs j
  join public.partners p on p.id = j.partner_id
  left join auth.users u on u.id = j.customer_id
  left join public.profiles pr on pr.id = j.customer_id
  where j.business_id = p_business_id
    and (private.is_business_member(p_business_id, array['owner', 'admin']::public.business_member_role[]) or private.is_admin())
  order by j.created_at desc
  limit 500;
$$;

revoke execute on function private.business_fields(text, text, text, text, text, text) from public, anon, authenticated;
revoke execute on function public.create_business_account(text, text, text, text, text, text) from public, anon;
revoke execute on function public.update_business_account(uuid, text, text, text, text, text, text) from public, anon;
revoke execute on function public.invite_business_member(uuid, text, public.business_member_role) from public, anon;
revoke execute on function public.revoke_business_invite(uuid) from public, anon;
revoke execute on function public.accept_business_invite(uuid) from public, anon;
revoke execute on function public.my_business_invites() from public, anon;
revoke execute on function public.set_business_member(uuid, public.business_member_role, boolean) from public, anon;
revoke execute on function public.business_team(uuid) from public, anon;
revoke execute on function public.link_job_to_business(uuid, uuid) from public, anon;
revoke execute on function public.business_jobs(uuid) from public, anon;
grant execute on function public.create_business_account(text, text, text, text, text, text) to authenticated;
grant execute on function public.update_business_account(uuid, text, text, text, text, text, text) to authenticated;
grant execute on function public.invite_business_member(uuid, text, public.business_member_role) to authenticated;
grant execute on function public.revoke_business_invite(uuid) to authenticated;
grant execute on function public.accept_business_invite(uuid) to authenticated;
grant execute on function public.my_business_invites() to authenticated;
grant execute on function public.set_business_member(uuid, public.business_member_role, boolean) to authenticated;
grant execute on function public.business_team(uuid) to authenticated;
grant execute on function public.link_job_to_business(uuid, uuid) to authenticated;
grant execute on function public.business_jobs(uuid) to authenticated;
