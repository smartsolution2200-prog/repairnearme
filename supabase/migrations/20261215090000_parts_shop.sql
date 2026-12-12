-- =============================================================================
-- RepairNearMe: spare parts webshop backed by MobileSentrix (owner 2026-12-12)
--
-- * parts_shop_settings (one row, admin only): on/off, which shop sells the
--   parts (its MobilePay takes the money), markup, EUR->DKK rate, VAT, price
--   ending, delivery options. Nothing is hardcoded: until an admin sets the
--   rate and the shop, the shop stays "coming soon".
-- * private.parts_supplier_credentials: the MobileSentrix API keys and OAuth
--   tokens, encrypted by the web server before they arrive (same as the
--   MobilePay keys). Nobody reads them back through the site.
-- * parts_categories / parts_products: copied from MobileSentrix by the web
--   server (service role). The supplier price (euro cents, ex VAT) is admin
--   only; customers see only the selling price through parts_catalog().
-- * parts_orders / parts_order_items / parts_order_payments: the customer's
--   order, priced by the database from its own copy of the catalogue. Payment
--   reserves the money (MobilePay ePayment); it is taken when the parts are
--   sent or ready for pickup, and released when the order is cancelled.
-- =============================================================================

create table public.parts_shop_settings (
  id                boolean primary key default true check (id),
  enabled           boolean not null default false,
  seller_partner_id uuid references public.partners (id) on delete set null,
  markup_bp         integer not null default 0 check (markup_bp between 0 and 100000),
  -- Lower markup for repair shops and business accounts (null = same as customers).
  trade_markup_bp   integer check (trade_markup_bp between 0 and 100000),
  eur_dkk           numeric(8, 4) check (eur_dkk > 0 and eur_dkk < 100),
  vat_bp            integer not null default 2500 check (vat_bp between 0 and 10000),
  price_ending_9    boolean not null default false,
  pickup_enabled    boolean not null default true,
  shipping_enabled  boolean not null default false,
  shipping_ore      integer check (shipping_ore between 0 and 1000000),
  supplier_base_url text not null default 'https://www.mobilesentrix.eu' check (supplier_base_url ~ '^https://[a-z0-9.-]+$'),
  consumer_name     text check (char_length(consumer_name) <= 100),
  last_sync_at      timestamptz,
  last_sync_note    text,
  updated_by        uuid references auth.users (id) on delete set null,
  updated_at        timestamptz not null default now(),
  check (not shipping_enabled or shipping_ore is not null)
);
insert into public.parts_shop_settings (id) values (true);

alter table public.parts_shop_settings enable row level security;
create policy parts_shop_settings_select on public.parts_shop_settings
  for select to authenticated using ((select private.is_admin()));
revoke all on public.parts_shop_settings from anon;
revoke insert, update, delete on public.parts_shop_settings from authenticated;
grant select, update on public.parts_shop_settings to service_role;

create table private.parts_supplier_credentials (
  id          boolean primary key default true check (id),
  ciphertext  text not null check (ciphertext like 'v1:%'),
  key_hint    text check (char_length(key_hint) <= 8),
  connected   boolean not null default false,
  updated_by  uuid references auth.users (id) on delete set null,
  updated_at  timestamptz not null default now()
);
revoke all on private.parts_supplier_credentials from public, anon, authenticated;

create table public.parts_categories (
  id            text primary key check (id ~ '^[A-Za-z0-9_-]{1,40}$'),
  parent_id     text,
  name          text not null check (char_length(name) between 1 and 200),
  depth         integer not null default 0,
  position      integer not null default 0,
  selected      boolean not null default false,
  synced_at     timestamptz not null default now()
);
alter table public.parts_categories enable row level security;
create policy parts_categories_select on public.parts_categories
  for select to anon, authenticated using (selected or (select private.is_admin()));
revoke insert, update, delete on public.parts_categories from anon, authenticated;
grant select, insert, update, delete on public.parts_categories to service_role;

create table public.parts_products (
  id            uuid primary key default gen_random_uuid(),
  supplier_id   text not null unique check (supplier_id ~ '^[A-Za-z0-9_-]{1,40}$'),
  sku           text check (char_length(sku) <= 100),
  name          text not null check (char_length(name) between 1 and 300),
  category_ids  text[] not null default '{}',
  manufacturer  text check (char_length(manufacturer) <= 100),
  model         text check (char_length(model) <= 200),
  image_url     text check (image_url ~ '^https://'),
  cost_cents    integer check (cost_cents >= 0),
  in_stock      boolean not null default false,
  quantity      integer,
  active        boolean not null default true,
  synced_at     timestamptz not null default now(),
  haystack      text generated always as (lower(name || ' ' || coalesce(sku, '') || ' ' || coalesce(model, '') || ' ' || coalesce(manufacturer, ''))) stored
);
create index parts_products_categories_idx on public.parts_products using gin (category_ids);
create index parts_products_name_idx on public.parts_products (name, id);
alter table public.parts_products enable row level security;
create policy parts_products_select on public.parts_products
  for select to authenticated using ((select private.is_admin()));
revoke all on public.parts_products from anon;
revoke insert, update, delete on public.parts_products from authenticated;
grant select, insert, update, delete on public.parts_products to service_role;

create sequence public.parts_order_seq start 100001;

create table public.parts_orders (
  id                 uuid primary key default gen_random_uuid(),
  reference          text not null unique default ('RNM-P' || nextval('public.parts_order_seq')),
  customer_id        uuid not null references auth.users (id) on delete restrict,
  seller_partner_id  uuid not null references public.partners (id) on delete restrict,
  status             text not null default 'awaiting_payment'
                     check (status in ('awaiting_payment', 'paid', 'ordered', 'ready', 'shipped', 'completed', 'cancelled')),
  delivery           text not null check (delivery in ('pickup', 'shipping')),
  contact_name       text not null check (char_length(contact_name) between 1 and 120),
  contact_phone      text not null check (char_length(contact_phone) between 6 and 30),
  ship_address       text check (char_length(ship_address) <= 200),
  ship_postcode      text check (ship_postcode ~ '^[0-9]{4}$'),
  ship_city          text check (char_length(ship_city) <= 100),
  subtotal_ore       integer not null check (subtotal_ore > 0),
  shipping_ore       integer not null default 0 check (shipping_ore >= 0),
  total_ore          integer not null check (total_ore > 0),
  supplier_order_ref text check (char_length(supplier_order_ref) <= 100),
  tracking           text check (char_length(tracking) <= 200),
  admin_note         text check (char_length(admin_note) <= 1000),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  paid_at            timestamptz,
  ready_at           timestamptz,
  completed_at       timestamptz,
  cancelled_at       timestamptz,
  check (delivery = 'pickup' or (ship_address is not null and ship_postcode is not null and ship_city is not null))
);
create index parts_orders_customer_idx on public.parts_orders (customer_id, created_at desc);
create index parts_orders_status_idx on public.parts_orders (status, created_at desc);
create trigger parts_orders_set_updated_at
  before update on public.parts_orders
  for each row execute function private.set_updated_at();

create table public.parts_order_items (
  order_id         uuid not null references public.parts_orders (id) on delete cascade,
  line             integer not null,
  product_id       uuid references public.parts_products (id) on delete set null,
  supplier_id      text not null,
  sku              text,
  name             text not null,
  quantity         integer not null check (quantity between 1 and 20),
  unit_price_ore   integer not null check (unit_price_ore > 0),
  unit_cost_cents  integer,
  primary key (order_id, line)
);

create table public.parts_order_payments (
  id              uuid primary key default gen_random_uuid(),
  order_id        uuid not null references public.parts_orders (id) on delete restrict,
  partner_id      uuid not null references public.partners (id) on delete restrict,
  reference       text not null unique check (reference ~ '^rnmp-[a-z0-9-]{3,59}$'),
  msn             text not null,
  credential_set  text not null,
  environment     text not null check (environment in ('test', 'production')),
  method          text not null default 'wallet' check (method in ('wallet', 'card')),
  amount_ore      integer not null check (amount_ore > 0),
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
  updated_at      timestamptz not null default now()
);
create index parts_order_payments_order_idx on public.parts_order_payments (order_id, created_at desc);
create unique index parts_order_payments_one_live on public.parts_order_payments (order_id)
  where state in ('created', 'authorized', 'captured');
create trigger parts_order_payments_set_updated_at
  before update on public.parts_order_payments
  for each row execute function private.set_updated_at();

alter table public.parts_orders enable row level security;
alter table public.parts_order_items enable row level security;
alter table public.parts_order_payments enable row level security;
create policy parts_orders_select on public.parts_orders for select to authenticated
  using (customer_id = (select auth.uid()) or private.is_partner_member(seller_partner_id) or (select private.is_admin()));
create policy parts_order_items_select on public.parts_order_items for select to authenticated
  using (exists (select 1 from public.parts_orders o where o.id = order_id
    and (o.customer_id = (select auth.uid()) or private.is_partner_member(o.seller_partner_id) or (select private.is_admin()))));
create policy parts_order_payments_select on public.parts_order_payments for select to authenticated
  using (exists (select 1 from public.parts_orders o where o.id = order_id
    and (o.customer_id = (select auth.uid()) or private.is_partner_member(o.seller_partner_id) or (select private.is_admin()))));
revoke all on public.parts_orders, public.parts_order_items, public.parts_order_payments from anon;
revoke insert, update, delete on public.parts_orders, public.parts_order_items, public.parts_order_payments from authenticated;
-- The supplier cost is admin only.
revoke select on public.parts_order_items from authenticated;
grant select (order_id, line, product_id, supplier_id, sku, name, quantity, unit_price_ore) on public.parts_order_items to authenticated;
grant select, insert, update on public.parts_orders, public.parts_order_items, public.parts_order_payments to service_role;

-- -----------------------------------------------------------------------------
-- Prices
-- -----------------------------------------------------------------------------

-- Trade buyers: members of an approved repair shop or of a business account.
create function private.parts_is_trade()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.partner_employees e join public.partners p on p.id = e.partner_id
                  where e.user_id = (select auth.uid()) and e.active and p.status = 'approved')
      or exists (select 1 from public.business_employees b where b.user_id = (select auth.uid()) and b.active);
$$;

-- Selling price in øre (incl. VAT) from the supplier price in euro cents (ex VAT).
-- Trade buyers get the trade markup when one is set.
-- Rounded up to whole kroner, optionally to the next price ending in 9.
create function private.parts_price_ore(p_cost_cents integer, s public.parts_shop_settings, p_trade boolean default false)
returns integer
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_kr numeric;
begin
  if p_cost_cents is null or p_cost_cents <= 0 or s.eur_dkk is null then
    return null;
  end if;
  v_kr := ceil(p_cost_cents::numeric / 100 * s.eur_dkk * (10000 + case when p_trade and s.trade_markup_bp is not null then s.trade_markup_bp else s.markup_bp end) / 10000 * (10000 + s.vat_bp) / 10000 - 0.000001);
  if s.price_ending_9 and v_kr % 10 <> 9 then
    v_kr := floor(v_kr / 10) * 10 + 9;
  end if;
  return (v_kr * 100)::integer;
end;
$$;

-- True when the shop can take orders: switched on, rate and seller set, the
-- seller takes MobilePay and MobileSentrix is connected.
create function private.parts_shop_ready()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select s.enabled and s.eur_dkk is not null and s.seller_partner_id is not null
       and (s.pickup_enabled or s.shipping_enabled)
       and exists (select 1 from public.partner_payment_settings p
                    where p.partner_id = s.seller_partner_id and p.mobilepay_enabled and p.mobilepay_msn is not null)
       and exists (select 1 from private.parts_supplier_credentials c where c.connected)
    from public.parts_shop_settings s where s.id), false);
$$;

-- What anyone may know about the shop.
create function public.parts_shop_public()
returns table (ready boolean, pickup_enabled boolean, shipping_enabled boolean, shipping_ore integer,
               seller_name text, seller_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select private.parts_shop_ready(), s.pickup_enabled, s.shipping_enabled, s.shipping_ore,
         p.display_name, p.id
    from public.parts_shop_settings s
    left join public.partners p on p.id = s.seller_partner_id
   where s.id;
$$;

-- Catalogue for customers: only when the shop is ready, only products in a
-- selected category with a known supplier price. Every word must match.
create function public.parts_catalog(p_q text default null, p_category text default null, p_ids uuid[] default null,
                                     p_limit integer default 24, p_offset integer default 0)
returns table (id uuid, sku text, name text, manufacturer text, model text, image_url text,
               in_stock boolean, price_ore integer, price_ex_vat_ore integer, trade boolean, total_count bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s public.parts_shop_settings;
  v_words text[];
  v_selected text[];
  v_trade boolean := private.parts_is_trade();
begin
  if not private.parts_shop_ready() then
    return;
  end if;
  select * into s from public.parts_shop_settings where parts_shop_settings.id;
  select coalesce(array_agg(c.id), '{}') into v_selected from public.parts_categories c where c.selected;
  v_words := array_remove(regexp_split_to_array(lower(trim(coalesce(left(p_q, 100), ''))), '\s+'), '');
  return query
    select p.id, p.sku, p.name, p.manufacturer, p.model, p.image_url, p.in_stock,
           private.parts_price_ore(p.cost_cents, s, v_trade),
           round(private.parts_price_ore(p.cost_cents, s, v_trade)::numeric * 10000 / (10000 + s.vat_bp))::integer,
           v_trade, count(*) over ()
      from public.parts_products p
     where p.active and p.cost_cents > 0
       and p.category_ids && v_selected
       and (p_category is null or p_category = any (p.category_ids)
            or exists (select 1 from public.parts_categories c
                        where c.parent_id = p_category and c.id = any (p.category_ids)))
       and (p_ids is null or p.id = any (p_ids))
       and not exists (select 1 from unnest(v_words) w where position(w in p.haystack) = 0)
     order by p.in_stock desc, p.name, p.id
     limit least(greatest(coalesce(p_limit, 24), 1), 100)
    offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

-- -----------------------------------------------------------------------------
-- Orders
-- -----------------------------------------------------------------------------

-- Customer: place an order. Prices, stock and delivery come from the database.
-- p_items: [{"id": "<product uuid>", "qty": 1}, ...]
create function public.parts_place_order(p_items jsonb, p_delivery text, p_name text, p_phone text,
                                         p_address text default null, p_postcode text default null, p_city text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.parts_shop_settings;
  v_uid uuid := (select auth.uid());
  v_order uuid;
  v_sub integer := 0;
  v_line integer := 0;
  r record;
  v_price integer;
  v_stock boolean;
begin
  if v_uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if not private.parts_shop_ready() then
    raise exception 'shop closed' using errcode = 'P0001';
  end if;
  select * into s from public.parts_shop_settings where id;
  if p_delivery not in ('pickup', 'shipping')
     or (p_delivery = 'pickup' and not s.pickup_enabled)
     or (p_delivery = 'shipping' and not s.shipping_enabled) then
    raise exception 'delivery not offered' using errcode = '22023';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 30 then
    raise exception 'bad items' using errcode = '22023';
  end if;
  insert into public.parts_orders (customer_id, seller_partner_id, delivery, contact_name, contact_phone,
                                   ship_address, ship_postcode, ship_city, subtotal_ore, shipping_ore, total_ore)
  values (v_uid, s.seller_partner_id, p_delivery, trim(p_name), trim(p_phone),
          case when p_delivery = 'shipping' then nullif(trim(p_address), '') end,
          case when p_delivery = 'shipping' then nullif(trim(p_postcode), '') end,
          case when p_delivery = 'shipping' then nullif(trim(p_city), '') end,
          1, 0, 1)
  returning id into v_order;
  for r in
    select (e ->> 'id')::uuid as pid, sum((e ->> 'qty')::integer)::integer as qty
      from jsonb_array_elements(p_items) e group by 1
  loop
    if r.qty is null or r.qty not between 1 and 20 then
      raise exception 'bad quantity' using errcode = '22023';
    end if;
    select c.price_ore, c.in_stock into v_price, v_stock
      from public.parts_catalog(null, null, array[r.pid], 1, 0) c;
    if v_price is null then
      raise exception 'product not available' using errcode = 'P0002';
    end if;
    if not v_stock then
      raise exception 'out of stock' using errcode = 'P0003';
    end if;
    v_line := v_line + 1;
    insert into public.parts_order_items (order_id, line, product_id, supplier_id, sku, name, quantity, unit_price_ore, unit_cost_cents)
    select v_order, v_line, p.id, p.supplier_id, p.sku, p.name, r.qty, v_price, p.cost_cents
      from public.parts_products p where p.id = r.pid;
    v_sub := v_sub + v_price * r.qty;
  end loop;
  update public.parts_orders
     set subtotal_ore = v_sub,
         shipping_ore = case when p_delivery = 'shipping' then s.shipping_ore else 0 end,
         total_ore = v_sub + case when p_delivery = 'shipping' then s.shipping_ore else 0 end
   where id = v_order;
  return v_order;
end;
$$;

-- What the customer may pay for an order, or why not.
-- reason: null when payable; otherwise not_customer, not_enabled, status, live_payment.
create function public.parts_payment_quote(p_order_id uuid)
returns table (payable boolean, reason text, amount_ore integer, msn text, credential_set text,
               partner_id uuid, order_reference text, live_payment_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_order public.parts_orders;
  v_set public.partner_payment_settings;
  v_live uuid;
  v_reason text;
begin
  select * into v_order from public.parts_orders where id = p_order_id;
  if v_order.id is null or v_order.customer_id is distinct from (select auth.uid()) then
    return query select false, 'not_customer'::text, null::integer, null::text, null::text, null::uuid, null::text, null::uuid;
    return;
  end if;
  select * into v_set from public.partner_payment_settings s where s.partner_id = v_order.seller_partner_id;
  select p.id into v_live from public.parts_order_payments p
   where p.order_id = p_order_id and p.state in ('created', 'authorized', 'captured');
  v_reason := case
    when v_set.partner_id is null or not v_set.mobilepay_enabled or v_set.mobilepay_msn is null then 'not_enabled'
    when v_order.status <> 'awaiting_payment' then 'status'
    when v_live is not null then 'live_payment'
  end;
  return query select v_reason is null, v_reason, v_order.total_ore, v_set.mobilepay_msn, v_set.credential_set,
    v_order.seller_partner_id, v_order.reference, v_live;
end;
$$;

-- Server only: store what MobilePay reported. A reservation marks the order paid.
create function public.record_parts_payment_state(
  p_reference text, p_state text, p_authorized integer, p_captured integer, p_refunded integer, p_cancelled integer, p_error text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pay public.parts_order_payments;
begin
  update public.parts_order_payments
     set state = p_state,
         authorized_ore = coalesce(p_authorized, authorized_ore),
         captured_ore = coalesce(p_captured, captured_ore),
         refunded_ore = coalesce(p_refunded, refunded_ore),
         cancelled_ore = coalesce(p_cancelled, cancelled_ore),
         error = left(p_error, 300)
   where reference = p_reference
  returning * into v_pay;
  if v_pay.id is null then
    raise exception 'payment not found' using errcode = 'P0002';
  end if;
  if v_pay.state in ('authorized', 'captured') and v_pay.authorized_ore >= v_pay.amount_ore then
    update public.parts_orders set status = 'paid', paid_at = coalesce(paid_at, now())
     where id = v_pay.order_id and status = 'awaiting_payment';
  end if;
  perform private.write_audit_log('parts_order.payment_state', 'parts_order', v_pay.order_id::text,
    jsonb_build_object('reference', v_pay.reference, 'state', v_pay.state, 'captured_ore', v_pay.captured_ore, 'refunded_ore', v_pay.refunded_ore));
end;
$$;

-- Admin: move an order on. Allowed steps only. Money is taken/released by the
-- web server before it calls this (ready/shipped need a captured payment).
create function public.admin_update_parts_order(p_order_id uuid, p_status text, p_supplier_ref text default null,
                                                p_tracking text default null, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.parts_orders;
  v_ok boolean;
begin
  if not private.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into v_order from public.parts_orders where id = p_order_id for update;
  if v_order.id is null then
    raise exception 'order not found' using errcode = 'P0002';
  end if;
  v_ok := p_status = v_order.status
    or (v_order.status = 'paid' and p_status in ('ordered', 'cancelled'))
    or (v_order.status = 'ordered' and p_status in ('ready', 'shipped', 'cancelled'))
    or (v_order.status in ('ready', 'shipped') and p_status in ('completed', 'cancelled'))
    or (v_order.status = 'awaiting_payment' and p_status = 'cancelled');
  if not v_ok then
    raise exception 'step not allowed' using errcode = '22023';
  end if;
  if p_status in ('ready', 'shipped') and v_order.status <> p_status and not exists (
       select 1 from public.parts_order_payments p where p.order_id = p_order_id and p.state = 'captured'
         and p.captured_ore >= v_order.total_ore) then
    raise exception 'payment not taken' using errcode = 'P0001';
  end if;
  if p_status = 'cancelled' and exists (
       select 1 from public.parts_order_payments p where p.order_id = p_order_id
         and (p.state = 'authorized' or (p.state = 'captured' and p.refunded_ore < p.captured_ore))) then
    raise exception 'payment still open' using errcode = 'P0001';
  end if;
  update public.parts_orders
     set status = p_status,
         supplier_order_ref = coalesce(nullif(trim(p_supplier_ref), ''), supplier_order_ref),
         tracking = coalesce(nullif(trim(p_tracking), ''), tracking),
         admin_note = coalesce(nullif(trim(p_note), ''), admin_note),
         ready_at = case when p_status in ('ready', 'shipped') then coalesce(ready_at, now()) else ready_at end,
         completed_at = case when p_status = 'completed' then coalesce(completed_at, now()) else completed_at end,
         cancelled_at = case when p_status = 'cancelled' then coalesce(cancelled_at, now()) else cancelled_at end
   where id = p_order_id;
  perform private.write_audit_log('parts_order.status', 'parts_order', p_order_id::text,
    jsonb_build_object('from', v_order.status, 'to', p_status));
end;
$$;

-- Customer: cancel an order they have not paid yet.
create function public.parts_cancel_unpaid_order(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.parts_orders set status = 'cancelled', cancelled_at = now()
   where id = p_order_id and customer_id = (select auth.uid()) and status = 'awaiting_payment'
     and not exists (select 1 from public.parts_order_payments p where p.order_id = p_order_id and p.state in ('created', 'authorized', 'captured'));
  if not found then
    raise exception 'cannot cancel' using errcode = '22023';
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- Admin settings and keys
-- -----------------------------------------------------------------------------

create function public.admin_save_parts_settings(
  p_enabled boolean, p_seller_partner_id uuid, p_markup_bp integer, p_trade_markup_bp integer, p_eur_dkk numeric, p_vat_bp integer,
  p_price_ending_9 boolean, p_pickup boolean, p_shipping boolean, p_shipping_ore integer,
  p_supplier_base_url text, p_consumer_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.parts_shop_settings
     set enabled = coalesce(p_enabled, false), seller_partner_id = p_seller_partner_id,
         markup_bp = p_markup_bp, trade_markup_bp = p_trade_markup_bp, eur_dkk = p_eur_dkk, vat_bp = p_vat_bp,
         price_ending_9 = coalesce(p_price_ending_9, false), pickup_enabled = coalesce(p_pickup, false),
         shipping_enabled = coalesce(p_shipping, false), shipping_ore = p_shipping_ore,
         supplier_base_url = coalesce(nullif(trim(p_supplier_base_url), ''), supplier_base_url),
         consumer_name = nullif(trim(p_consumer_name), ''),
         updated_by = (select auth.uid()), updated_at = now()
   where id;
  perform private.write_audit_log('parts_shop.settings', 'parts_shop', 'settings',
    jsonb_build_object('enabled', p_enabled, 'markup_bp', p_markup_bp, 'eur_dkk', p_eur_dkk, 'vat_bp', p_vat_bp));
end;
$$;

create function public.admin_set_parts_categories(p_ids text[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.parts_categories set selected = (id = any (coalesce(p_ids, '{}'))) where true;
  perform private.write_audit_log('parts_shop.categories', 'parts_shop', 'categories',
    jsonb_build_object('count', coalesce(array_length(p_ids, 1), 0)));
end;
$$;

create function public.admin_save_parts_credentials(p_ciphertext text, p_key_hint text, p_connected boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  insert into private.parts_supplier_credentials (id, ciphertext, key_hint, connected, updated_by, updated_at)
  values (true, p_ciphertext, p_key_hint, coalesce(p_connected, false), (select auth.uid()), now())
  on conflict (id) do update
    set ciphertext = excluded.ciphertext, key_hint = excluded.key_hint, connected = excluded.connected,
        updated_by = excluded.updated_by, updated_at = now();
  perform private.write_audit_log('parts_shop.credentials_saved', 'parts_shop', 'credentials',
    jsonb_build_object('connected', coalesce(p_connected, false)));
end;
$$;

create function public.admin_delete_parts_credentials()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  delete from private.parts_supplier_credentials where id;
  perform private.write_audit_log('parts_shop.credentials_deleted', 'parts_shop', 'credentials', '{}'::jsonb);
end;
$$;

create function public.admin_parts_credentials_status()
returns table (key_hint text, connected boolean, updated_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query select c.key_hint, c.connected, c.updated_at from private.parts_supplier_credentials c;
end;
$$;

-- Server only: the sealed keys (the web server opens them with its own secret).
create function public.parts_credentials_ciphertext()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select ciphertext from private.parts_supplier_credentials where id;
$$;

revoke execute on function private.parts_price_ore(integer, public.parts_shop_settings, boolean) from public;
revoke execute on function private.parts_is_trade() from public;
revoke execute on function private.parts_shop_ready() from public;
revoke execute on function public.parts_shop_public() from public;
revoke execute on function public.parts_catalog(text, text, uuid[], integer, integer) from public;
revoke execute on function public.parts_place_order(jsonb, text, text, text, text, text, text) from public, anon;
revoke execute on function public.parts_payment_quote(uuid) from public, anon;
revoke execute on function public.record_parts_payment_state(text, text, integer, integer, integer, integer, text) from public, anon, authenticated;
revoke execute on function public.admin_update_parts_order(uuid, text, text, text, text) from public, anon;
revoke execute on function public.parts_cancel_unpaid_order(uuid) from public, anon;
revoke execute on function public.admin_save_parts_settings(boolean, uuid, integer, integer, numeric, integer, boolean, boolean, boolean, integer, text, text) from public, anon;
revoke execute on function public.admin_set_parts_categories(text[]) from public, anon;
revoke execute on function public.admin_save_parts_credentials(text, text, boolean) from public, anon;
revoke execute on function public.admin_delete_parts_credentials() from public, anon;
revoke execute on function public.admin_parts_credentials_status() from public, anon;
revoke execute on function public.parts_credentials_ciphertext() from public, anon, authenticated;

grant execute on function public.parts_shop_public() to anon, authenticated, service_role;
grant execute on function public.parts_catalog(text, text, uuid[], integer, integer) to anon, authenticated, service_role;
grant execute on function public.parts_place_order(jsonb, text, text, text, text, text, text) to authenticated;
grant execute on function public.parts_payment_quote(uuid) to authenticated;
grant execute on function public.record_parts_payment_state(text, text, integer, integer, integer, integer, text) to service_role;
grant execute on function public.admin_update_parts_order(uuid, text, text, text, text) to authenticated;
grant execute on function public.parts_cancel_unpaid_order(uuid) to authenticated;
grant execute on function public.admin_save_parts_settings(boolean, uuid, integer, integer, numeric, integer, boolean, boolean, boolean, integer, text, text) to authenticated;
grant execute on function public.admin_set_parts_categories(text[]) to authenticated;
grant execute on function public.admin_save_parts_credentials(text, text, boolean) to authenticated;
grant execute on function public.admin_delete_parts_credentials() to authenticated;
grant execute on function public.admin_parts_credentials_status() to authenticated;
grant execute on function public.parts_credentials_ciphertext() to service_role;
