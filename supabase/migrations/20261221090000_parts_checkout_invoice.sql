-- Parts shop checkout, order confirmation and invoice.
--
-- * parts_orders gets the buyer's e-mail, billing address and (for business
--   buyers) company name and CVR, an invoice number from its own sequence,
--   and one-time flags for the confirmation and invoice e-mails.
-- * parts_place_order() takes those details. Company and CVR are kept only
--   for business buyers (approved partner shops and business-account members);
--   for them they are required. Prices are still set by the database.
-- * parts_mail_claim() / parts_mail_unclaim(): the server claims an e-mail
--   before sending it, so each one goes out once (service role only).
--   The invoice number is given when the money has been taken (captured).

alter table public.parts_orders
  add column if not exists contact_email text check (contact_email is null or (char_length(contact_email) <= 200 and contact_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  add column if not exists bill_address text check (bill_address is null or char_length(bill_address) <= 200),
  add column if not exists bill_postcode text check (bill_postcode is null or bill_postcode ~ '^[0-9]{4}$'),
  add column if not exists bill_city text check (bill_city is null or char_length(bill_city) <= 100),
  add column if not exists buyer_company text check (buyer_company is null or char_length(buyer_company) between 1 and 160),
  add column if not exists buyer_cvr text check (buyer_cvr is null or buyer_cvr ~ '^[0-9]{8}$'),
  add column if not exists invoice_no bigint unique,
  add column if not exists invoiced_at timestamptz,
  add column if not exists confirmation_sent_at timestamptz,
  add column if not exists invoice_sent_at timestamptz;

create sequence if not exists private.parts_invoice_no_seq as bigint start with 1 minvalue 1;

drop function public.parts_place_order(jsonb, text, text, text, text, text, text);

create function public.parts_place_order(p_items jsonb, p_delivery text, p_name text, p_phone text,
                                         p_address text default null, p_postcode text default null, p_city text default null,
                                         p_email text default null, p_bill_address text default null,
                                         p_bill_postcode text default null, p_bill_city text default null,
                                         p_company text default null, p_cvr text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.parts_shop_settings;
  v_uid uuid := (select auth.uid());
  v_trade boolean := private.parts_is_trade();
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
  if v_trade and (nullif(trim(p_company), '') is null or coalesce(trim(p_cvr), '') !~ '^[0-9]{8}$') then
    raise exception 'company and CVR needed' using errcode = '23514';
  end if;
  insert into public.parts_orders (customer_id, seller_partner_id, delivery, contact_name, contact_phone, contact_email,
                                   bill_address, bill_postcode, bill_city, buyer_company, buyer_cvr,
                                   ship_address, ship_postcode, ship_city, subtotal_ore, shipping_ore, total_ore)
  values (v_uid, s.seller_partner_id, p_delivery, trim(p_name), trim(p_phone), nullif(lower(trim(p_email)), ''),
          nullif(trim(p_bill_address), ''), nullif(trim(p_bill_postcode), ''), nullif(trim(p_bill_city), ''),
          case when v_trade then trim(p_company) end, case when v_trade then trim(p_cvr) end,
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

revoke execute on function public.parts_place_order(jsonb, text, text, text, text, text, text, text, text, text, text, text, text) from public, anon;
grant execute on function public.parts_place_order(jsonb, text, text, text, text, text, text, text, text, text, text, text, text) to authenticated, service_role;

-- p_kind 'confirmation': the order is paid (reserved) and no confirmation went out yet.
-- p_kind 'invoice': the money is taken (captured); gives the invoice number if
-- missing. Returns the invoice number (or 0 for a confirmation) when this call
-- claimed the e-mail, null when there is nothing to send.
create function public.parts_mail_claim(p_order uuid, p_kind text)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.parts_orders;
begin
  select * into o from public.parts_orders where id = p_order for update;
  if o.id is null or o.status in ('awaiting_payment', 'cancelled') then
    return null;
  end if;
  if p_kind = 'confirmation' then
    if o.confirmation_sent_at is not null then
      return null;
    end if;
    update public.parts_orders set confirmation_sent_at = now() where id = p_order;
    return 0;
  elsif p_kind = 'invoice' then
    if o.invoice_sent_at is not null
       or not exists (select 1 from public.parts_order_payments p
                       where p.order_id = p_order and p.state = 'captured' and p.captured_ore >= p.amount_ore) then
      return null;
    end if;
    update public.parts_orders
       set invoice_no = coalesce(invoice_no, nextval('private.parts_invoice_no_seq')),
           invoiced_at = coalesce(invoiced_at, now()),
           invoice_sent_at = now()
     where id = p_order
    returning invoice_no into o.invoice_no;
    perform private.write_audit_log('parts_order.invoiced', 'parts_order', p_order::text, jsonb_build_object('invoice_no', o.invoice_no));
    return o.invoice_no;
  end if;
  raise exception 'bad kind' using errcode = '22023';
end;
$$;

-- Sending failed: allow a later try (the invoice number stays).
create function public.parts_mail_unclaim(p_order uuid, p_kind text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.parts_orders
     set confirmation_sent_at = case when p_kind = 'confirmation' then null else confirmation_sent_at end,
         invoice_sent_at = case when p_kind = 'invoice' then null else invoice_sent_at end
   where id = p_order;
$$;

revoke execute on function public.parts_mail_claim(uuid, text) from public, anon, authenticated;
revoke execute on function public.parts_mail_unclaim(uuid, text) from public, anon, authenticated;
grant execute on function public.parts_mail_claim(uuid, text) to service_role;
grant execute on function public.parts_mail_unclaim(uuid, text) to service_role;
