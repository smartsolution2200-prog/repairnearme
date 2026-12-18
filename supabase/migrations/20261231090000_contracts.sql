-- Contracts and signing: one agreement per kind of partner (shop, private
-- technician, kiosk), in Danish and English. A contract is a draft until an
-- admin opens it for signing; after that its text can never change again, and
-- a correction is a new version that is signed again. New shops, technicians and kiosks cannot start
-- before they have signed; those that existed before this are only reminded.
-- Also: a private technician's start level (which repairs, how many open
-- jobs), and a photo at every kiosk hand-over.

create table public.contract_versions (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('shop', 'technician', 'kiosk')),
  version integer not null check (version > 0),
  status text not null default 'draft' check (status in ('draft', 'approved', 'retired')),
  body_da text not null check (char_length(body_da) between 200 and 60000),
  body_en text not null check (char_length(body_en) between 200 and 60000),
  -- Who read the text through before it was opened, if anyone.
  reviewed_by text check (char_length(reviewed_by) between 2 and 200),
  approved_by uuid references auth.users (id) on delete set null,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (kind, version),
  check (status = 'draft' or approved_at is not null)
);
create unique index contract_versions_one_draft on public.contract_versions (kind) where status = 'draft';
create unique index contract_versions_one_approved on public.contract_versions (kind) where status = 'approved';

-- Who must sign. subject_id is the shop, the technician application or the
-- kiosk. No row means: a new one, which must sign before it can start.
create table public.contract_parties (
  kind text not null check (kind in ('shop', 'technician', 'kiosk')),
  subject_id uuid not null,
  required boolean not null default true,
  -- The company behind a kiosk (shops and technicians already gave theirs).
  party_name text check (char_length(party_name) between 2 and 200),
  party_cvr text check (party_cvr ~ '^\d{8}$'),
  -- An admin checked the ID or the CVR number. Nobody signs before that.
  checked_at timestamptz,
  checked_by uuid references auth.users (id) on delete set null,
  check_note text check (char_length(check_note) <= 300),
  primary key (kind, subject_id)
);

-- A signature keeps a full copy of what was signed.
create table public.contract_signatures (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null references public.contract_versions (id),
  kind text not null,
  version integer not null,
  subject_id uuid not null,
  party_name text not null,
  party_cvr text,
  party_address text,
  signer_name text not null check (char_length(signer_name) between 3 and 200),
  user_id uuid references auth.users (id) on delete set null,
  locale text not null check (locale in ('da', 'en')),
  body text not null,
  body_sha256 text not null,
  checked_at timestamptz not null,
  signed_at timestamptz not null default now(),
  unique (version_id, subject_id)
);
create index contract_signatures_subject on public.contract_signatures (kind, subject_id);

alter table public.contract_versions enable row level security;
alter table public.contract_parties enable row level security;
alter table public.contract_signatures enable row level security;
-- Closed to the website's users; everything goes through the functions below.
revoke all on public.contract_versions, public.contract_parties, public.contract_signatures from anon, authenticated;

create function private.contract_versions_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then raise exception 'an approved contract is kept' using errcode = '42501'; end if;
    return old;
  end if;
  if old.status <> 'draft' and (new.body_da, new.body_en, new.kind, new.version) is distinct from (old.body_da, old.body_en, old.kind, old.version) then
    raise exception 'an approved contract cannot change' using errcode = '42501';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
create trigger contract_versions_guard before update or delete on public.contract_versions
  for each row execute function private.contract_versions_guard();

create function private.contract_signatures_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  -- Only the link to a deleted login may go; the signed record stays.
  if tg_op = 'UPDATE' and new.user_id is null and (to_jsonb(new) - 'user_id') = (to_jsonb(old) - 'user_id') then
    return new;
  end if;
  raise exception 'a signature cannot change' using errcode = '42501';
end;
$$;
create trigger contract_signatures_guard before update or delete on public.contract_signatures
  for each row execute function private.contract_signatures_guard();

-- Everyone who is already here is reminded, not blocked.
insert into public.contract_parties (kind, subject_id, required, checked_at, checked_by)
  select 'shop', id, false, approved_at, approved_by from public.partners where status in ('approved', 'suspended');
insert into public.contract_parties (kind, subject_id, required, checked_at)
  select 'technician', id, false, decided_at from public.technician_applications where status = 'approved';
insert into public.contract_parties (kind, subject_id, required)
  select 'kiosk', id, false from public.collection_points;

-- ---------------------------------------------------------------- reading

-- May this one work: signed (any version), or here before contracts existed.
create function private.contract_ok(p_kind text, p_subject uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.contract_signatures s where s.kind = p_kind and s.subject_id = p_subject)
      or exists (select 1 from public.contract_parties c where c.kind = p_kind and c.subject_id = p_subject and not c.required);
$$;

-- The other side of a contract. No row: unknown, or not at a step where it signs.
create function private.contract_party(p_kind text, p_subject uuid)
returns table (name text, cvr text, address text, stage text)
language sql stable security definer set search_path = '' as $$
  select p.legal_name, p.cvr,
         (select l.street || ', ' || l.postcode || ' ' || l.city from public.partner_locations l where l.partner_id = p.id order by l.created_at limit 1),
         p.status::text
    from public.partners p where p_kind = 'shop' and p.id = p_subject and p.status in ('pending', 'approved', 'suspended')
  union all
  select a.full_name, a.cvr, a.area, a.status
    from public.technician_applications a where p_kind = 'technician' and a.id = p_subject and a.status in ('interview', 'trial', 'approved')
  union all
  select coalesce(c.party_name, k.name), c.party_cvr, k.street || ', ' || k.postcode || ' ' || k.city, case when k.active then 'active' else 'inactive' end
    from public.collection_points k left join public.contract_parties c on c.kind = 'kiosk' and c.subject_id = k.id
   where p_kind = 'kiosk' and k.id = p_subject;
$$;

-- One party's contract: what there is to sign and what was signed.
create function private.contract_state(p_kind text, p_subject uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'kind', p_kind, 'subject_id', p_subject, 'name', p.name, 'cvr', p.cvr, 'address', p.address, 'stage', p.stage,
    'ok', private.contract_ok(p_kind, p_subject),
    'checked_at', c.checked_at,
    -- The text is shown only once it can be signed.
    'current', (select jsonb_build_object('id', v.id, 'version', v.version, 'body_da', v.body_da, 'body_en', v.body_en)
                  from public.contract_versions v where v.kind = p_kind and v.status = 'approved'),
    'signatures', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'version_id', s.version_id, 'version', s.version,
        'signer_name', s.signer_name, 'signed_at', s.signed_at) order by s.signed_at desc)
      from public.contract_signatures s where s.kind = p_kind and s.subject_id = p_subject), '[]'::jsonb))
  from private.contract_party(p_kind, p_subject) p
  left join public.contract_parties c on c.kind = p_kind and c.subject_id = p_subject;
$$;

create function public.my_contracts() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(s.state), '[]'::jsonb) from (
    select private.contract_state('shop', e.partner_id) as state
      from public.partner_employees e where e.user_id = (select auth.uid()) and e.active and e.role = 'owner'
    union all
    select private.contract_state('technician', a.id)
      from public.technician_applications a where a.user_id = (select auth.uid())) s
  where s.state is not null;
$$;

-- ---------------------------------------------------------------- signing

create function private.sign_contract(p_kind text, p_subject uuid, p_version uuid, p_name text, p_locale text, p_user uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v public.contract_versions;
  c public.contract_parties;
  p record;
  v_body text;
  v_id uuid;
  v_name text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
begin
  -- Locked, so a contract cannot be replaced while it is being signed.
  select * into v from public.contract_versions where id = p_version and kind = p_kind for share;
  if v.id is null or v.status <> 'approved' then
    raise exception 'this contract cannot be signed' using errcode = '22023', hint = 'changed';
  end if;
  select * into p from private.contract_party(p_kind, p_subject);
  if p.name is null or p.stage in ('suspended', 'inactive') then
    raise exception 'nothing to sign' using errcode = 'P0002';
  end if;
  select * into c from public.contract_parties where kind = p_kind and subject_id = p_subject;
  if c.checked_at is null then
    raise exception 'the identity is not checked yet' using errcode = '22023', hint = 'unchecked';
  end if;
  if char_length(v_name) not between 3 and 200 then
    raise exception 'name missing' using errcode = '22023', hint = 'name';
  end if;
  if p_locale is null or p_locale not in ('da', 'en') then
    raise exception 'unknown language' using errcode = '22023';
  end if;
  v_body := case p_locale when 'da' then v.body_da else v.body_en end;
  insert into public.contract_signatures (version_id, kind, version, subject_id, party_name, party_cvr, party_address, signer_name,
    user_id, locale, body, body_sha256, checked_at)
  values (v.id, p_kind, v.version, p_subject, p.name, p.cvr, p.address, v_name, p_user, p_locale, v_body,
    encode(sha256(convert_to(v_body, 'UTF8')), 'hex'), c.checked_at)
  on conflict (version_id, subject_id) do nothing
  returning id into v_id;
  if v_id is null then
    raise exception 'already signed' using errcode = '22023', hint = 'signed';
  end if;
  if p_kind = 'technician' then
    update public.technician_applications set contract_signed_on = (now() at time zone 'Europe/Copenhagen')::date where id = p_subject;
  end if;
  perform private.write_audit_log('contract.signed', p_kind, p_subject::text,
    jsonb_build_object('signature_id', v_id, 'version', v.version, 'locale', p_locale));
  return v_id;
end;
$$;

-- A shop's owner or the technician signs. Returns the signature.
create function public.sign_contract(p_kind text, p_subject uuid, p_version uuid, p_name text, p_accept boolean, p_locale text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null or not coalesce(
      (p_kind = 'shop' and private.is_partner_member(p_subject, array['owner']::public.partner_member_role[]))
      or (p_kind = 'technician' and exists (select 1 from public.technician_applications a where a.id = p_subject and a.user_id = v_uid)), false) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_accept is distinct from true then
    raise exception 'the contract was not accepted' using errcode = '22023', hint = 'accept';
  end if;
  return private.sign_contract(p_kind, p_subject, p_version, p_name, p_locale, v_uid);
end;
$$;

-- The signed copy, for both sides.
create function public.contract_signature(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select to_jsonb(s) - 'user_id' from public.contract_signatures s
   where s.id = p_id and ((select private.is_admin())
      or (s.kind = 'shop' and private.is_partner_member(s.subject_id, array['owner']::public.partner_member_role[]))
      or (s.kind = 'technician' and exists (select 1 from public.technician_applications a where a.id = s.subject_id and a.user_id = (select auth.uid()))));
$$;

-- The kiosk has no login: it signs in its own app (service role only).
create function public.kiosk_contract(p_key_hash text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select private.contract_state('kiosk', k.id) from private.kiosk_by_key(p_key_hash) k where k.id is not null;
$$;

create function public.kiosk_sign_contract(p_key_hash text, p_version uuid, p_name text, p_accept boolean, p_locale text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  k public.collection_points;
begin
  k := private.kiosk_by_key(p_key_hash);
  if k.id is null then raise exception 'unknown kiosk' using errcode = '42501'; end if;
  if p_accept is distinct from true then
    raise exception 'the contract was not accepted' using errcode = '22023', hint = 'accept';
  end if;
  return private.sign_contract('kiosk', k.id, p_version, p_name, p_locale, null);
end;
$$;

create function public.kiosk_contract_signature(p_key_hash text, p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select to_jsonb(s) - 'user_id' from public.contract_signatures s, private.kiosk_by_key(p_key_hash) k
   where s.id = p_id and s.kind = 'kiosk' and s.subject_id = k.id;
$$;

-- ---------------------------------------------------------------- admin

create function public.admin_contracts() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return jsonb_build_object(
    'versions', coalesce((select jsonb_agg(to_jsonb(v) - 'approved_by' order by v.kind, v.version desc) from public.contract_versions v), '[]'::jsonb),
    'parties', coalesce((select jsonb_agg((x.state #- '{current}') || jsonb_build_object('required', coalesce(c.required, true), 'check_note', c.check_note)
        order by x.kind, x.state ->> 'name')
      from (select 'shop' as kind, p.id, private.contract_state('shop', p.id) as state from public.partners p
            union all select 'technician', a.id, private.contract_state('technician', a.id) from public.technician_applications a
            union all select 'kiosk', k.id, private.contract_state('kiosk', k.id) from public.collection_points k) x
      left join public.contract_parties c on c.kind = x.kind and c.subject_id = x.id
      where x.state is not null), '[]'::jsonb));
end;
$$;

-- The admin saw an ID or looked the CVR number up (or takes that back before a signature).
create function public.admin_check_contract_party(p_kind text, p_subject uuid, p_checked boolean, p_note text, p_name text default null, p_cvr text default null)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin();
  if not exists (select 1 from private.contract_party(p_kind, p_subject)) then
    raise exception 'unknown party' using errcode = 'P0002';
  end if;
  if p_kind = 'kiosk' and p_checked and (nullif(btrim(p_name), '') is null or coalesce(p_cvr, '') !~ '^\d{8}$') then
    raise exception 'company name and CVR are needed' using errcode = '22023', hint = 'company';
  end if;
  insert into public.contract_parties as c (kind, subject_id, party_name, party_cvr, checked_at, checked_by, check_note)
  values (p_kind, p_subject, case when p_kind = 'kiosk' then nullif(btrim(p_name), '') end, case when p_kind = 'kiosk' then nullif(p_cvr, '') end,
    case when p_checked then now() end, case when p_checked then (select auth.uid()) end, nullif(left(btrim(coalesce(p_note, '')), 300), ''))
  on conflict (kind, subject_id) do update set checked_at = excluded.checked_at, checked_by = excluded.checked_by, check_note = excluded.check_note,
    party_name = coalesce(excluded.party_name, c.party_name), party_cvr = coalesce(excluded.party_cvr, c.party_cvr);
  perform private.write_audit_log(case when p_checked then 'contract.identity_checked' else 'contract.identity_unchecked' end, p_kind, p_subject::text, '{}'::jsonb);
end;
$$;

-- Saves the draft, or starts the next version when the last one is approved.
create function public.admin_save_contract(p_kind text, p_body_da text, p_body_en text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  -- Form fields send CRLF line ends.
  v_da text := btrim(replace(p_body_da, chr(13), ''), E' \n');
  v_en text := btrim(replace(p_body_en, chr(13), ''), E' \n');
begin
  perform private.require_admin();
  update public.contract_versions set body_da = v_da, body_en = v_en where kind = p_kind and status = 'draft' returning id into v_id;
  if v_id is null then
    insert into public.contract_versions (kind, version, body_da, body_en)
    values (p_kind, 1 + coalesce((select max(version) from public.contract_versions where kind = p_kind), 0), v_da, v_en)
    returning id into v_id;
  end if;
  perform private.write_audit_log('contract.draft_saved', 'contract', v_id::text, jsonb_build_object('kind', p_kind));
  return v_id;
end;
$$;

-- Opens a contract for signing; an earlier version can then no longer be signed.
create function public.admin_approve_contract(p_version uuid, p_reviewed_by text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v public.contract_versions;
begin
  perform private.require_admin();
  select * into v from public.contract_versions where id = p_version for update;
  if v.id is null or v.status <> 'draft' then
    raise exception 'not a draft' using errcode = '22023', hint = 'changed';
  end if;
  -- Notes to fill in, such as [SUM], must be gone.
  if (v.body_da || v.body_en) ~ '\[' then
    raise exception 'open questions in the text' using errcode = '22023', hint = 'open_questions';
  end if;
  update public.contract_versions set status = 'retired' where kind = v.kind and status = 'approved';
  update public.contract_versions set status = 'approved', reviewed_by = nullif(left(btrim(p_reviewed_by), 200), ''), approved_by = (select auth.uid()), approved_at = now()
   where id = v.id;
  perform private.write_audit_log('contract.approved', 'contract', v.id::text,
    jsonb_build_object('kind', v.kind, 'version', v.version));
end;
$$;

-- ---------------------------------------------------------------- no start without a signature

-- A shop cannot be approved (and so is not shown or booked) before it signed.
create function private.partners_signed_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' and new.status = 'approved' and (tg_op = 'INSERT' or old.status is distinct from 'approved')
     and not private.contract_ok('shop', new.id) then
    raise exception 'the contract is not signed' using errcode = '22023', hint = 'contract';
  end if;
  return new;
end;
$$;
-- Named to run after partners_guard, which refuses anyone but an admin first.
create trigger partners_signed_guard before insert or update of status on public.partners
  for each row execute function private.partners_signed_guard();

-- A kiosk is not offered before it signed.
create or replace function public.kiosks_for_partner(p_partner_id uuid)
returns table (id uuid, name text, street text, postcode text, city text, hours_note text)
language sql stable security definer set search_path = '' as $$
  select k.id, k.name, k.street, k.postcode, k.city, k.hours_note
    from public.collection_points k
    join public.collection_point_partners kp on kp.point_id = k.id
    join public.partners p on p.id = kp.partner_id and p.status = 'approved' and p.offers_dropoff
   where kp.partner_id = p_partner_id and k.active and k.key_hash is not null and private.contract_ok('kiosk', k.id)
   order by k.postcode, k.name;
$$;

-- Who the customer's agreement is with, shown before booking (e-commerce rules).
create function public.partner_contract_party(p_partner_id uuid) returns table (legal_name text, cvr text)
language sql stable security definer set search_path = '' as $$
  select p.legal_name, p.cvr from public.partners p where p.id = p_partner_id and p.status = 'approved';
$$;

-- ---------------------------------------------------------------- private technicians start with few jobs

alter table public.technician_applications
  add column allowed_repair_types text[] not null default '{}',
  add column max_open_jobs integer check (max_open_jobs between 1 and 100);
alter table public.repair_jobs add column technician_id uuid references auth.users (id) on delete set null;
create index repair_jobs_technician on public.repair_jobs (technician_id) where technician_id is not null;

-- The caller's level at this shop. Only private technicians (an approved
-- application) have one; a shop's own employees and managers do not.
create function private.technician_level(p_partner uuid, p_user uuid) returns public.technician_applications
language sql stable security definer set search_path = '' as $$
  select a.* from public.technician_applications a
    join public.partner_employees e on e.partner_id = a.partner_id and e.user_id = a.user_id and e.role = 'technician'
   where a.user_id = p_user and a.partner_id = p_partner and a.status = 'approved';
$$;

create function private.has_technician_level() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.technician_applications a where a.user_id = (select auth.uid()) and a.status = 'approved')
     and not private.is_admin();
$$;

-- They see their own jobs, and accepted jobs of their repair types that nobody has.
create function private.technician_may_see(p_partner uuid, p_category uuid, p_technician uuid, p_status public.repair_job_status) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  a public.technician_applications;
begin
  if p_technician = (select auth.uid()) then return true; end if;
  a := private.technician_level(p_partner, (select auth.uid()));
  return a.id is null or (p_technician is null and p_status = 'accepted'
    and exists (select 1 from public.service_categories c where c.id = p_category and c.slug = any (a.allowed_repair_types)));
end;
$$;

-- On top of the existing rules. Photos, messages, prices and history follow,
-- because their rules look the job up with the reader's own rights.
create policy repair_jobs_technician_level on public.repair_jobs as restrictive for select to authenticated
  using (not (select private.has_technician_level()) or customer_id = (select auth.uid())
    or private.technician_may_see(partner_id, category_id, technician_id, status));

-- And they work only on jobs that are theirs.
create function private.may_work_job(p_partner uuid, p_customer uuid, p_technician uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) is null or p_customer = (select auth.uid()) or p_technician is not distinct from (select auth.uid())
      or (private.technician_level(p_partner, (select auth.uid()))).id is null or private.is_admin();
$$;

create function private.repair_jobs_technician_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.partner_id is distinct from old.partner_id then
    new.technician_id := null;
  end if;
  if not private.may_work_job(new.partner_id, new.customer_id, new.technician_id) then
    raise exception 'take the job first' using errcode = '42501', hint = 'technician';
  end if;
  return new;
end;
$$;
create trigger repair_jobs_technician_guard before update on public.repair_jobs
  for each row execute function private.repair_jobs_technician_guard();

create function private.repair_job_child_technician_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.repair_jobs j where j.id = new.job_id and private.may_work_job(j.partner_id, j.customer_id, j.technician_id)) then
    raise exception 'take the job first' using errcode = '42501', hint = 'technician';
  end if;
  return new;
end;
$$;
create trigger repair_job_media_technician_guard before insert on public.repair_job_media
  for each row execute function private.repair_job_child_technician_guard();
create trigger repair_job_quotes_technician_guard before insert on public.repair_job_quotes
  for each row execute function private.repair_job_child_technician_guard();
create trigger repair_job_messages_technician_guard before insert on public.repair_job_messages
  for each row execute function private.repair_job_child_technician_guard();

create or replace function public.can_manage_job_payment(p_payment_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.repair_job_payments p join public.repair_jobs j on j.id = p.job_id
    where p.id = p_payment_id and ((private.is_partner_member(p.partner_id) and private.may_work_job(j.partner_id, j.customer_id, j.technician_id))
      or private.is_admin()));
$$;

create or replace function public.job_kiosks(p_job_ids uuid[])
returns table (job_id uuid, stage text, code text, due_at timestamptz, dropped_at timestamptz, collected_at timestamptz,
  returned_at timestamptz, handed_at timestamptz, name text, street text, postcode text, city text, phone text, hours_note text)
language sql stable security definer set search_path = '' as $$
  select h.job_id, h.stage,
    case when j.customer_id = (select auth.uid()) then h.customer_code
         when private.is_partner_member(j.partner_id) and j.status not in ('requested', 'rejected')
              and private.may_work_job(j.partner_id, j.customer_id, j.technician_id) then h.shop_code end,
    h.due_at, h.dropped_at, h.collected_at, h.returned_at, h.handed_at,
    k.name, k.street, k.postcode, k.city, k.phone, k.hours_note
  from public.kiosk_handovers h
  join public.repair_jobs j on j.id = h.job_id
  join public.collection_points k on k.id = h.point_id
  where h.job_id = any (p_job_ids)
    and (j.customer_id = (select auth.uid()) or private.is_partner_member(j.partner_id) or (select private.is_admin()));
$$;

-- An owner or manager gives a job to a technician (or takes it back with
-- null); a technician takes a free one. The admin's level counts both ways.
create function public.assign_job_technician(p_job_id uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  j public.repair_jobs;
  a public.technician_applications;
  v_lead boolean;
begin
  select * into j from public.repair_jobs where id = p_job_id for update;
  v_lead := private.is_partner_member(j.partner_id, array['owner', 'manager']::public.partner_member_role[]) or private.is_admin();
  if j.id is null or v_uid is null or not (v_lead or private.is_partner_member(j.partner_id)) then
    raise exception 'job not found' using errcode = 'P0002';
  end if;
  if not v_lead and (p_user is distinct from v_uid or j.technician_id is not null) then
    raise exception 'the job is taken' using errcode = '42501', hint = 'taken';
  end if;
  if j.status in ('requested', 'rejected', 'cancelled', 'completed') or (not v_lead and j.status <> 'accepted') then
    raise exception 'not at this step' using errcode = '22023', hint = 'transition';
  end if;
  if p_user is not null then
    if not exists (select 1 from public.partner_employees e where e.partner_id = j.partner_id and e.user_id = p_user and e.active) then
      raise exception 'not in this team' using errcode = '22023', hint = 'member';
    end if;
    a := private.technician_level(j.partner_id, p_user);
    if a.id is not null then
      -- One at a time, so two quick taps cannot pass the limit.
      perform 1 from public.technician_applications t where t.id = a.id for update;
      if not exists (select 1 from public.service_categories c where c.id = j.category_id and c.slug = any (a.allowed_repair_types)) then
        raise exception 'not this repair type yet' using errcode = '22023', hint = 'type';
      end if;
      if (select count(*) from public.repair_jobs o where o.technician_id = p_user and o.partner_id = j.partner_id and o.id <> j.id
            and o.status not in ('completed', 'cancelled', 'rejected')) >= coalesce(a.max_open_jobs, 0) then
        raise exception 'too many open jobs' using errcode = '22023', hint = 'max';
      end if;
    end if;
  end if;
  update public.repair_jobs set technician_id = p_user where id = p_job_id;
  perform private.write_audit_log('repair_job.technician', 'repair_job', p_job_id::text, jsonb_build_object('from', j.technician_id, 'to', p_user));
end;
$$;

-- Which repairs and how many open jobs; an admin can widen it at any time.
create function public.admin_set_technician_level(p_application uuid, p_types text[], p_max integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin();
  if cardinality(coalesce(p_types, '{}')) = 0 or p_max is null or p_max not between 1 and 100
     or exists (select 1 from unnest(p_types) t where t not in (select slug from public.service_categories)) then
    raise exception 'choose repairs and a number' using errcode = '22023', hint = 'level';
  end if;
  update public.technician_applications set allowed_repair_types = p_types, max_open_jobs = p_max where id = p_application and status <> 'rejected';
  if not found then raise exception 'application not found' using errcode = 'P0002'; end if;
  perform private.write_audit_log('technician_application.level', 'technician_application', p_application::text,
    jsonb_build_object('types', to_jsonb(p_types), 'max', p_max));
end;
$$;

-- Those already approved keep all the repairs they applied with.
update public.technician_applications set allowed_repair_types = repair_types, max_open_jobs = 100 where status = 'approved';

-- As before, but the contract is the technician's own signature (no tick by
-- an admin) and a start level is needed before approval.
create or replace function public.admin_review_technician_application(
  p_application uuid, p_action text, p_value text default null, p_note text default null, p_partner uuid default null)
returns table (user_id uuid, status text, status_changed boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.technician_applications;
  v_next text := p_value;
begin
  if not private.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  select * into a from public.technician_applications t where t.id = p_application for update;
  if a.id is null then
    raise exception 'application not found' using errcode = 'P0002';
  end if;
  if a.status in ('approved', 'rejected') and p_action <> 'notes' then
    raise exception 'the application is closed' using errcode = '22023', hint = 'closed';
  end if;

  if p_action = 'notes' then
    update public.technician_applications t set admin_notes = nullif(left(coalesce(p_note, ''), 4000), '') where t.id = a.id;
  elsif p_action = 'test' then
    if p_value not in ('passed', 'failed') then raise exception 'bad value' using errcode = '22023'; end if;
    update public.technician_applications t set test_result = p_value, test_note = nullif(left(coalesce(p_note, ''), 1000), '') where t.id = a.id;
  elsif p_action = 'record' then
    if p_value not in ('yes', 'no') then raise exception 'bad value' using errcode = '22023'; end if;
    update public.technician_applications t set record_seen_on = case when p_value = 'yes' then current_date end where t.id = a.id;
  elsif p_action = 'status' then
    if not ((a.status = 'applied' and v_next in ('interview', 'rejected'))
         or (a.status = 'interview' and v_next in ('trial', 'rejected'))
         or (a.status = 'trial' and v_next in ('approved', 'rejected'))) then
      raise exception 'not allowed from this step' using errcode = '22023', hint = 'transition';
    end if;
    if v_next = 'approved' then
      if a.test_result is distinct from 'passed' or a.record_seen_on is null or not private.contract_ok('technician', a.id) or a.max_open_jobs is null then
        raise exception 'test, record, contract and start level are needed first' using errcode = '22023', hint = 'requirements';
      end if;
      if p_partner is null or not exists (select 1 from public.partners pa where pa.id = p_partner and pa.status = 'approved') then
        raise exception 'choose an approved shop' using errcode = '22023', hint = 'partner';
      end if;
      insert into public.partner_employees (partner_id, user_id, role, active)
      values (p_partner, a.user_id, 'technician', true)
      on conflict on constraint partner_employees_partner_id_user_id_key do update set active = true;
    end if;
    update public.technician_applications t
       set status = v_next,
           partner_id = case when v_next = 'approved' then p_partner else t.partner_id end,
           decided_at = case when v_next in ('approved', 'rejected') then now() else t.decided_at end
     where t.id = a.id;
  else
    raise exception 'unknown action' using errcode = '22023';
  end if;

  perform private.write_audit_log('technician_application.' || p_action, 'technician_application', a.id::text,
    jsonb_strip_nulls(jsonb_build_object('value', p_value, 'from', a.status, 'partner_id', p_partner)));
  return query select a.user_id, coalesce(case when p_action = 'status' then v_next end, a.status),
    p_action = 'status';
end;
$$;

-- ---------------------------------------------------------------- a photo at every kiosk hand-over

alter table public.repair_job_media drop constraint repair_job_media_stage_check;
alter table public.repair_job_media add constraint repair_job_media_stage_check
  check (stage in ('intake', 'before', 'after', 'other', 'handover'));
alter table public.repair_job_media drop constraint repair_job_media_uploader_kind_check;
alter table public.repair_job_media add constraint repair_job_media_uploader_kind_check
  check (uploader_kind in ('partner', 'admin', 'kiosk'));

-- The step and its photo are stored together or not at all.
drop function public.kiosk_step(text, text, text);
create function public.kiosk_step(p_key_hash text, p_code text, p_action text, p_photo text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  f record;
begin
  select * into f from private.kiosk_find(p_key_hash, p_code);
  if f.job_id is null or f.blocked is not null then
    raise exception 'step not possible' using errcode = '22023', hint = f.blocked;
  end if;
  if p_photo is null or private.job_of_media_path(p_photo) is distinct from f.job_id then
    raise exception 'a photo is needed' using errcode = '22023', hint = 'photo';
  end if;
  perform private.kiosk_apply(f.job_id, p_action, 'kiosk');
  insert into public.repair_job_media (job_id, stage, kind, path, note, uploader_kind)
  values (f.job_id, 'handover', 'photo', p_photo, p_action, 'kiosk');
  return f.job_id;
end;
$$;

-- ---------------------------------------------------------------- rights

revoke execute on function
  private.contract_versions_guard(), private.contract_signatures_guard(), private.contract_ok(text, uuid), private.contract_party(text, uuid),
  private.contract_state(text, uuid), private.sign_contract(text, uuid, uuid, text, text, uuid), private.partners_signed_guard(),
  private.technician_level(uuid, uuid), private.has_technician_level(), private.technician_may_see(uuid, uuid, uuid, public.repair_job_status),
  private.may_work_job(uuid, uuid, uuid), private.repair_jobs_technician_guard(), private.repair_job_child_technician_guard(),
  public.my_contracts(), public.sign_contract(text, uuid, uuid, text, boolean, text), public.contract_signature(uuid),
  public.kiosk_contract(text), public.kiosk_sign_contract(text, uuid, text, boolean, text), public.kiosk_contract_signature(text, uuid),
  public.admin_contracts(), public.admin_check_contract_party(text, uuid, boolean, text, text, text), public.admin_save_contract(text, text, text),
  public.admin_approve_contract(uuid, text), public.partner_contract_party(uuid), public.assign_job_technician(uuid, uuid),
  public.admin_set_technician_level(uuid, text[], integer), public.kiosk_step(text, text, text, text)
  from public, anon, authenticated;
-- Used by a rule and a trigger that run with the signed-in user's rights.
grant execute on function private.contract_ok(text, uuid), private.has_technician_level(),
  private.technician_may_see(uuid, uuid, uuid, public.repair_job_status) to authenticated;
grant execute on function public.my_contracts(), public.sign_contract(text, uuid, uuid, text, boolean, text), public.contract_signature(uuid),
  public.admin_contracts(), public.admin_check_contract_party(text, uuid, boolean, text, text, text), public.admin_save_contract(text, text, text),
  public.admin_approve_contract(uuid, text), public.assign_job_technician(uuid, uuid),
  public.admin_set_technician_level(uuid, text[], integer) to authenticated;
grant execute on function public.partner_contract_party(uuid) to anon, authenticated;
grant execute on function public.kiosk_contract(text), public.kiosk_sign_contract(text, uuid, text, boolean, text),
  public.kiosk_contract_signature(text, uuid), public.kiosk_step(text, text, text, text) to service_role;
