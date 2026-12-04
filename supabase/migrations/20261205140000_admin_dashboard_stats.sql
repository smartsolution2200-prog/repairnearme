-- =============================================================================
-- Admin dashboard numbers (spec section 16 "Admin analytics").
--
-- admin_dashboard_stats() returns one row of counts for admins only. It covers
-- what the platform records today: accounts, shops, bookings by outcome,
-- average agreed price, average time to completion and reviews. Money totals
-- (transaction value, commission, payouts, refunds) need the payment
-- integration and are shown as "not available yet" in the app.
-- =============================================================================

create function public.admin_dashboard_stats()
returns table (
  accounts                 integer,
  customers_with_bookings  integer,
  partners_approved        integer,
  partners_pending         integer,
  partners_active_30d      integer,
  jobs_total               integer,
  jobs_open                integer,
  jobs_awaiting_provider   integer,
  jobs_completed           integer,
  jobs_cancelled           integer,
  avg_completed_price_ore  integer,
  avg_completion_hours     numeric,
  reviews_total            integer,
  reviews_hidden           integer,
  avg_rating               numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  return query
  select
    (select count(*)::int from auth.users),
    (select count(distinct j.customer_id)::int from public.repair_jobs j),
    (select count(*)::int from public.partners p where p.status = 'approved'),
    (select count(*)::int from public.partners p where p.status = 'pending'),
    (select count(distinct j.partner_id)::int from public.repair_jobs j
       join public.partners p on p.id = j.partner_id and p.status = 'approved'
      where j.created_at >= now() - interval '30 days'),
    (select count(*)::int from public.repair_jobs),
    (select count(*)::int from public.repair_jobs j
      where j.status not in ('completed', 'cancelled', 'rejected')),
    (select count(*)::int from public.repair_jobs j where j.status in ('requested', 'rejected')),
    (select count(*)::int from public.repair_jobs j where j.status = 'completed'),
    (select count(*)::int from public.repair_jobs j where j.status = 'cancelled'),
    (select round(avg(coalesce(j.approved_price_ore, j.quoted_price_ore)))::int
       from public.repair_jobs j where j.status = 'completed'),
    (select round((avg(extract(epoch from (j.status_changed_at - j.created_at))) / 3600)::numeric, 1)
       from public.repair_jobs j where j.status = 'completed'),
    (select count(*)::int from public.partner_reviews),
    (select count(*)::int from public.partner_reviews r where r.hidden),
    (select round(avg(r.rating)::numeric, 1) from public.partner_reviews r where not r.hidden);
end;
$$;

revoke execute on function public.admin_dashboard_stats() from public, anon;
grant execute on function public.admin_dashboard_stats() to authenticated;
