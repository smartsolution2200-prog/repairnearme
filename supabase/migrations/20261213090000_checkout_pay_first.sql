-- =============================================================================
-- RepairNearMe: one checkout, pay first (owner request 2026-12-11)
--
-- The customer picks a repair at a fixed price, checks out and pays straight
-- away with MobilePay. MobilePay only reserves the money; the shop confirms the
-- booking afterwards. The web server takes the money when the repair is
-- completed, and releases the reservation when the shop declines, the
-- customer cancels, an admin moves the booking or the price changes.
--
-- * job_payment_quote: a booking that is still waiting for the shop
--   ("requested") can now be paid when its price is fixed: a price from the
--   shop's model price list, or a price the customer approved. Bookings with a
--   "from" price still wait until the shop has confirmed the price.
-- * private.job_amount_due: the amount to pay for a repair (approved price,
--   else the listed price, minus the order's discount). One place for the rule;
--   job_payment_quote and the server (job_amount_due, service role) use it.
-- * shop_takes_online_payment: whether a shop has MobilePay switched on, so the
--   checkout can offer it. Not secret.
-- =============================================================================

create function private.job_amount_due(p_job_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select case
           when coalesce(j.approved_price_ore, j.quoted_price_ore) is null then null
           when o.discount_percent_bp is null then coalesce(j.approved_price_ore, j.quoted_price_ore)
           else round(coalesce(j.approved_price_ore, j.quoted_price_ore)::numeric * (10000 - o.discount_percent_bp) / 10000)::integer
         end
    from public.repair_jobs j
    left join public.repair_orders o on o.id = j.order_id
   where j.id = p_job_id;
$$;

-- Server only (service role): the amount due, to check a reservation still matches the price.
create function public.job_amount_due(p_job_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select private.job_amount_due(p_job_id);
$$;
revoke execute on function public.job_amount_due(uuid) from public, anon, authenticated;
grant execute on function public.job_amount_due(uuid) to service_role;

create or replace function public.job_payment_quote(p_job_id uuid)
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
  v_live uuid;
  v_reason text;
  v_fixed boolean;
begin
  select * into v_job from public.repair_jobs where id = p_job_id;
  if v_job.id is null or v_job.customer_id is distinct from (select auth.uid()) then
    return query select false, 'not_customer'::text, null::integer, null::text, null::text, null::uuid, null::text, null::uuid;
    return;
  end if;
  select * into v_set from public.partner_payment_settings s where s.partner_id = v_job.partner_id;
  select p.id into v_live from public.repair_job_payments p
   where p.job_id = p_job_id and p.state in ('created', 'authorized', 'captured');
  v_price := private.job_amount_due(p_job_id);
  -- A fixed price: from the shop's model price list, or approved by the customer.
  v_fixed := v_job.approved_price_ore is not null or (v_job.device_model_id is not null and v_job.quoted_price_ore is not null);
  v_reason := case
    when v_set.partner_id is null or not v_set.mobilepay_enabled or v_set.mobilepay_msn is null then 'not_enabled'
    when v_job.status in ('rejected', 'cancelled') then 'status'
    when v_job.status = 'requested' and not v_fixed then 'status'
    when v_job.paid_at is not null then 'already_paid'
    when v_live is not null then 'live_payment'
    when exists (select 1 from public.repair_job_quotes q where q.job_id = p_job_id and q.status = 'pending') then 'quote_open'
    when v_price is null or v_price < 100 then 'no_price'
  end;
  return query select v_reason is null, v_reason, v_price, v_set.mobilepay_msn, v_set.credential_set,
    v_job.partner_id, v_job.reference, v_live;
end;
$$;

create function public.shop_takes_online_payment(p_partner_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.partner_payment_settings s
      join public.partners p on p.id = s.partner_id
     where s.partner_id = p_partner_id and s.mobilepay_enabled and s.mobilepay_msn is not null and p.status = 'approved');
$$;
revoke execute on function public.shop_takes_online_payment(uuid) from public;
grant execute on function public.shop_takes_online_payment(uuid) to anon, authenticated, service_role;
