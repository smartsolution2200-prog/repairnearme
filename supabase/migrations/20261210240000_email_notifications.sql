-- Booking emails: the same events as the SMS notices, sent by the web server
-- over SMTP. claim_job_email() mirrors claim_job_notification() but returns
-- the recipient's email (shop: partners.email, customer: their login email).
alter table public.notification_log drop constraint notification_log_channel_check;
alter table public.notification_log add constraint notification_log_channel_check check (channel in ('sms', 'email'));

create function public.claim_job_email(p_job_id uuid, p_event text)
returns table (notification_id bigint, email text, locale text, reference text, shop_name text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  j public.repair_jobs;
  v_uid uuid := (select auth.uid());
  v_audience text;
  v_email text;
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
  if (v_audience = 'shop' and j.customer_id <> v_uid and not (select private.is_admin()))
     or (v_audience = 'customer' and j.customer_id = v_uid) then
    return;
  end if;
  if exists (select 1 from public.notification_log l
             where l.job_id = p_job_id and l.event = p_event and l.channel = 'email'
               and l.created_at > now() - interval '2 minutes') then
    return;
  end if;

  select p.display_name, case when v_audience = 'shop' then p.email end into v_shop, v_email
  from public.partners p where p.id = j.partner_id;
  if v_audience = 'customer' then
    select u.email into v_email from auth.users u where u.id = j.customer_id;
    select coalesce(pr.preferred_locale, 'da') into v_locale from public.profiles pr where pr.id = j.customer_id;
    v_locale := coalesce(v_locale, 'da');
  end if;
  v_email := nullif(trim(v_email), '');

  insert into public.notification_log (job_id, event, channel, audience, recipient, status, created_by, error)
  values (p_job_id, p_event, 'email', v_audience,
          case when v_email is null then null else left(left(v_email, 1) || '…' || substring(v_email from '@.*$'), 40) end,
          case when v_email is null then 'skipped' else 'pending' end,
          v_uid,
          case when v_email is null then 'no email address' end)
  returning id into v_id;
  if v_email is null then
    return;
  end if;
  return query select v_id, v_email, v_locale, j.reference, v_shop;
end;
$$;

revoke execute on function public.claim_job_email(uuid, text) from public, anon;
grant execute on function public.claim_job_email(uuid, text) to authenticated;
