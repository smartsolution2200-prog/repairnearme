-- Parts shop: returns (owner 2026-12-16: "return part, return process etc").
--
-- * The customer asks to return parts of an order that has been shipped, or
--   completed (picked up / delivered) within the return window. The window is
--   a shop setting (return_days, default 14: the Danish right of withdrawal
--   for private buyers). Business buyers may ask too; the admin decides.
-- * Reason: wrong part, faulty, or changed my mind; a comment and up to three
--   photos (private bucket parts-returns, path returns/<return id>/<name>).
-- * Admin approves or rejects (with a note), marks the part received and sets
--   the refund (prefilled with the items' price, plus shipping when the part
--   was wrong or faulty). The refund goes back over MobilePay on the order's
--   captured payment; the return is only marked refunded once MobilePay's own
--   figures show the money went back (never assumed). Then it gets a credit
--   note number of its own (private.parts_credit_no_seq).
-- * E-mails (request received, decision, refund) are each handed out once by
--   parts_return_mail_claim, like the order e-mails.
-- * Returning the part to MobileSentrix is manual; admin ticks it off.

alter table public.parts_shop_settings
  add column if not exists return_days integer not null default 14 check (return_days between 0 and 365);

create sequence public.parts_return_seq start 100001;
create sequence private.parts_credit_no_seq start 1;

create table public.parts_returns (
  id               uuid primary key default gen_random_uuid(),
  reference        text not null unique default ('RNM-R' || nextval('public.parts_return_seq')),
  order_id         uuid not null references public.parts_orders (id) on delete restrict,
  customer_id      uuid not null references auth.users (id) on delete restrict,
  status           text not null default 'requested'
                   check (status in ('requested', 'approved', 'rejected', 'received', 'refunded', 'closed')),
  reason           text not null check (reason in ('wrong', 'faulty', 'changed_mind')),
  comment          text check (char_length(comment) <= 1000),
  photo_paths      text[] not null default '{}' check (cardinality(photo_paths) <= 3),
  business         boolean not null default false,
  admin_note       text check (char_length(admin_note) <= 1000),
  refund_ore       integer check (refund_ore between 0 and 100000000),
  refund_shipping  boolean not null default false,
  refund_error     text check (char_length(refund_error) <= 300),
  credit_no        bigint unique,
  supplier_returned boolean not null default false,
  created_at       timestamptz not null default now(),
  decided_at       timestamptz,
  received_at      timestamptz,
  refunded_at      timestamptz,
  supplier_returned_at timestamptz,
  request_mail_at  timestamptz,
  decision_mail_at timestamptz,
  refund_mail_at   timestamptz,
  updated_at       timestamptz not null default now()
);
create index parts_returns_order_idx on public.parts_returns (order_id);
create index parts_returns_customer_idx on public.parts_returns (customer_id, created_at desc);
create index parts_returns_open_idx on public.parts_returns (status, created_at desc);

create table public.parts_return_items (
  return_id uuid not null references public.parts_returns (id) on delete cascade,
  line      integer not null,
  quantity  integer not null check (quantity between 1 and 20),
  primary key (return_id, line)
);

alter table public.parts_returns enable row level security;
alter table public.parts_return_items enable row level security;
revoke all on public.parts_returns, public.parts_return_items from anon, authenticated;
grant select on public.parts_returns, public.parts_return_items to authenticated;
grant all on public.parts_returns, public.parts_return_items to service_role;

create policy parts_returns_select on public.parts_returns for select to authenticated
  using (customer_id = (select auth.uid()) or (select private.is_admin()));
create policy parts_return_items_select on public.parts_return_items for select to authenticated
  using (exists (select 1 from public.parts_returns r where r.id = return_id
                  and (r.customer_id = (select auth.uid()) or (select private.is_admin()))));

-- Photos -------------------------------------------------------------------
create function private.return_of_photo_path(p_name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case when p_name ~ '^returns/[0-9a-f-]{36}/[a-z0-9-]+\.(jpg|png|webp)$' then substring(p_name from 9 for 36)::uuid end;
$$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('parts-returns', 'parts-returns', false, 10485760, array['image/jpeg', 'image/png', 'image/webp']);

create policy parts_returns_photos_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'parts-returns' and exists (
    select 1 from public.parts_returns r
     where r.id = private.return_of_photo_path(name) and r.customer_id = (select auth.uid()) and r.status = 'requested'));
create policy parts_returns_photos_select on storage.objects
  for select to authenticated
  using (bucket_id = 'parts-returns' and exists (
    select 1 from public.parts_returns r
     where r.id = private.return_of_photo_path(name) and (r.customer_id = (select auth.uid()) or (select private.is_admin()))));

-- What the customer may still return: ordered minus asked for in returns that were not rejected.
create function public.parts_returnable(p_order uuid)
returns table (line integer, name text, sku text, ordered integer, returnable integer, unit_price_ore integer, window_open boolean, until timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select i.line, i.name, i.sku, i.quantity,
         greatest(i.quantity - coalesce((select sum(ri.quantity) from public.parts_return_items ri
                                           join public.parts_returns r on r.id = ri.return_id
                                          where r.order_id = o.id and ri.line = i.line and r.status <> 'rejected'), 0), 0)::integer,
         i.unit_price_ore,
         o.status = 'shipped' or (o.status = 'completed' and o.completed_at + make_interval(days => s.return_days) > now()),
         case when o.status = 'completed' then o.completed_at + make_interval(days => s.return_days) end
    from public.parts_orders o
    join public.parts_order_items i on i.order_id = o.id
    cross join public.parts_shop_settings s
   where o.id = p_order and s.id
     and (o.customer_id = (select auth.uid()) or private.is_admin())
   order by i.line;
$$;
revoke execute on function public.parts_returnable(uuid) from public, anon;
grant execute on function public.parts_returnable(uuid) to authenticated, service_role;

-- Customer: ask to return items ([{"line":1,"qty":1}, ...]).
create function public.parts_request_return(p_order uuid, p_items jsonb, p_reason text, p_comment text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.parts_orders;
  v_uid uuid := (select auth.uid());
  v_id uuid;
  r record;
  v_left integer;
  v_open boolean;
begin
  select * into o from public.parts_orders where id = p_order for update;
  if o.id is null or o.customer_id is distinct from v_uid then
    raise exception 'order not found' using errcode = 'P0002';
  end if;
  if p_reason not in ('wrong', 'faulty', 'changed_mind') then
    raise exception 'bad reason' using errcode = '22023';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 30 then
    raise exception 'bad items' using errcode = '22023';
  end if;
  select bool_or(x.window_open) into v_open from public.parts_returnable(p_order) x;
  if not coalesce(v_open, false) then
    raise exception 'return window closed' using errcode = 'P0001', hint = 'window';
  end if;
  insert into public.parts_returns (order_id, customer_id, reason, comment, business)
  values (o.id, v_uid, p_reason, nullif(left(trim(p_comment), 1000), ''),
          o.buyer_cvr is not null or o.reverse_charge)
  returning id into v_id;
  for r in
    select (e ->> 'line')::integer as line, sum((e ->> 'qty')::integer)::integer as qty
      from jsonb_array_elements(p_items) e group by 1
  loop
    if r.qty is null or r.qty < 1 then
      continue;
    end if;
    select x.returnable into v_left from public.parts_returnable(p_order) x where x.line = r.line;
    if v_left is null or r.qty > v_left then
      raise exception 'too many' using errcode = '22023', hint = 'qty';
    end if;
    insert into public.parts_return_items (return_id, line, quantity) values (v_id, r.line, r.qty);
  end loop;
  if not exists (select 1 from public.parts_return_items where return_id = v_id) then
    raise exception 'nothing to return' using errcode = '22023', hint = 'qty';
  end if;
  perform private.write_audit_log('parts_return.requested', 'parts_return', v_id::text, jsonb_build_object('order', o.reference, 'reason', p_reason));
  return v_id;
end;
$$;
revoke execute on function public.parts_request_return(uuid, jsonb, text, text) from public, anon;
grant execute on function public.parts_request_return(uuid, jsonb, text, text) to authenticated;

create function public.set_parts_return_photos(p_return uuid, p_paths text[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_path text;
begin
  if not exists (select 1 from public.parts_returns
                  where id = p_return and customer_id = (select auth.uid()) and status = 'requested') then
    raise exception 'return not found' using errcode = 'P0002';
  end if;
  if cardinality(coalesce(p_paths, '{}')) > 3 then
    raise exception 'at most 3 photos' using errcode = '22023';
  end if;
  foreach v_path in array coalesce(p_paths, '{}') loop
    if private.return_of_photo_path(v_path) is distinct from p_return then
      raise exception 'bad photo path' using errcode = '22023';
    end if;
  end loop;
  update public.parts_returns set photo_paths = coalesce(p_paths, '{}'), updated_at = now() where id = p_return;
end;
$$;
revoke execute on function public.set_parts_return_photos(uuid, text[]) from public, anon;
grant execute on function public.set_parts_return_photos(uuid, text[]) to authenticated;

-- Admin ----------------------------------------------------------------------

-- Suggested refund: the items' price as paid, plus shipping for a wrong or faulty part.
create function public.parts_return_suggested_ore(p_return uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select (coalesce(sum(i.unit_price_ore * ri.quantity), 0)
          + case when r.reason in ('wrong', 'faulty') then max(o.shipping_ore) else 0 end)::integer
    from public.parts_returns r
    join public.parts_orders o on o.id = r.order_id
    left join public.parts_return_items ri on ri.return_id = r.id
    left join public.parts_order_items i on i.order_id = r.order_id and i.line = ri.line
   where r.id = p_return and private.is_admin()
   group by r.id, r.reason;
$$;
revoke execute on function public.parts_return_suggested_ore(uuid) from public, anon;
grant execute on function public.parts_return_suggested_ore(uuid) to authenticated;

-- Approve / reject (requested), received with the refund (approved), close without refund (received).
create function public.admin_parts_return_update(p_return uuid, p_action text, p_note text default null,
                                                 p_refund_ore integer default null, p_refund_shipping boolean default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.parts_returns;
  v_max integer;
begin
  if not private.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into r from public.parts_returns where id = p_return for update;
  if r.id is null then
    raise exception 'return not found' using errcode = 'P0002';
  end if;
  if p_action in ('approve', 'reject') and r.status = 'requested' then
    update public.parts_returns
       set status = case when p_action = 'approve' then 'approved' else 'rejected' end,
           admin_note = coalesce(nullif(left(trim(p_note), 1000), ''), admin_note), decided_at = now(), updated_at = now()
     where id = p_return;
  elsif p_action = 'received' and r.status = 'approved' then
    -- At most what was paid for the order, minus what other returns got back.
    select o.total_ore - coalesce((select sum(x.refund_ore) from public.parts_returns x
                                   where x.order_id = o.id and x.id <> r.id and x.status = 'refunded'), 0)
      into v_max from public.parts_orders o where o.id = r.order_id;
    if p_refund_ore is null or p_refund_ore < 1 or p_refund_ore > v_max then
      raise exception 'bad refund amount' using errcode = '22023', hint = 'amount';
    end if;
    update public.parts_returns
       set status = 'received', received_at = now(), refund_ore = p_refund_ore, refund_shipping = coalesce(p_refund_shipping, false),
           admin_note = coalesce(nullif(left(trim(p_note), 1000), ''), admin_note), refund_error = null, updated_at = now()
     where id = p_return;
  elsif p_action = 'close' and r.status in ('approved', 'received') then
    update public.parts_returns
       set status = 'closed', admin_note = coalesce(nullif(left(trim(p_note), 1000), ''), admin_note), updated_at = now()
     where id = p_return;
  elsif p_action in ('supplier_done', 'supplier_undo') then
    update public.parts_returns
       set supplier_returned = p_action = 'supplier_done',
           supplier_returned_at = case when p_action = 'supplier_done' then now() end, updated_at = now()
     where id = p_return;
  else
    raise exception 'not allowed now' using errcode = 'P0001', hint = 'state';
  end if;
  perform private.write_audit_log('parts_return.' || p_action, 'parts_return', p_return::text,
    jsonb_build_object('refund_ore', p_refund_ore, 'refund_shipping', p_refund_shipping));
end;
$$;
revoke execute on function public.admin_parts_return_update(uuid, text, text, integer, boolean) from public, anon;
grant execute on function public.admin_parts_return_update(uuid, text, text, integer, boolean) to authenticated;

-- Admin: what to refund, on which payment (the website then asks MobilePay).
create function public.admin_parts_return_refund_quote(p_return uuid)
returns table (refund_ore integer, payment_reference text, return_reference text, room_ore integer)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query
  select r.refund_ore, p.reference, r.reference, (p.captured_ore - p.refunded_ore)::integer
    from public.parts_returns r
    join public.parts_order_payments p on p.order_id = r.order_id and p.state in ('captured', 'refunded')
   where r.id = p_return and r.status = 'received'
   order by p.created_at desc limit 1;
end;
$$;
revoke execute on function public.admin_parts_return_refund_quote(uuid) from public, anon;
grant execute on function public.admin_parts_return_refund_quote(uuid) to authenticated;

-- Website (service role), after asking MobilePay and reading the payment back:
-- marks the return refunded only when MobilePay's refunded total covers it.
create function public.parts_return_record_refund(p_return uuid, p_error text default null)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.parts_returns;
  v_refunded integer;
  v_others integer;
begin
  select * into r from public.parts_returns where id = p_return for update;
  if r.id is null or r.status <> 'received' then
    return r.credit_no;
  end if;
  if p_error is not null then
    update public.parts_returns set refund_error = left(p_error, 300), updated_at = now() where id = p_return;
    return null;
  end if;
  select coalesce(sum(p.refunded_ore), 0) into v_refunded from public.parts_order_payments p where p.order_id = r.order_id;
  select coalesce(sum(x.refund_ore), 0) into v_others from public.parts_returns x
   where x.order_id = r.order_id and x.id <> r.id and x.status = 'refunded';
  if v_refunded < v_others + r.refund_ore then
    update public.parts_returns set refund_error = 'MobilePay has not confirmed the refund yet', updated_at = now() where id = p_return;
    return null;
  end if;
  update public.parts_returns
     set status = 'refunded', refunded_at = now(), refund_error = null,
         credit_no = nextval('private.parts_credit_no_seq'), updated_at = now()
   where id = p_return
  returning credit_no into r.credit_no;
  perform private.write_audit_log('parts_return.refunded', 'parts_return', p_return::text,
    jsonb_build_object('refund_ore', r.refund_ore, 'credit_no', r.credit_no));
  return r.credit_no;
end;
$$;
revoke execute on function public.parts_return_record_refund(uuid, text) from public, anon, authenticated;
grant execute on function public.parts_return_record_refund(uuid, text) to service_role;

-- E-mails: request (received), decision (approved/rejected), refund (with credit note). Each once.
create function public.parts_return_mail_claim(p_return uuid, p_kind text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.parts_returns;
begin
  select * into r from public.parts_returns where id = p_return for update;
  if r.id is null then
    return false;
  end if;
  if p_kind = 'request' and r.request_mail_at is null then
    update public.parts_returns set request_mail_at = now() where id = p_return;
  elsif p_kind = 'decision' and r.decision_mail_at is null and r.status in ('approved', 'rejected', 'received', 'refunded', 'closed') and r.decided_at is not null then
    update public.parts_returns set decision_mail_at = now() where id = p_return;
  elsif p_kind = 'refund' and r.refund_mail_at is null and r.status = 'refunded' then
    update public.parts_returns set refund_mail_at = now() where id = p_return;
  else
    return false;
  end if;
  return true;
end;
$$;
create function public.parts_return_mail_unclaim(p_return uuid, p_kind text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.parts_returns
     set request_mail_at = case when p_kind = 'request' then null else request_mail_at end,
         decision_mail_at = case when p_kind = 'decision' then null else decision_mail_at end,
         refund_mail_at = case when p_kind = 'refund' then null else refund_mail_at end
   where id = p_return;
$$;
revoke execute on function public.parts_return_mail_claim(uuid, text) from public, anon, authenticated;
revoke execute on function public.parts_return_mail_unclaim(uuid, text) from public, anon, authenticated;
grant execute on function public.parts_return_mail_claim(uuid, text) to service_role;
grant execute on function public.parts_return_mail_unclaim(uuid, text) to service_role;

-- The return window is a shop setting.
create function public.admin_save_parts_return_days(p_days integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.parts_shop_settings set return_days = p_days, updated_by = (select auth.uid()), updated_at = now() where id;
  perform private.write_audit_log('parts_shop.return_days', 'parts_shop', 'settings', jsonb_build_object('return_days', p_days));
end;
$$;
revoke execute on function public.admin_save_parts_return_days(integer) from public, anon;
grant execute on function public.admin_save_parts_return_days(integer) to authenticated;
