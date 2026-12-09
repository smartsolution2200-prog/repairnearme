-- =============================================================================
-- RepairNearMe: SMS notices for bookings (spec section 12 "SMS notifications
-- through a configurable provider", customer and partner examples)
--
-- * claim_job_notification(): after a booking change, the server asks who
--   should get a text. It returns the phone number, language and the booking
--   facts the template needs, and records the notice as pending. Only people
--   involved in the booking (the customer, the shop's members, admins) can
--   ask, and the same notice is not sent twice within two minutes.
--   Customer events go to the booking's contact phone in the customer's
--   language; shop events go to the shop's phone in Danish.
-- * finish_job_notification(): records whether the provider took the text.
-- * notification_log: admins read it; the phone number is stored masked.
-- No text is sent from the database: the server sends it with the provider's
-- credentials, which live only in the hosting environment.
-- =============================================================================

create table public.notification_log (
  id          bigint generated always as identity primary key,
  job_id      uuid references public.repair_jobs (id) on delete cascade,
  event       text not null check (char_length(event) <= 40),
  channel     text not null default 'sms' check (channel in ('sms')),
  audience    text not null check (audience in ('customer', 'shop')),
  recipient   text check (char_length(recipient) <= 40),
  status      text not null default 'pending' check (status in ('pending', 'sent', 'failed', 'skipped')),
  provider_id text check (char_length(provider_id) <= 100),
  error       text check (char_length(error) <= 300),
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index notification_log_job_idx on public.notification_log (job_id, event, created_at desc);
create index notification_log_created_idx on public.notification_log (created_at desc);
create trigger notification_log_set_updated_at
  before update on public.notification_log
  for each row execute function private.set_updated_at();

alter table public.notification_log enable row level security;
create policy notification_log_select_admin on public.notification_log
  for select to authenticated using ((select private.is_admin()));
revoke all on public.notification_log from anon;
revoke insert, update, delete on public.notification_log from authenticated;

create function public.claim_job_notification(p_job_id uuid, p_event text)
returns table (notification_id bigint, phone text, locale text, reference text, shop_name text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  j public.repair_jobs;
  v_uid uuid := (select auth.uid());
  v_audience text;
  v_phone text;
  v_locale text := 'da';
  v_shop text;
  v_id bigint;
begin
  select * into j from public.repair_jobs where id = p_job_id;
  if j.id is null then
    raise exception 'unknown job' using errcode = 'P0002';
  end if;
  if not (j.customer_id = v_uid or private.is_partner_member(j.partner_id) or (select private.is_admin())) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  v_audience := case
    when p_event in ('new_job', 'quote_approved', 'quote_declined') then 'shop'
    when p_event = 'cancelled' then case when j.customer_id = v_uid then 'shop' else 'customer' end
    when p_event in ('accepted', 'rejected', 'technician_on_the_way', 'device_received', 'in_repair',
                     'quote_sent', 'repair_completed', 'ready_for_collection', 'out_for_delivery', 'completed') then 'customer'
  end;
  if v_audience is null then
    raise exception 'unknown event' using errcode = '22023';
  end if;
  -- Only the other side triggers a notice: a shop does not text itself, a customer does not text itself.
  if (v_audience = 'shop' and j.customer_id <> v_uid and not (select private.is_admin()))
     or (v_audience = 'customer' and j.customer_id = v_uid) then
    return;
  end if;
  if exists (select 1 from public.notification_log l
             where l.job_id = p_job_id and l.event = p_event and l.created_at > now() - interval '2 minutes') then
    return;
  end if;

  select p.display_name, case when v_audience = 'shop' then p.phone end into v_shop, v_phone
  from public.partners p where p.id = j.partner_id;
  if v_audience = 'customer' then
    v_phone := j.contact_phone;
    select coalesce(pr.preferred_locale, 'da') into v_locale from public.profiles pr where pr.id = j.customer_id;
    v_locale := coalesce(v_locale, 'da');
  end if;

  insert into public.notification_log (job_id, event, audience, recipient, status, created_by, error)
  values (p_job_id, p_event, v_audience,
          case when v_phone is null then null else '…' || right(regexp_replace(v_phone, '\D', '', 'g'), 4) end,
          case when v_phone is null then 'skipped' else 'pending' end,
          v_uid,
          case when v_phone is null then 'no phone number' end)
  returning id into v_id;
  if v_phone is null then
    return;
  end if;
  return query select v_id, v_phone, v_locale, j.reference, v_shop;
end;
$$;

create function public.finish_job_notification(p_notification_id bigint, p_status text, p_provider_id text, p_error text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_status not in ('sent', 'failed', 'skipped') then
    raise exception 'bad status' using errcode = '22023';
  end if;
  update public.notification_log
     set status = p_status, provider_id = left(p_provider_id, 100), error = left(p_error, 300)
   where id = p_notification_id and status = 'pending'
     and (created_by = (select auth.uid()) or (select private.is_admin()));
end;
$$;

revoke execute on function public.claim_job_notification(uuid, text) from public, anon;
revoke execute on function public.finish_job_notification(bigint, text, text, text) from public, anon;
grant execute on function public.claim_job_notification(uuid, text) to authenticated;
grant execute on function public.finish_job_notification(bigint, text, text, text) to authenticated;
