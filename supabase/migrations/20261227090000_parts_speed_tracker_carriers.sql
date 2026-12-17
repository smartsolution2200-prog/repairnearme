-- Webshop: faster catalogue, shipping carriers, order steps with a tracker.

-- ---------------------------------------------------------------------------
-- 1. Speed: trigram search index, and catalogue functions that count without
--    pricing every row, test categories with the GIN index (&&) instead of a
--    per-row sub-select, and price only the rows on the page.
-- ---------------------------------------------------------------------------
create extension if not exists pg_trgm with schema extensions;
create index if not exists parts_products_haystack_trgm on public.parts_products
  using gin (haystack extensions.gin_trgm_ops) where active and cost_cents > 0;

-- The category and its direct children (what "in this category" has meant so far).
create function private.parts_category_set(p_category text)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select case when p_category is null then null
              else array_append(coalesce((select array_agg(c.id) from public.parts_categories c where c.parent_id = p_category), '{}'), p_category) end;
$$;

-- LIKE pattern for one search word (escapes % _ \).
create function private.parts_like(p_word text)
returns text
language sql
immutable
set search_path = ''
as $$
  select '%' || replace(replace(replace(p_word, '\', '\\'), '%', '\%'), '_', '\_') || '%';
$$;

create or replace function public.parts_catalog_filtered(p_q text default null, p_category text default null, p_any text[] default null,
                                                         p_limit integer default 24, p_offset integer default 0)
returns table (id uuid, sku text, name text, manufacturer text, model text, image_url text, in_stock boolean, quantity integer,
               price_ore integer, price_ex_vat_ore integer, trade boolean, total_count bigint)
language plpgsql
stable
security definer
set search_path = ''
-- The planner underrates the cost of && on long category lists; the GIN indexes are far faster here.
set enable_seqscan = off
as $$
declare
  s public.parts_shop_settings;
  v_words text[];
  v_long text;
  v_any text[];
  v_selected text[];
  v_cats text[] := private.parts_category_set(p_category);
  v_trade boolean := private.parts_is_trade();
  v_limit integer := least(greatest(coalesce(p_limit, 24), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_total bigint;
  v_where text;
begin
  if not private.parts_shop_ready() then
    return;
  end if;
  select * into s from public.parts_shop_settings where parts_shop_settings.id;
  select coalesce(array_agg(c.id), '{}') into v_selected from public.parts_categories c where c.selected;
  v_words := array_remove(regexp_split_to_array(lower(trim(coalesce(left(p_q, 100), ''))), '\s+'), '');
  -- The longest word goes through the trigram index; the others are checked on those rows.
  select w into v_long from unnest(v_words) w order by length(w) desc limit 1;
  select array_agg(lower(left(a, 40))) into v_any
    from (select a from unnest(coalesce(p_any, '{}')) a where trim(a) <> '' limit 20) x;
  -- Built as text so every call gets a plan for its own words and category
  -- (trigram index for a rare word, a plain scan for a common one). All values
  -- go in through format(%L).
  v_where := format(
    $w$ where p.active and p.cost_cents > 0 and p.category_ids && %L::text[] %s %s %s %s $w$,
    v_selected,
    case when v_cats is not null then format(' and p.category_ids && %L::text[]', v_cats) else '' end,
    case when v_long is not null then format(' and p.haystack like %L', private.parts_like(v_long)) else '' end,
    case when v_any is not null then format(' and exists (select 1 from unnest(%L::text[]) a where position(a in p.haystack) > 0)', v_any) else '' end,
    case when cardinality(v_words) > 1 then format(' and not exists (select 1 from unnest(%L::text[]) w where position(w in p.haystack) = 0)', v_words) else '' end);
  -- Count first, then fetch and price only the page (top-N sort, no window over every match).
  execute 'select count(*) from public.parts_products p' || v_where into v_total;
  if v_total = 0 then
    return;
  end if;
  return query execute format(
    $q$select p.id, p.sku, p.name, p.manufacturer, p.model, p.image_url, p.in_stock, p.quantity,
              private.parts_price_ore(p.cost_cents, $1, $2),
              round(private.parts_price_ore(p.cost_cents, $1, $2)::numeric * 10000 / (10000 + ($1).vat_bp))::integer,
              $2, $3
         from (select p.id, p.in_stock, p.name from public.parts_products p %s
                order by p.in_stock desc, p.name, p.id limit %s offset %s) pg
         join public.parts_products p on p.id = pg.id
        order by pg.in_stock desc, pg.name, pg.id$q$, v_where, v_limit, v_offset)
    using s, v_trade, v_total;
end;
$$;

create or replace function public.parts_catalog(p_q text default null, p_category text default null, p_ids uuid[] default null,
                                                p_limit integer default 24, p_offset integer default 0)
returns table (id uuid, sku text, name text, manufacturer text, model text, image_url text, in_stock boolean, quantity integer,
               price_ore integer, price_ex_vat_ore integer, trade boolean, total_count bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s public.parts_shop_settings;
  v_trade boolean := private.parts_is_trade();
begin
  if p_ids is null then
    return query select * from public.parts_catalog_filtered(p_q, p_category, null, p_limit, p_offset);
    return;
  end if;
  -- Given parts (cart, checkout, order): price exactly these.
  if not private.parts_shop_ready() then
    return;
  end if;
  select * into s from public.parts_shop_settings where parts_shop_settings.id;
  return query
    select p.id, p.sku, p.name, p.manufacturer, p.model, p.image_url, p.in_stock, p.quantity,
           private.parts_price_ore(p.cost_cents, s, v_trade),
           round(private.parts_price_ore(p.cost_cents, s, v_trade)::numeric * 10000 / (10000 + s.vat_bp))::integer,
           v_trade, count(*) over ()
      from public.parts_products p
     where p.id = any (p_ids) and p.active and p.cost_cents > 0
       and p.category_ids && (select coalesce(array_agg(c.id), '{}') from public.parts_categories c where c.selected)
     order by p.in_stock desc, p.name, p.id
     limit least(greatest(coalesce(p_limit, 24), 1), 100);
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Shipping carriers: one row per carrier with its own prices. Prefilled
--    switched off and without prices; the old single UPS setting becomes the
--    UPS row. With no active carrier the shop offers pickup only.
-- ---------------------------------------------------------------------------
create table public.parts_carriers (
  code          text primary key check (code ~ '^[a-z0-9_-]{2,20}$'),
  name          text not null check (char_length(name) between 1 and 40),
  price_dk_ore  integer check (price_dk_ore between 0 and 1000000),
  price_eu_ore  integer check (price_eu_ore between 0 and 1000000),
  free_from_eur numeric(10, 2) check (free_from_eur > 0),
  active        boolean not null default false,
  tracking_url  text check (tracking_url ~ '^https://' and char_length(tracking_url) <= 300 and position('{tracking}' in tracking_url) > 0),
  booking_url   text check (booking_url ~ '^https://' and char_length(booking_url) <= 300),
  position      integer not null default 0,
  updated_at    timestamptz not null default now(),
  check (not active or price_dk_ore is not null)
);
alter table public.parts_carriers enable row level security;
create policy parts_carriers_admin on public.parts_carriers for select to authenticated using ((select private.is_admin()));
revoke insert, update, delete on public.parts_carriers from anon, authenticated;

insert into public.parts_carriers (code, name, tracking_url, booking_url, position) values
  ('postnord', 'PostNord', 'https://tracking.postnord.com/dk/?id={tracking}', 'https://www.postnord.dk/send-pakker', 1),
  ('gls', 'GLS', 'https://gls-group.com/DK/da/find-pakke?match={tracking}', 'https://gls-group.com/DK/da/send-pakker/', 2),
  ('dao', 'DAO', 'https://www.dao.as/privat/find-din-pakke?stregkode={tracking}', 'https://www.dao.as/privat/send-en-pakke', 3),
  ('ups', 'UPS', 'https://www.ups.com/track?loc=da_DK&tracknum={tracking}', 'https://www.ups.com/ship/guided/origin?loc=da_DK', 4);
update public.parts_carriers c
   set price_dk_ore = s.shipping_ore, price_eu_ore = s.eu_shipping_ore, free_from_eur = s.free_shipping_from_eur,
       active = s.shipping_enabled and s.shipping_ore is not null
  from public.parts_shop_settings s
 where s.id and c.code = 'ups';

-- Free-shipping limit in øre at the shop's EUR rate.
create function private.parts_free_from_ore(p_eur numeric)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select case when p_eur is not null and s.eur_dkk is not null then ceil(p_eur * s.eur_dkk * 100)::integer end
    from public.parts_shop_settings s where s.id;
$$;

-- What checkout may show: the active carriers.
create function public.parts_shop_carriers()
returns table (code text, name text, price_dk_ore integer, price_eu_ore integer, free_from_ore integer)
language sql
stable
security definer
set search_path = ''
as $$
  select c.code, c.name, c.price_dk_ore, c.price_eu_ore, private.parts_free_from_ore(c.free_from_eur)
    from public.parts_carriers c
   where c.active and private.parts_shop_ready()
   order by c.position, c.name;
$$;
revoke execute on function public.parts_shop_carriers() from public;
grant execute on function public.parts_shop_carriers() to anon, authenticated, service_role;

-- Admin: add or change a carrier.
create function public.admin_save_parts_carrier(p_code text, p_name text, p_price_dk_ore integer, p_price_eu_ore integer,
                                                p_free_from_eur numeric, p_active boolean, p_tracking_url text, p_booking_url text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_active and p_price_dk_ore is null then
    raise exception 'price needed' using errcode = '23514', hint = 'price';
  end if;
  insert into public.parts_carriers (code, name, price_dk_ore, price_eu_ore, free_from_eur, active, tracking_url, booking_url, position)
  values (lower(trim(p_code)), trim(p_name), p_price_dk_ore, p_price_eu_ore, p_free_from_eur, coalesce(p_active, false),
          nullif(trim(p_tracking_url), ''), nullif(trim(p_booking_url), ''),
          coalesce((select max(position) + 1 from public.parts_carriers), 1))
  on conflict (code) do update
     set name = excluded.name, price_dk_ore = excluded.price_dk_ore, price_eu_ore = excluded.price_eu_ore,
         free_from_eur = excluded.free_from_eur, active = excluded.active, tracking_url = excluded.tracking_url,
         booking_url = excluded.booking_url, updated_at = now();
  perform private.write_audit_log('parts_carrier.saved', 'parts_carrier', lower(trim(p_code)),
    jsonb_build_object('active', coalesce(p_active, false), 'price_dk_ore', p_price_dk_ore, 'price_eu_ore', p_price_eu_ore, 'free_from_eur', p_free_from_eur));
end;
$$;
revoke execute on function public.admin_save_parts_carrier(text, text, integer, integer, numeric, boolean, text, text) from public, anon;
grant execute on function public.admin_save_parts_carrier(text, text, integer, integer, numeric, boolean, text, text) to authenticated;

-- The shop is ready with pickup or at least one active carrier.
create or replace function private.parts_shop_ready()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select (s.enabled or private.is_admin())
       and s.eur_dkk is not null and s.seller_partner_id is not null
       and (s.pickup_enabled or exists (select 1 from public.parts_carriers c where c.active))
       and exists (select 1 from public.partner_payment_settings p
                    where p.partner_id = s.seller_partner_id and p.mobilepay_enabled and p.mobilepay_msn is not null)
       and exists (select 1 from private.parts_supplier_credentials c where c.connected)
    from public.parts_shop_settings s where s.id), false);
$$;

-- Shop summary (same columns as before): shipping comes from the active carriers
-- (cheapest price, lowest free-shipping limit).
create or replace function public.parts_shop_public()
returns table (ready boolean, pickup_enabled boolean, shipping_enabled boolean, shipping_ore integer,
               seller_name text, seller_id uuid, shipping_carrier text, free_shipping_from_ore integer,
               eu_enabled boolean, eu_shipping_ore integer)
language sql
stable
security definer
set search_path = ''
as $$
  select private.parts_shop_ready(), s.pickup_enabled,
         exists (select 1 from public.parts_carriers c where c.active),
         (select min(c.price_dk_ore) from public.parts_carriers c where c.active),
         p.display_name, p.id,
         (select string_agg(c.name, ', ' order by c.position) from public.parts_carriers c where c.active),
         (select min(private.parts_free_from_ore(c.free_from_eur)) from public.parts_carriers c where c.active),
         s.reverse_charge_enabled and exists (select 1 from public.parts_carriers c where c.active and c.price_eu_ore is not null),
         (select min(c.price_eu_ore) from public.parts_carriers c where c.active)
    from public.parts_shop_settings s
    left join public.partners p on p.id = s.seller_partner_id
   where s.id;
$$;

-- ---------------------------------------------------------------------------
-- 3. Order steps: Modtaget -> Betalt/reserveret -> Bestilt hos leverandør ->
--    Modtaget fra leverandør -> Pakket -> Sendt / Klar til afhentning ->
--    Leveret/Afhentet (completed), or Annulleret. Each change is kept with its
--    time (the tracker's timeline) and e-mailed once at the main steps.
-- ---------------------------------------------------------------------------
alter table public.parts_orders drop constraint parts_orders_status_check;
alter table public.parts_orders add constraint parts_orders_status_check check (status in
  ('awaiting_payment', 'paid', 'ordered', 'supplier_received', 'packed', 'ready', 'shipped', 'completed', 'cancelled'));
alter table public.parts_orders
  add column shipping_carrier_code text references public.parts_carriers (code),
  -- Secret for the tracking link in the e-mails (opens the tracker without signing in).
  add column track_token text not null default (replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''))
    check (track_token ~ '^[0-9a-f]{64}$');
update public.parts_orders o set shipping_carrier_code = c.code
  from public.parts_carriers c where o.delivery = 'shipping' and lower(o.shipping_carrier) = lower(c.name);
alter table public.parts_orders drop constraint parts_orders_tracking_check;
alter table public.parts_orders add constraint parts_orders_tracking_check check (char_length(tracking) <= 60);

create table public.parts_order_events (
  id         bigint generated always as identity primary key,
  order_id   uuid not null references public.parts_orders (id) on delete cascade,
  status     text not null,
  created_at timestamptz not null default now(),
  mailed_at  timestamptz
);
create index parts_order_events_order_idx on public.parts_order_events (order_id, id);
alter table public.parts_order_events enable row level security;
create policy parts_order_events_select on public.parts_order_events for select to authenticated using (
  exists (select 1 from public.parts_orders o where o.id = order_id));
revoke insert, update, delete on public.parts_order_events from anon, authenticated;

create function private.parts_order_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    insert into public.parts_order_events (order_id, status) values (new.id, new.status);
  end if;
  return new;
end;
$$;
create trigger parts_orders_event after insert or update of status on public.parts_orders
  for each row execute function private.parts_order_event();

-- Existing orders: their known steps, already "mailed".
insert into public.parts_order_events (order_id, status, created_at, mailed_at)
select o.id, x.status, x.at, now()
  from public.parts_orders o
 cross join lateral (values ('awaiting_payment', o.created_at), ('paid', o.paid_at),
                            (case when o.delivery = 'shipping' then 'shipped' else 'ready' end, o.ready_at),
                            ('completed', o.completed_at), ('cancelled', o.cancelled_at)) x(status, at)
 where x.at is not null;

-- Service: claim the e-mail for one step (once). True when this call claimed it.
create function public.parts_event_mail_claim(p_event bigint)
returns boolean
language sql
security definer
set search_path = ''
as $$
  with c as (
    update public.parts_order_events e set mailed_at = now()
      from public.parts_orders o
     where e.id = p_event and o.id = e.order_id and e.mailed_at is null
       and e.status in ('shipped', 'ready', 'completed', 'cancelled') and o.paid_at is not null
    returning e.id)
  select exists (select 1 from c);
$$;
create function public.parts_event_mail_unclaim(p_event bigint)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.parts_order_events set mailed_at = null where id = p_event;
$$;
revoke execute on function public.parts_event_mail_claim(bigint) from public, anon, authenticated;
revoke execute on function public.parts_event_mail_unclaim(bigint) from public, anon, authenticated;
grant execute on function public.parts_event_mail_claim(bigint) to service_role;
grant execute on function public.parts_event_mail_unclaim(bigint) to service_role;

-- Admin: the next step. Shipping orders go Pakket -> Sendt (needs a carrier and
-- the money taken); pickup orders Pakket -> Klar til afhentning -> Afhentet
-- (the money is taken at pickup). Sending the same status again saves the
-- supplier reference, carrier and tracking number only.
drop function public.admin_update_parts_order(uuid, text, text, text, text);
create function public.admin_update_parts_order(p_order_id uuid, p_status text, p_supplier_ref text default null,
                                                p_tracking text default null, p_note text default null, p_carrier text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.parts_orders;
  v_ok boolean;
  v_carrier public.parts_carriers;
  v_tracking text := nullif(trim(p_tracking), '');
begin
  if not private.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into v_order from public.parts_orders where id = p_order_id for update;
  if v_order.id is null then
    raise exception 'order not found' using errcode = 'P0002';
  end if;
  v_ok := p_status = v_order.status
    or (v_order.status = 'awaiting_payment' and p_status = 'cancelled')
    or (v_order.status = 'paid' and p_status in ('ordered', 'packed', 'cancelled'))
    or (v_order.status = 'ordered' and p_status in ('supplier_received', 'cancelled'))
    or (v_order.status = 'supplier_received' and p_status in ('packed', 'cancelled'))
    or (v_order.status = 'packed' and p_status = 'cancelled')
    or (v_order.status = 'packed' and v_order.delivery = 'shipping' and p_status = 'shipped')
    or (v_order.status = 'packed' and v_order.delivery = 'pickup' and p_status = 'ready')
    or (v_order.status = 'ready' and p_status in ('completed', 'cancelled'))
    or (v_order.status = 'shipped' and p_status = 'completed');
  if not v_ok then
    raise exception 'step not allowed' using errcode = '22023', hint = 'transition';
  end if;
  if v_tracking is not null and v_tracking !~ '^[A-Za-z0-9][A-Za-z0-9 -]{2,59}$' then
    raise exception 'bad tracking number' using errcode = '22023', hint = 'tracking';
  end if;
  if nullif(trim(p_carrier), '') is not null then
    select * into v_carrier from public.parts_carriers where code = lower(trim(p_carrier));
    if v_carrier.code is null then
      raise exception 'unknown carrier' using errcode = '22023', hint = 'carrier';
    end if;
  elsif v_order.shipping_carrier_code is not null then
    select * into v_carrier from public.parts_carriers where code = v_order.shipping_carrier_code;
  end if;
  if p_status = 'shipped' and v_order.status <> 'shipped' and v_carrier.code is null then
    raise exception 'carrier needed' using errcode = '23514', hint = 'carrier';
  end if;
  -- The money is taken when the parts leave the shop (sent or picked up).
  if ((p_status = 'shipped' and v_order.status <> 'shipped') or (p_status = 'completed' and v_order.status <> 'completed'))
     and not exists (select 1 from public.parts_order_payments p where p.order_id = p_order_id and p.state = 'captured'
                        and p.captured_ore >= v_order.total_ore) then
    raise exception 'payment not taken' using errcode = 'P0001', hint = 'payment';
  end if;
  if p_status = 'cancelled' and v_order.status <> 'cancelled' and exists (
       select 1 from public.parts_order_payments p where p.order_id = p_order_id
         and (p.state = 'authorized' or (p.state = 'captured' and p.refunded_ore < p.captured_ore))) then
    raise exception 'payment still open' using errcode = 'P0001', hint = 'payment';
  end if;
  update public.parts_orders
     set status = p_status,
         supplier_order_ref = coalesce(nullif(trim(p_supplier_ref), ''), supplier_order_ref),
         tracking = coalesce(v_tracking, tracking),
         shipping_carrier_code = case when v_order.delivery = 'shipping' then coalesce(v_carrier.code, shipping_carrier_code) else shipping_carrier_code end,
         shipping_carrier = case when v_order.delivery = 'shipping' then coalesce(v_carrier.name, shipping_carrier) else shipping_carrier end,
         admin_note = coalesce(nullif(trim(p_note), ''), admin_note),
         ready_at = case when p_status in ('ready', 'shipped') then coalesce(ready_at, now()) else ready_at end,
         completed_at = case when p_status = 'completed' then coalesce(completed_at, now()) else completed_at end,
         cancelled_at = case when p_status = 'cancelled' then coalesce(cancelled_at, now()) else cancelled_at end
   where id = p_order_id;
  perform private.write_audit_log('parts_order.status', 'parts_order', p_order_id::text,
    jsonb_build_object('from', v_order.status, 'to', p_status, 'carrier', v_carrier.code, 'tracking', v_tracking,
                       'supplier_ref', nullif(trim(p_supplier_ref), '')));
end;
$$;
revoke execute on function public.admin_update_parts_order(uuid, text, text, text, text, text) from public, anon;
grant execute on function public.admin_update_parts_order(uuid, text, text, text, text, text) to authenticated;

-- The tracker: the order's steps, parts and shipment, for its customer, an
-- admin, or anyone holding the link from the e-mails (reference + token).
create function public.parts_track(p_ref text, p_token text default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
           'id', o.id, 'reference', o.reference, 'status', o.status, 'delivery', o.delivery,
           'created_at', o.created_at, 'subtotal_ore', o.subtotal_ore, 'shipping_ore', o.shipping_ore, 'total_ore', o.total_ore,
           'reverse_charge', o.reverse_charge, 'invoice_no', o.invoice_no, 'carrier', o.shipping_carrier, 'tracking', o.tracking,
           'tracking_url', case when o.tracking is not null and c.tracking_url is not null
                                then replace(c.tracking_url, '{tracking}', replace(o.tracking, ' ', '')) end,
           'ship_city', o.ship_city, 'token', o.track_token,
           'items', (select coalesce(jsonb_agg(jsonb_build_object('name', i.name, 'sku', i.sku, 'qty', i.quantity, 'unit_ore', i.unit_price_ore) order by i.line), '[]')
                       from public.parts_order_items i where i.order_id = o.id),
           'events', (select coalesce(jsonb_agg(jsonb_build_object('status', e.status, 'at', e.created_at) order by e.id), '[]')
                        from public.parts_order_events e where e.order_id = o.id))
    from public.parts_orders o
    left join public.parts_carriers c on c.code = o.shipping_carrier_code
   where o.reference = upper(trim(p_ref))
     and ((p_token is not null and o.track_token = p_token)
          or o.customer_id = (select auth.uid())
          or private.is_admin());
$$;
revoke execute on function public.parts_track(text, text) from public;
grant execute on function public.parts_track(text, text) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. Checkout with a chosen carrier: its own DK or EU price and free-shipping limit.
-- ---------------------------------------------------------------------------
drop function public.parts_place_order(jsonb, text, text, text, text, text, text, text, text, text, text, text, text, text, text);
create function public.parts_place_order(p_items jsonb, p_delivery text, p_name text, p_phone text,
                                         p_address text default null, p_postcode text default null, p_city text default null,
                                         p_email text default null, p_bill_address text default null,
                                         p_bill_postcode text default null, p_bill_city text default null,
                                         p_company text default null, p_cvr text default null,
                                         p_country text default 'DK', p_vat_no text default null, p_carrier text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.parts_shop_settings;
  c public.parts_carriers;
  v_uid uuid := (select auth.uid());
  v_trade boolean := private.parts_is_trade();
  v_country text := upper(coalesce(nullif(trim(p_country), ''), 'DK'));
  v_rc boolean := false;
  v_vat_no text;
  v_checked_at timestamptz;
  v_check_ref text;
  v_order uuid;
  v_sub integer := 0;
  v_sub_incl integer := 0;
  v_ship integer := 0;
  v_free integer;
  v_line integer := 0;
  r record;
  v_price integer;
  v_price_ex integer;
  v_stock boolean;
begin
  if v_uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if not private.parts_shop_ready() then
    raise exception 'shop closed' using errcode = 'P0001';
  end if;
  select * into s from public.parts_shop_settings where id;
  if p_delivery = 'shipping' then
    -- The chosen carrier (or, if none was sent, the cheapest active one) with a price for the destination.
    select * into c from public.parts_carriers k
     where k.active and (nullif(trim(p_carrier), '') is null or k.code = lower(trim(p_carrier)))
       and (case when v_country = 'DK' then k.price_dk_ore else k.price_eu_ore end) is not null
     order by (case when v_country = 'DK' then k.price_dk_ore else k.price_eu_ore end), k.position
     limit 1;
  end if;
  if p_delivery not in ('pickup', 'shipping')
     or (p_delivery = 'pickup' and not s.pickup_enabled)
     or (p_delivery = 'shipping' and c.code is null) then
    raise exception 'delivery not offered' using errcode = '22023';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 30 then
    raise exception 'bad items' using errcode = '22023';
  end if;
  if v_country <> 'DK' then
    -- Reverse charge: another EU country, shipped there, with a fresh valid VIES answer.
    if private.parts_eu_vat_prefix(v_country) is null or not s.reverse_charge_enabled
       or p_delivery <> 'shipping' or nullif(trim(p_company), '') is null then
      raise exception 'country not offered' using errcode = '22023';
    end if;
    v_vat_no := regexp_replace(upper(coalesce(p_vat_no, '')), '[^0-9A-Z+*]', '', 'g');
    if left(v_vat_no, 2) <> private.parts_eu_vat_prefix(v_country) then
      raise exception 'VAT number not confirmed' using errcode = '23514';
    end if;
    select k.checked_at, k.request_ref into v_checked_at, v_check_ref
      from private.parts_vat_checks k
     where k.user_id = v_uid and k.vat_no = v_vat_no and k.valid and k.checked_at > now() - interval '30 minutes'
     order by k.checked_at desc limit 1;
    if v_checked_at is null then
      raise exception 'VAT number not confirmed' using errcode = '23514';
    end if;
    v_rc := true;
  elsif v_trade and (nullif(trim(p_company), '') is null or coalesce(trim(p_cvr), '') !~ '^[0-9]{8}$') then
    raise exception 'company and CVR needed' using errcode = '23514';
  end if;
  insert into public.parts_orders (customer_id, seller_partner_id, delivery, contact_name, contact_phone, contact_email,
                                   bill_address, bill_postcode, bill_city, bill_country, buyer_company, buyer_cvr,
                                   ship_address, ship_postcode, ship_city, ship_country, subtotal_ore, shipping_ore, total_ore,
                                   vat_bp, shipping_carrier, shipping_carrier_code, reverse_charge, buyer_vat_no, vat_checked_at, vat_check_ref)
  values (v_uid, s.seller_partner_id, p_delivery, trim(p_name), trim(p_phone), nullif(lower(trim(p_email)), ''),
          nullif(trim(p_bill_address), ''), nullif(trim(p_bill_postcode), ''), nullif(trim(p_bill_city), ''), v_country,
          case when v_trade or v_rc then trim(p_company) end, case when v_trade and not v_rc then trim(p_cvr) end,
          case when p_delivery = 'shipping' then nullif(trim(p_address), '') end,
          case when p_delivery = 'shipping' then nullif(trim(p_postcode), '') end,
          case when p_delivery = 'shipping' then nullif(trim(p_city), '') end,
          v_country, 1, 0, 1,
          case when v_rc then 0 else s.vat_bp end,
          case when p_delivery = 'shipping' then c.name end,
          case when p_delivery = 'shipping' then c.code end,
          v_rc, case when v_rc then v_vat_no end, v_checked_at, v_check_ref)
  returning id into v_order;
  for r in
    select (e ->> 'id')::uuid as pid, sum((e ->> 'qty')::integer)::integer as qty
      from jsonb_array_elements(p_items) e group by 1
  loop
    if r.qty is null or r.qty not between 1 and 20 then
      raise exception 'bad quantity' using errcode = '22023';
    end if;
    select k.price_ore, k.price_ex_vat_ore, k.in_stock into v_price, v_price_ex, v_stock
      from public.parts_catalog(null, null, array[r.pid], 1, 0) k;
    if v_price is null then
      raise exception 'product not available' using errcode = 'P0002';
    end if;
    if not v_stock then
      raise exception 'out of stock' using errcode = 'P0003';
    end if;
    v_line := v_line + 1;
    insert into public.parts_order_items (order_id, line, product_id, supplier_id, sku, name, quantity, unit_price_ore, unit_cost_cents)
    select v_order, v_line, p.id, p.supplier_id, p.sku, p.name, r.qty, case when v_rc then v_price_ex else v_price end, p.cost_cents
      from public.parts_products p where p.id = r.pid;
    v_sub := v_sub + (case when v_rc then v_price_ex else v_price end) * r.qty;
    v_sub_incl := v_sub_incl + v_price * r.qty;
  end loop;
  if p_delivery = 'shipping' then
    v_ship := case when v_rc then c.price_eu_ore else c.price_dk_ore end;
    -- Free shipping with this carrier: the goods incl. VAT reach its limit (EUR, in kr at the shop's rate).
    v_free := private.parts_free_from_ore(c.free_from_eur);
    if v_free is not null and v_sub_incl >= v_free then
      v_ship := 0;
    end if;
  end if;
  update public.parts_orders
     set subtotal_ore = v_sub, shipping_ore = v_ship, total_ore = v_sub + v_ship
   where id = v_order;
  return v_order;
end;
$$;
revoke execute on function public.parts_place_order(jsonb, text, text, text, text, text, text, text, text, text, text, text, text, text, text, text) from public, anon;
grant execute on function public.parts_place_order(jsonb, text, text, text, text, text, text, text, text, text, text, text, text, text, text, text) to authenticated, service_role;
