-- =============================================================================
-- RepairNearMe: online payment with MobilePay (Vipps MobilePay ePayment API)
--
-- Money model (owner decision 2026-12-09): each shop is its own MobilePay
-- merchant. The customer pays the shop directly; RepairNearMe never holds the
-- money and invoices its commission separately (commission_entries).
--
-- * partner_payment_settings: per shop, whether MobilePay is switched on, the
--   shop's MobilePay merchant serial number (MSN, not secret) and the name of
--   the credential set on the server. The API keys themselves live only in the
--   web server's environment (MOBILEPAY_<SET>_CLIENT_ID, ..._CLIENT_SECRET,
--   ..._SUBSCRIPTION_KEY), never in the database. Admins edit it.
-- * repair_job_payments: one row per payment attempt. Its state is written
--   only by the web server with the service role, and only after it has read
--   the payment back from MobilePay. Customers, the shop and admins can read it.
-- * Flow: the customer pays (money reserved) -> the shop captures when the
--   repair is done (money moves) or cancels; refunds after capture.
--   A full capture marks the repair as paid (paid_at).
-- =============================================================================

create table public.partner_payment_settings (
  partner_id        uuid primary key references public.partners (id) on delete cascade,
  mobilepay_enabled boolean not null default false,
  mobilepay_msn     text check (mobilepay_msn ~ '^[0-9]{4,10}$'),
  credential_set    text not null default 'main' check (credential_set ~ '^[a-z0-9_]{1,32}$'),
  updated_by        uuid references auth.users (id) on delete set null,
  updated_at        timestamptz not null default now(),
  check (not mobilepay_enabled or mobilepay_msn is not null)
);

alter table public.partner_payment_settings enable row level security;
create policy partner_payment_settings_select on public.partner_payment_settings
  for select to authenticated
  using (private.is_partner_member(partner_id) or (select private.is_admin()));
revoke all on public.partner_payment_settings from anon;
revoke insert, update, delete on public.partner_payment_settings from authenticated;

create table public.repair_job_payments (
  id              uuid primary key default gen_random_uuid(),
  job_id          uuid not null references public.repair_jobs (id) on delete restrict,
  partner_id      uuid not null references public.partners (id) on delete restrict,
  provider        text not null default 'mobilepay' check (provider = 'mobilepay'),
  reference       text not null unique check (reference ~ '^[a-zA-Z0-9-]{8,64}$'),
  msn             text not null,
  credential_set  text not null,
  environment     text not null check (environment in ('test', 'production')),
  amount_ore      integer not null check (amount_ore > 0),
  currency        text not null default 'DKK' check (currency = 'DKK'),
  state           text not null default 'created'
                  check (state in ('created', 'authorized', 'captured', 'refunded', 'cancelled', 'aborted', 'expired', 'terminated', 'failed')),
  authorized_ore  integer not null default 0,
  captured_ore    integer not null default 0,
  refunded_ore    integer not null default 0,
  cancelled_ore   integer not null default 0,
  redirect_url    text,
  error           text,
  created_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  authorized_at   timestamptz,
  captured_at     timestamptz
);
create index repair_job_payments_job_idx on public.repair_job_payments (job_id, created_at desc);
-- At most one live payment per repair, so a customer can never pay twice.
create unique index repair_job_payments_one_live on public.repair_job_payments (job_id)
  where state in ('created', 'authorized', 'captured');
create trigger repair_job_payments_set_updated_at
  before update on public.repair_job_payments
  for each row execute function private.set_updated_at();

alter table public.repair_job_payments enable row level security;
create policy repair_job_payments_select on public.repair_job_payments
  for select to authenticated
  using (exists (
    select 1 from public.repair_jobs j
    where j.id = job_id
      and (j.customer_id = (select auth.uid()) or private.is_partner_member(j.partner_id) or (select private.is_admin()))
  ));
revoke all on public.repair_job_payments from anon;
revoke insert, update, delete on public.repair_job_payments from authenticated;
grant select, insert, update on public.repair_job_payments to service_role;
grant select on public.partner_payment_settings to service_role;

-- Admin: switch MobilePay on or off for a shop.
create function public.admin_save_payment_settings(p_partner_id uuid, p_enabled boolean, p_msn text, p_credential_set text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_msn text := nullif(trim(coalesce(p_msn, '')), '');
  v_set text := coalesce(nullif(lower(trim(coalesce(p_credential_set, ''))), ''), 'main');
begin
  if not private.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if not exists (select 1 from public.partners where id = p_partner_id) then
    raise exception 'shop not found' using errcode = 'P0002';
  end if;
  insert into public.partner_payment_settings (partner_id, mobilepay_enabled, mobilepay_msn, credential_set, updated_by, updated_at)
  values (p_partner_id, coalesce(p_enabled, false), v_msn, v_set, (select auth.uid()), now())
  on conflict (partner_id) do update
    set mobilepay_enabled = excluded.mobilepay_enabled, mobilepay_msn = excluded.mobilepay_msn,
        credential_set = excluded.credential_set, updated_by = excluded.updated_by, updated_at = now();
  perform private.write_audit_log('partner.payment_settings', 'partner', p_partner_id::text,
    jsonb_build_object('mobilepay_enabled', coalesce(p_enabled, false), 'msn', v_msn, 'credential_set', v_set));
end;
$$;

-- What the signed-in customer may pay online for a repair, or why not.
-- reason: null when payable; otherwise not_customer, not_enabled, status,
-- quote_open, no_price, already_paid, live_payment.
create function public.job_payment_quote(p_job_id uuid)
returns table (payable boolean, reason text, amount_ore integer, msn text, credential_set text, partner_id uuid, job_reference text, live_payment_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_job public.repair_jobs;
  v_set public.partner_payment_settings;
  v_price integer;
  v_bp integer;
  v_live uuid;
  v_reason text;
begin
  select * into v_job from public.repair_jobs where id = p_job_id;
  if v_job.id is null or v_job.customer_id is distinct from (select auth.uid()) then
    return query select false, 'not_customer'::text, null::integer, null::text, null::text, null::uuid, null::text, null::uuid;
    return;
  end if;
  select * into v_set from public.partner_payment_settings s where s.partner_id = v_job.partner_id;
  select p.id into v_live from public.repair_job_payments p
   where p.job_id = p_job_id and p.state in ('created', 'authorized', 'captured');
  v_price := coalesce(v_job.approved_price_ore, v_job.quoted_price_ore);
  select o.discount_percent_bp into v_bp from public.repair_orders o where o.id = v_job.order_id;
  if v_price is not null and v_bp is not null then
    v_price := round(v_price::numeric * (10000 - v_bp) / 10000)::integer;
  end if;
  v_reason := case
    when v_set.partner_id is null or not v_set.mobilepay_enabled or v_set.mobilepay_msn is null then 'not_enabled'
    when v_job.status in ('requested', 'rejected', 'cancelled') then 'status'
    when v_job.paid_at is not null then 'already_paid'
    when v_live is not null then 'live_payment'
    when exists (select 1 from public.repair_job_quotes q where q.job_id = p_job_id and q.status = 'pending') then 'quote_open'
    when v_price is null or v_price < 100 then 'no_price'
  end;
  return query select v_reason is null, v_reason, v_price, v_set.mobilepay_msn, v_set.credential_set,
    v_job.partner_id, v_job.reference, v_live;
end;
$$;

-- True when the caller may capture, cancel or refund a payment (the shop's members or an admin).
create function public.can_manage_job_payment(p_payment_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.repair_job_payments p
    where p.id = p_payment_id and (private.is_partner_member(p.partner_id) or private.is_admin()));
$$;

-- Server only (service role): stores what MobilePay reported for a payment.
-- A full capture marks the repair as paid.
create function public.record_job_payment_state(
  p_reference text, p_state text, p_authorized integer, p_captured integer, p_refunded integer, p_cancelled integer, p_error text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pay public.repair_job_payments;
begin
  update public.repair_job_payments
     set state = p_state,
         authorized_ore = coalesce(p_authorized, authorized_ore),
         captured_ore = coalesce(p_captured, captured_ore),
         refunded_ore = coalesce(p_refunded, refunded_ore),
         cancelled_ore = coalesce(p_cancelled, cancelled_ore),
         error = left(p_error, 300),
         authorized_at = case when p_state in ('authorized', 'captured', 'refunded') then coalesce(authorized_at, now()) else authorized_at end,
         captured_at = case when coalesce(p_captured, 0) > 0 then coalesce(captured_at, now()) else captured_at end
   where reference = p_reference
  returning * into v_pay;
  if v_pay.id is null then
    raise exception 'payment not found' using errcode = 'P0002';
  end if;
  if v_pay.captured_ore >= v_pay.amount_ore and v_pay.refunded_ore = 0 then
    update public.repair_jobs set paid_at = coalesce(paid_at, v_pay.captured_at, now()) where id = v_pay.job_id and paid_at is null;
  end if;
  perform private.write_audit_log('repair_job.payment_state', 'repair_job', v_pay.job_id::text,
    jsonb_build_object('reference', v_pay.reference, 'state', v_pay.state, 'captured_ore', v_pay.captured_ore, 'refunded_ore', v_pay.refunded_ore));
end;
$$;

revoke execute on function public.admin_save_payment_settings(uuid, boolean, text, text) from public, anon;
revoke execute on function public.job_payment_quote(uuid) from public, anon;
revoke execute on function public.can_manage_job_payment(uuid) from public, anon;
revoke execute on function public.record_job_payment_state(text, text, integer, integer, integer, integer, text) from public, anon, authenticated;
grant execute on function public.admin_save_payment_settings(uuid, boolean, text, text) to authenticated;
grant execute on function public.job_payment_quote(uuid) to authenticated;
grant execute on function public.can_manage_job_payment(uuid) to authenticated;
grant execute on function public.record_job_payment_state(text, text, integer, integer, integer, integer, text) to service_role;

-- MobilePay API keys entered by an admin on the site (owner 2026-12-11: no access
-- to the server PC). The web server encrypts them (AES-256-GCM, key derived from
-- a server-only secret that is not in the database) before they reach this table.
-- Nobody can read them back through the site: only the service role can fetch the
-- ciphertext; admins see only when a set was saved and the last 4 characters of
-- the client id. Keys in the server environment take precedence.
create table private.payment_credentials (
  credential_set text primary key check (credential_set ~ '^[a-z0-9_]{1,32}$'),
  ciphertext     text not null check (ciphertext like 'v1:%'),
  client_id_hint text check (char_length(client_id_hint) <= 8),
  updated_by     uuid references auth.users (id) on delete set null,
  updated_at     timestamptz not null default now()
);
revoke all on private.payment_credentials from public, anon, authenticated;

create function public.admin_save_payment_credentials(p_credential_set text, p_ciphertext text, p_client_id_hint text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  insert into private.payment_credentials (credential_set, ciphertext, client_id_hint, updated_by, updated_at)
  values (p_credential_set, p_ciphertext, p_client_id_hint, (select auth.uid()), now())
  on conflict (credential_set) do update
    set ciphertext = excluded.ciphertext, client_id_hint = excluded.client_id_hint, updated_by = excluded.updated_by, updated_at = now();
  perform private.write_audit_log('payment.credentials_saved', 'payment_credentials', p_credential_set, '{}'::jsonb);
end;
$$;

create function public.admin_delete_payment_credentials(p_credential_set text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  delete from private.payment_credentials where credential_set = p_credential_set;
  perform private.write_audit_log('payment.credentials_deleted', 'payment_credentials', p_credential_set, '{}'::jsonb);
end;
$$;

create function public.admin_payment_credentials_status()
returns table (credential_set text, client_id_hint text, updated_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query select c.credential_set, c.client_id_hint, c.updated_at from private.payment_credentials c order by c.credential_set;
end;
$$;

-- Server only (service role).
create function public.payment_credentials_ciphertext(p_credential_set text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select ciphertext from private.payment_credentials where credential_set = p_credential_set;
$$;

revoke execute on function public.admin_save_payment_credentials(text, text, text) from public, anon;
revoke execute on function public.admin_delete_payment_credentials(text) from public, anon;
revoke execute on function public.admin_payment_credentials_status() from public, anon;
revoke execute on function public.payment_credentials_ciphertext(text) from public, anon, authenticated;
grant execute on function public.admin_save_payment_credentials(text, text, text) to authenticated;
grant execute on function public.admin_delete_payment_credentials(text) to authenticated;
grant execute on function public.admin_payment_credentials_status() to authenticated;
grant execute on function public.payment_credentials_ciphertext(text) to service_role;

alter publication supabase_realtime add table public.repair_job_payments;
