-- Parts shop: UPS shipping, free shipping over an amount, and EU reverse charge
-- (owner 2026-12-16: "UPS / amount 300 EURO / option yes").
--
-- * Settings: the carrier's name (UPS), the free-shipping limit in EUR (shown
--   and compared in kr with the shop's EUR rate, against the goods incl. VAT),
--   the price for shipping to another EU country, and a reverse-charge switch.
--   All values are entered on /admin/parts; nothing is set here.
-- * Reverse charge: a company in another EU country with a VAT number that the
--   EU's VIES service has just confirmed pays no Danish VAT. The website asks
--   VIES and records the answer (service role only); parts_place_order then
--   accepts the order only with a fresh valid answer for that buyer and number.
--   Such orders are shipped (UPS) to that country, never picked up.
-- * Orders keep the VAT rate they were charged with, the carrier, the countries,
--   the buyer's VAT number and the VIES answer (date and reference).

alter table public.parts_shop_settings
  add column if not exists shipping_carrier text not null default 'UPS' check (char_length(shipping_carrier) between 1 and 40),
  add column if not exists free_shipping_from_eur numeric(10, 2) check (free_shipping_from_eur > 0 and free_shipping_from_eur < 100000),
  add column if not exists eu_shipping_ore integer check (eu_shipping_ore between 0 and 1000000),
  add column if not exists reverse_charge_enabled boolean not null default false;

alter table public.parts_orders
  add column if not exists vat_bp integer check (vat_bp between 0 and 10000),
  add column if not exists shipping_carrier text check (char_length(shipping_carrier) <= 40),
  add column if not exists bill_country text not null default 'DK' check (bill_country ~ '^[A-Z]{2}$'),
  add column if not exists ship_country text not null default 'DK' check (ship_country ~ '^[A-Z]{2}$'),
  add column if not exists reverse_charge boolean not null default false,
  add column if not exists buyer_vat_no text check (buyer_vat_no is null or buyer_vat_no ~ '^[A-Z]{2}[0-9A-Z+*]{2,14}$'),
  add column if not exists vat_checked_at timestamptz,
  add column if not exists vat_check_ref text check (char_length(vat_check_ref) <= 100),
  add constraint parts_orders_reverse_charge_check
    check (not reverse_charge or (buyer_vat_no is not null and vat_checked_at is not null and buyer_company is not null
                                  and delivery = 'shipping' and ship_country <> 'DK' and vat_bp = 0));

-- Postcodes: Danish ones keep four digits; other countries their own format.
alter table public.parts_orders drop constraint parts_orders_ship_postcode_check;
alter table public.parts_orders drop constraint parts_orders_bill_postcode_check;
alter table public.parts_orders
  add constraint parts_orders_ship_postcode_check check (ship_postcode is null
    or (ship_country = 'DK' and ship_postcode ~ '^[0-9]{4}$')
    or (ship_country <> 'DK' and ship_postcode ~ '^[A-Za-z0-9][A-Za-z0-9 -]{1,9}$')),
  add constraint parts_orders_bill_postcode_check check (bill_postcode is null
    or (bill_country = 'DK' and bill_postcode ~ '^[0-9]{4}$')
    or (bill_country <> 'DK' and bill_postcode ~ '^[A-Za-z0-9][A-Za-z0-9 -]{1,9}$'));

-- The other EU countries (ISO codes) and their VAT prefix (Greece uses EL).
create function private.parts_eu_vat_prefix(p_country text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when p_country = 'GR' then 'EL' else p_country end
   where p_country = any (array['AT','BE','BG','HR','CY','CZ','EE','FI','FR','DE','GR','HU','IE','IT','LV','LT','LU',
                                'MT','NL','PL','PT','RO','SK','SI','ES','SE']);
$$;

-- VIES answers, written by the website (service role) right before an order.
create table private.parts_vat_checks (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  vat_no      text not null check (vat_no ~ '^[A-Z]{2}[0-9A-Z+*]{2,14}$'),
  valid       boolean not null,
  trader_name text check (char_length(trader_name) <= 300),
  request_ref text check (char_length(request_ref) <= 100),
  checked_at  timestamptz not null default now()
);
create index parts_vat_checks_user_idx on private.parts_vat_checks (user_id, vat_no, checked_at desc);
revoke all on private.parts_vat_checks from public, anon, authenticated;

create function public.parts_record_vat_check(p_user uuid, p_vat_no text, p_valid boolean, p_name text, p_ref text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into private.parts_vat_checks (user_id, vat_no, valid, trader_name, request_ref)
  values (p_user, upper(p_vat_no), p_valid, left(nullif(trim(p_name), ''), 300), left(nullif(trim(p_ref), ''), 100));
$$;
revoke execute on function public.parts_record_vat_check(uuid, text, boolean, text, text) from public, anon, authenticated;
grant execute on function public.parts_record_vat_check(uuid, text, boolean, text, text) to service_role;

-- What anyone may know about the shop (adds carrier, free-shipping limit in øre, EU shipping).
drop function public.parts_shop_public();
create function public.parts_shop_public()
returns table (ready boolean, pickup_enabled boolean, shipping_enabled boolean, shipping_ore integer,
               seller_name text, seller_id uuid, shipping_carrier text, free_shipping_from_ore integer,
               eu_enabled boolean, eu_shipping_ore integer)
language sql
stable
security definer
set search_path = ''
as $$
  select private.parts_shop_ready(), s.pickup_enabled, s.shipping_enabled, s.shipping_ore,
         p.display_name, p.id, s.shipping_carrier,
         case when s.free_shipping_from_eur is not null and s.eur_dkk is not null
              then ceil(s.free_shipping_from_eur * s.eur_dkk * 100)::integer end,
         s.reverse_charge_enabled and s.shipping_enabled and s.eu_shipping_ore is not null,
         s.eu_shipping_ore
    from public.parts_shop_settings s
    left join public.partners p on p.id = s.seller_partner_id
   where s.id;
$$;
revoke execute on function public.parts_shop_public() from public;
grant execute on function public.parts_shop_public() to anon, authenticated, service_role;

drop function public.parts_place_order(jsonb, text, text, text, text, text, text, text, text, text, text, text, text);

create function public.parts_place_order(p_items jsonb, p_delivery text, p_name text, p_phone text,
                                         p_address text default null, p_postcode text default null, p_city text default null,
                                         p_email text default null, p_bill_address text default null,
                                         p_bill_postcode text default null, p_bill_city text default null,
                                         p_company text default null, p_cvr text default null,
                                         p_country text default 'DK', p_vat_no text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.parts_shop_settings;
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
  if p_delivery not in ('pickup', 'shipping')
     or (p_delivery = 'pickup' and not s.pickup_enabled)
     or (p_delivery = 'shipping' and not s.shipping_enabled) then
    raise exception 'delivery not offered' using errcode = '22023';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 30 then
    raise exception 'bad items' using errcode = '22023';
  end if;
  if v_country <> 'DK' then
    -- Reverse charge: another EU country, shipped there, with a fresh valid VIES answer.
    if private.parts_eu_vat_prefix(v_country) is null or not s.reverse_charge_enabled or s.eu_shipping_ore is null
       or p_delivery <> 'shipping' or nullif(trim(p_company), '') is null then
      raise exception 'country not offered' using errcode = '22023';
    end if;
    -- The full number with its country prefix (DE123456789), as the website checked it.
    v_vat_no := regexp_replace(upper(coalesce(p_vat_no, '')), '[^0-9A-Z+*]', '', 'g');
    if left(v_vat_no, 2) <> private.parts_eu_vat_prefix(v_country) then
      raise exception 'VAT number not confirmed' using errcode = '23514';
    end if;
    select c.checked_at, c.request_ref into v_checked_at, v_check_ref
      from private.parts_vat_checks c
     where c.user_id = v_uid and c.vat_no = v_vat_no and c.valid and c.checked_at > now() - interval '30 minutes'
     order by c.checked_at desc limit 1;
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
                                   vat_bp, shipping_carrier, reverse_charge, buyer_vat_no, vat_checked_at, vat_check_ref)
  values (v_uid, s.seller_partner_id, p_delivery, trim(p_name), trim(p_phone), nullif(lower(trim(p_email)), ''),
          nullif(trim(p_bill_address), ''), nullif(trim(p_bill_postcode), ''), nullif(trim(p_bill_city), ''), v_country,
          case when v_trade or v_rc then trim(p_company) end, case when v_trade and not v_rc then trim(p_cvr) end,
          case when p_delivery = 'shipping' then nullif(trim(p_address), '') end,
          case when p_delivery = 'shipping' then nullif(trim(p_postcode), '') end,
          case when p_delivery = 'shipping' then nullif(trim(p_city), '') end,
          v_country, 1, 0, 1,
          case when v_rc then 0 else s.vat_bp end,
          case when p_delivery = 'shipping' then s.shipping_carrier end,
          v_rc, case when v_rc then v_vat_no end, v_checked_at, v_check_ref)
  returning id into v_order;
  for r in
    select (e ->> 'id')::uuid as pid, sum((e ->> 'qty')::integer)::integer as qty
      from jsonb_array_elements(p_items) e group by 1
  loop
    if r.qty is null or r.qty not between 1 and 20 then
      raise exception 'bad quantity' using errcode = '22023';
    end if;
    select c.price_ore, c.price_ex_vat_ore, c.in_stock into v_price, v_price_ex, v_stock
      from public.parts_catalog(null, null, array[r.pid], 1, 0) c;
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
    v_ship := case when v_rc then s.eu_shipping_ore else s.shipping_ore end;
    -- Free shipping: the goods incl. VAT reach the limit (EUR, in kr at the shop's rate).
    if s.free_shipping_from_eur is not null and s.eur_dkk is not null then
      v_free := ceil(s.free_shipping_from_eur * s.eur_dkk * 100)::integer;
      if v_sub_incl >= v_free then
        v_ship := 0;
      end if;
    end if;
  end if;
  update public.parts_orders
     set subtotal_ore = v_sub, shipping_ore = v_ship, total_ore = v_sub + v_ship
   where id = v_order;
  return v_order;
end;
$$;

revoke execute on function public.parts_place_order(jsonb, text, text, text, text, text, text, text, text, text, text, text, text, text, text) from public, anon;
grant execute on function public.parts_place_order(jsonb, text, text, text, text, text, text, text, text, text, text, text, text, text, text) to authenticated, service_role;

drop function public.admin_save_parts_settings(boolean, uuid, integer, integer, numeric, integer, boolean, boolean, boolean, integer, text, text);

create function public.admin_save_parts_settings(
  p_enabled boolean, p_seller_partner_id uuid, p_markup_bp integer, p_trade_markup_bp integer, p_eur_dkk numeric, p_vat_bp integer,
  p_price_ending_9 boolean, p_pickup boolean, p_shipping boolean, p_shipping_ore integer,
  p_supplier_base_url text, p_consumer_name text,
  p_shipping_carrier text default null, p_free_shipping_eur numeric default null,
  p_eu_shipping_ore integer default null, p_reverse_charge boolean default null)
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
         shipping_carrier = coalesce(nullif(trim(p_shipping_carrier), ''), shipping_carrier),
         free_shipping_from_eur = p_free_shipping_eur,
         eu_shipping_ore = p_eu_shipping_ore,
         reverse_charge_enabled = coalesce(p_reverse_charge, false),
         updated_by = (select auth.uid()), updated_at = now()
   where id;
  perform private.write_audit_log('parts_shop.settings', 'parts_shop', 'settings',
    jsonb_build_object('enabled', p_enabled, 'markup_bp', p_markup_bp, 'eur_dkk', p_eur_dkk, 'vat_bp', p_vat_bp,
                       'shipping_ore', p_shipping_ore, 'free_shipping_eur', p_free_shipping_eur,
                       'eu_shipping_ore', p_eu_shipping_ore, 'reverse_charge', p_reverse_charge));
end;
$$;
revoke execute on function public.admin_save_parts_settings(boolean, uuid, integer, integer, numeric, integer, boolean, boolean, boolean, integer, text, text, text, numeric, integer, boolean) from public, anon;
grant execute on function public.admin_save_parts_settings(boolean, uuid, integer, integer, numeric, integer, boolean, boolean, boolean, integer, text, text, text, numeric, integer, boolean) to authenticated;
