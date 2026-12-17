-- Homepage "Customer reviews": the latest visible reviews (with a comment) of
-- approved shops, for everyone. Only real reviews from completed repairs
-- exist in partner_reviews (submit_partner_review), so nothing is invented.
-- No customer names or ids are returned.
create function public.partner_reviews_latest(p_limit integer default 6)
returns table (rating smallint, comment text, created_at timestamptz, shop_name text, shop_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select r.rating, r.comment, r.created_at, p.display_name, p.id
    from public.partner_reviews r
    join public.partners p on p.id = r.partner_id and p.status = 'approved'
   where not r.hidden and nullif(trim(r.comment), '') is not null
   order by r.created_at desc
   limit least(greatest(coalesce(p_limit, 6), 1), 12);
$$;
revoke execute on function public.partner_reviews_latest(integer) from public;
grant execute on function public.partner_reviews_latest(integer) to anon, authenticated, service_role;
