-- Drop-shipping from MobileSentrix: each line of a shipping order has a tick
-- "send directly from MobileSentrix" (on by default, from the shop settings).
-- Ticked lines go on the MobileSentrix order with the customer's address;
-- unticked lines come from another supplier or our stock and we send them.
--   all lines ticked:  Bestilt hos leverandør -> Sendt (supplier's carrier and
--                      tracking number) -> Leveret. No Modtaget/Pakket here.
--   some ticked:       the normal path for our part, and Sendt needs both our
--                      tracking number and the supplier's.
--   none ticked:       as before.
-- Payment is still taken at Sendt and the invoice follows. Pickup orders never
-- ship direct.

alter table public.parts_order_items
  add column direct boolean not null default false;

alter table public.parts_orders
  add column direct_carrier_code text references public.parts_carriers(code),
  add column direct_tracking text check (direct_tracking is null or char_length(direct_tracking) <= 60);

alter table public.parts_shop_settings
  add column ship_direct_default boolean not null default true;

-- Admin and customers read orders through row security; these columns join the
-- ones they may already see.
grant select (direct) on public.parts_order_items to authenticated;
grant select (direct_carrier_code, direct_tracking) on public.parts_orders to authenticated;

-- 'all', 'some' or 'none' of the order's lines ship straight from the supplier.
create function private.parts_order_direct(p_order uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when o.delivery <> 'shipping' or not exists (select 1 from public.parts_order_items i where i.order_id = o.id and i.direct) then 'none'
              when exists (select 1 from public.parts_order_items i where i.order_id = o.id and not i.direct) then 'some'
              else 'all' end
    from public.parts_orders o where o.id = p_order;
$$;
revoke execute on function private.parts_order_direct(uuid) from public, anon, authenticated;

-- New lines of a shipping order take the shop's default.
create function private.parts_order_item_direct_default()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.direct := coalesce((select o.delivery = 'shipping' from public.parts_orders o where o.id = new.order_id), false)
                and coalesce((select s.ship_direct_default from public.parts_shop_settings s limit 1), false);
  return new;
end;
$$;
revoke execute on function private.parts_order_item_direct_default() from public, anon, authenticated;
create trigger parts_order_items_direct_default before insert on public.parts_order_items
  for each row execute function private.parts_order_item_direct_default();

-- Admin: which lines go on the MobileSentrix drop-ship order (the ticked line
-- numbers; the rest are unticked). Shipping orders only, until they are ordered.
create function public.admin_set_parts_order_direct(p_order_id uuid, p_lines integer[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.parts_orders;
  v_before integer[];
  v_after integer[];
begin
  if not private.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into v_order from public.parts_orders where id = p_order_id for update;
  if v_order.id is null then
    raise exception 'order not found' using errcode = 'P0002';
  end if;
  if v_order.delivery <> 'shipping' then
    raise exception 'pickup order' using errcode = '22023', hint = 'direct';
  end if;
  if v_order.status not in ('awaiting_payment', 'paid', 'ordered') then
    raise exception 'too late to change' using errcode = '22023', hint = 'direct';
  end if;
  select coalesce(array_agg(line order by line), '{}') into v_before from public.parts_order_items where order_id = p_order_id and direct;
  update public.parts_order_items set direct = line = any(coalesce(p_lines, '{}')) where order_id = p_order_id;
  select coalesce(array_agg(line order by line), '{}') into v_after from public.parts_order_items where order_id = p_order_id and direct;
  if v_before is distinct from v_after then
    perform private.write_audit_log('parts_order.ship_direct', 'parts_order', p_order_id::text,
      jsonb_build_object('from', v_before, 'to', v_after, 'status', v_order.status));
  end if;
end;
$$;
revoke execute on function public.admin_set_parts_order_direct(uuid, integer[]) from public, anon;
grant execute on function public.admin_set_parts_order_direct(uuid, integer[]) to authenticated;

-- Admin: the supplier's shipment of the direct lines (only needed when some
-- lines are ours; when all are direct the order's own carrier/tracking is it).
create function public.admin_set_parts_direct_shipment(p_order_id uuid, p_carrier text, p_tracking text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.parts_orders;
  v_carrier text := nullif(lower(trim(p_carrier)), '');
  v_tracking text := nullif(trim(p_tracking), '');
begin
  if not private.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into v_order from public.parts_orders where id = p_order_id for update;
  if v_order.id is null then
    raise exception 'order not found' using errcode = 'P0002';
  end if;
  if v_order.status in ('completed', 'cancelled') then
    raise exception 'order closed' using errcode = '22023', hint = 'direct';
  end if;
  if v_tracking is not null and v_tracking !~ '^[A-Za-z0-9][A-Za-z0-9 -]{2,59}$' then
    raise exception 'bad tracking number' using errcode = '22023', hint = 'tracking';
  end if;
  if v_carrier is not null and not exists (select 1 from public.parts_carriers where code = v_carrier) then
    raise exception 'unknown carrier' using errcode = '22023', hint = 'carrier';
  end if;
  update public.parts_orders
     set direct_carrier_code = coalesce(v_carrier, direct_carrier_code),
         direct_tracking = coalesce(v_tracking, direct_tracking)
   where id = p_order_id;
  perform private.write_audit_log('parts_order.direct_shipment', 'parts_order', p_order_id::text,
    jsonb_build_object('carrier', v_carrier, 'tracking', v_tracking));
end;
$$;
revoke execute on function public.admin_set_parts_direct_shipment(uuid, text, text) from public, anon;
grant execute on function public.admin_set_parts_direct_shipment(uuid, text, text) to authenticated;

-- Admin: the default tick for new orders.
create function public.admin_set_parts_ship_direct_default(p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.parts_shop_settings set ship_direct_default = coalesce(p_on, false);
  perform private.write_audit_log('parts_shop.ship_direct_default', 'parts_shop_settings', 'settings',
    jsonb_build_object('on', coalesce(p_on, false)));
end;
$$;
revoke execute on function public.admin_set_parts_ship_direct_default(boolean) from public, anon;
grant execute on function public.admin_set_parts_ship_direct_default(boolean) to authenticated;

-- Admin: the next step, as before, plus the drop-ship paths (see the top).
create or replace function public.admin_update_parts_order(p_order_id uuid, p_status text, p_supplier_ref text default null,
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
  v_direct text;
begin
  if not private.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into v_order from public.parts_orders where id = p_order_id for update;
  if v_order.id is null then
    raise exception 'order not found' using errcode = 'P0002';
  end if;
  v_direct := private.parts_order_direct(p_order_id);
  v_ok := p_status = v_order.status
    or (v_order.status = 'awaiting_payment' and p_status = 'cancelled')
    or (v_order.status = 'paid' and p_status in ('ordered', 'cancelled'))
    or (v_order.status = 'paid' and v_direct = 'none' and p_status = 'packed')
    or (v_order.status = 'ordered' and p_status = 'cancelled')
    or (v_order.status = 'ordered' and v_direct <> 'all' and p_status = 'supplier_received')
    or (v_order.status = 'ordered' and v_direct = 'all' and p_status = 'shipped')
    or (v_order.status = 'supplier_received' and p_status in ('packed', 'cancelled'))
    or (v_order.status = 'packed' and p_status = 'cancelled')
    or (v_order.status = 'packed' and v_order.delivery = 'shipping' and v_direct <> 'all' and p_status = 'shipped')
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
  -- Some lines from the supplier, some from us: both tracking numbers first.
  if p_status = 'shipped' and v_order.status <> 'shipped' and v_direct = 'some'
     and (v_order.direct_tracking is null or v_order.direct_carrier_code is null) then
    raise exception 'supplier tracking needed' using errcode = '23514', hint = 'direct_tracking';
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
                       'supplier_ref', nullif(trim(p_supplier_ref), ''), 'direct', v_direct));
end;
$$;


-- The tracker also shows the drop-ship part and its tracking.
create or replace function public.parts_track(p_ref text, p_token text default null)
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
           'ship_city', o.ship_city, 'token', o.track_token, 'direct', private.parts_order_direct(o.id),
           'direct_carrier', dc.name, 'direct_tracking', o.direct_tracking,
           'direct_tracking_url', case when o.direct_tracking is not null and dc.tracking_url is not null
                                       then replace(dc.tracking_url, '{tracking}', replace(o.direct_tracking, ' ', '')) end,
           'items', (select coalesce(jsonb_agg(jsonb_build_object('name', i.name, 'sku', i.sku, 'qty', i.quantity, 'unit_ore', i.unit_price_ore, 'direct', i.direct) order by i.line), '[]')
                       from public.parts_order_items i where i.order_id = o.id),
           'events', (select coalesce(jsonb_agg(jsonb_build_object('status', e.status, 'at', e.created_at) order by e.id), '[]')
                        from public.parts_order_events e where e.order_id = o.id))
    from public.parts_orders o
    left join public.parts_carriers c on c.code = o.shipping_carrier_code
    left join public.parts_carriers dc on dc.code = o.direct_carrier_code
   where o.reference = upper(trim(p_ref))
     and ((p_token is not null and o.track_token = p_token)
          or o.customer_id = (select auth.uid())
          or private.is_admin());
$$;

notify pgrst, 'reload schema';
