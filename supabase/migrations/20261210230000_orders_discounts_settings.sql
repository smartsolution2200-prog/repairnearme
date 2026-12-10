-- Orders (several repairs checked out together, one order number, pay at
-- the shop), admin discount codes and admin-editable site settings/content.

-- Discount codes --------------------------------------------------------
create table public.discount_codes (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique check (code ~ '^[A-Z0-9-]{3,30}$'),
  percent_bp  integer not null check (percent_bp between 1 and 10000),
  valid_until date,
  max_uses    integer check (max_uses > 0),
  uses        integer not null default 0,
  active      boolean not null default true,
  note        text check (char_length(note) <= 200),
  created_at  timestamptz not null default now()
);
alter table public.discount_codes enable row level security;
create policy discount_codes_select on public.discount_codes
  for select to authenticated using ((select private.is_admin()));
revoke all on public.discount_codes from anon;
revoke insert, update, delete on public.discount_codes from authenticated;

create function public.admin_save_discount(p_id uuid, p_code text, p_percent_bp integer, p_valid_until date,
                                           p_max_uses integer, p_active boolean, p_note text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare v_id uuid;
begin
  if not private.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_id is null then
    insert into public.discount_codes (code, percent_bp, valid_until, max_uses, active, note)
    values (upper(trim(p_code)), p_percent_bp, p_valid_until, p_max_uses, coalesce(p_active, true), nullif(trim(p_note), ''))
    returning id into v_id;
  else
    update public.discount_codes
       set code = upper(trim(p_code)), percent_bp = p_percent_bp, valid_until = p_valid_until,
           max_uses = p_max_uses, active = coalesce(p_active, active), note = nullif(trim(p_note), '')
     where id = p_id
    returning id into v_id;
  end if;
  perform private.write_audit_log('discount_code.saved', 'discount_code', v_id::text,
    jsonb_build_object('code', upper(trim(p_code)), 'percent_bp', p_percent_bp, 'active', p_active));
  return v_id;
end;
$$;

-- Orders ----------------------------------------------------------------
create sequence public.repair_order_seq start 100001;
create table public.repair_orders (
  id                  uuid primary key default gen_random_uuid(),
  order_number        text not null unique default ('RNM-O' || nextval('public.repair_order_seq')),
  customer_id         uuid not null references auth.users (id) on delete restrict,
  payment_method      text not null default 'pay_at_shop' check (payment_method in ('pay_at_shop')),
  discount_code       text,
  discount_percent_bp integer check (discount_percent_bp between 1 and 10000),
  created_at          timestamptz not null default now()
);
alter table public.repair_jobs add column order_id uuid references public.repair_orders (id) on delete set null;
create index repair_jobs_order_idx on public.repair_jobs (order_id) where order_id is not null;

alter table public.repair_orders enable row level security;
create policy repair_orders_select on public.repair_orders
  for select to authenticated
  using (customer_id = (select auth.uid()) or (select private.is_admin())
         or exists (select 1 from public.repair_jobs j where j.order_id = id and private.is_partner_member(j.partner_id)));
revoke all on public.repair_orders from anon;
revoke insert, update, delete on public.repair_orders from authenticated;

-- Creates an order for the signed-in customer, with an optional discount code.
create function public.create_repair_order(p_discount_code text default null)
returns table (order_id uuid, order_number text, discount_percent_bp integer)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid uuid := (select auth.uid());
  v_code public.discount_codes;
  v_order public.repair_orders;
begin
  if v_uid is null then
    raise exception 'sign in' using errcode = '42501';
  end if;
  if nullif(trim(coalesce(p_discount_code, '')), '') is not null then
    select * into v_code from public.discount_codes
     where code = upper(trim(p_discount_code)) and active
       and (valid_until is null or valid_until >= (now() at time zone 'Europe/Copenhagen')::date)
       and (max_uses is null or uses < max_uses)
     for update;
    if v_code.id is null then
      raise exception 'invalid discount code' using errcode = '22023';
    end if;
    update public.discount_codes set uses = uses + 1 where id = v_code.id;
  end if;
  insert into public.repair_orders (customer_id, discount_code, discount_percent_bp)
  values (v_uid, v_code.code, v_code.percent_bp)
  returning * into v_order;
  return query select v_order.id, v_order.order_number, v_order.discount_percent_bp;
end;
$$;

-- Puts one of the customer's own new jobs into one of their own orders.
create function public.attach_job_to_order(p_job_id uuid, p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.repair_orders o where o.id = p_order_id and o.customer_id = (select auth.uid())) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.repair_jobs set order_id = p_order_id
   where id = p_job_id and customer_id = (select auth.uid()) and order_id is null;
  if not found then
    raise exception 'not allowed' using errcode = '42501';
  end if;
end;
$$;

-- Site settings and website content --------------------------------------
create table public.site_settings (
  key        text primary key check (key in (
               'support_email', 'support_phone', 'bookings_paused',
               'announcement_da', 'announcement_en',
               'hero_title_da', 'hero_title_en', 'hero_subtitle_da', 'hero_subtitle_en')),
  value      text not null check (char_length(value) <= 500),
  updated_at timestamptz not null default now()
);
alter table public.site_settings enable row level security;
create policy site_settings_select on public.site_settings for select to anon, authenticated using (true);
revoke insert, update, delete on public.site_settings from anon, authenticated;

create function public.admin_save_setting(p_key text, p_value text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if nullif(trim(coalesce(p_value, '')), '') is null then
    delete from public.site_settings where key = p_key;
  else
    insert into public.site_settings (key, value, updated_at) values (p_key, trim(p_value), now())
    on conflict (key) do update set value = excluded.value, updated_at = now();
  end if;
  perform private.write_audit_log('site_setting.saved', 'site_setting', p_key, '{}'::jsonb);
end;
$$;

revoke execute on function public.admin_save_discount(uuid, text, integer, date, integer, boolean, text) from public, anon;
revoke execute on function public.create_repair_order(text) from public, anon;
revoke execute on function public.attach_job_to_order(uuid, uuid) from public, anon;
revoke execute on function public.admin_save_setting(text, text) from public, anon;
grant execute on function public.admin_save_discount(uuid, text, integer, date, integer, boolean, text) to authenticated;
grant execute on function public.create_repair_order(text) to authenticated;
grant execute on function public.attach_job_to_order(uuid, uuid) to authenticated;
grant execute on function public.admin_save_setting(text, text) to authenticated;
