-- =============================================================================
-- Reviews and ratings (spec: customers rate the provider after a repair).
--
-- * One review per completed booking, written by that booking's customer:
--   1 to 5 stars and an optional comment. It cannot be changed afterwards.
-- * Public: approved shops' visible reviews (stars, comment, date; no names)
--   and a rating summary, through partner_reviews_public() and
--   partner_rating_summary(). The table itself is not public.
-- * Admins can hide a review (and show it again); hidden reviews leave the
--   public pages and the summary. Everything is audit-logged.
-- =============================================================================

create table public.partner_reviews (
  id          bigint generated always as identity primary key,
  job_id      uuid not null unique references public.repair_jobs (id) on delete cascade,
  partner_id  uuid not null references public.partners (id) on delete cascade,
  customer_id uuid references auth.users (id) on delete set null,
  rating      smallint not null check (rating between 1 and 5),
  comment     text check (char_length(comment) <= 1000),
  hidden      boolean not null default false,
  created_at  timestamptz not null default now()
);
create index partner_reviews_partner_idx on public.partner_reviews (partner_id, created_at desc);

alter table public.partner_reviews enable row level security;

create policy partner_reviews_select on public.partner_reviews
  for select to authenticated
  using (
    customer_id = (select auth.uid())
    or private.is_partner_member(partner_id)
    or (select private.is_admin())
  );

revoke all on public.partner_reviews from anon;
revoke insert, update, delete on public.partner_reviews from authenticated;

create function public.submit_partner_review(p_job_id uuid, p_rating integer, p_comment text default null)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_job public.repair_jobs;
  v_id bigint;
begin
  select * into v_job from public.repair_jobs where id = p_job_id;
  if v_job.id is null or v_uid is null or v_job.customer_id is distinct from v_uid then
    raise exception 'job not found' using errcode = 'P0002';
  end if;
  if v_job.status <> 'completed' then
    raise exception 'reviews are for completed repairs' using errcode = '22023', hint = 'not_completed';
  end if;
  if p_rating is null or p_rating < 1 or p_rating > 5 then
    raise exception 'rating must be 1 to 5' using errcode = '22023', hint = 'rating';
  end if;
  if exists (select 1 from public.partner_reviews where job_id = p_job_id) then
    raise exception 'already reviewed' using errcode = '23505', hint = 'exists';
  end if;

  insert into public.partner_reviews (job_id, partner_id, customer_id, rating, comment)
  values (p_job_id, v_job.partner_id, v_uid, p_rating, nullif(left(trim(coalesce(p_comment, '')), 1000), ''))
  returning id into v_id;
  perform private.write_audit_log('partner.review_created', 'partner', v_job.partner_id::text,
    jsonb_build_object('review_id', v_id, 'job_id', p_job_id, 'rating', p_rating));
  return v_id;
end;
$$;

create function public.set_partner_review_hidden(p_review_id bigint, p_hidden boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_partner uuid;
begin
  if not private.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  update public.partner_reviews set hidden = coalesce(p_hidden, false)
   where id = p_review_id returning partner_id into v_partner;
  if v_partner is null then
    raise exception 'review not found' using errcode = 'P0002';
  end if;
  perform private.write_audit_log(case when p_hidden then 'partner.review_hidden' else 'partner.review_shown' end,
    'partner', v_partner::text, jsonb_build_object('review_id', p_review_id));
end;
$$;

-- Visible reviews of an approved shop, newest first. No customer names.
create function public.partner_reviews_public(p_partner_id uuid, p_limit integer default 20)
returns table (rating smallint, comment text, created_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select r.rating, r.comment, r.created_at
  from public.partner_reviews r
  join public.partners p on p.id = r.partner_id and p.status = 'approved'
  where r.partner_id = p_partner_id and not r.hidden
  order by r.created_at desc
  limit least(greatest(coalesce(p_limit, 20), 1), 100);
$$;

-- Average stars and count of visible reviews for approved shops.
create function public.partner_rating_summary(p_partner_ids uuid[])
returns table (partner_id uuid, average numeric, review_count integer)
language sql
stable
security definer
set search_path = ''
as $$
  select r.partner_id, round(avg(r.rating)::numeric, 1), count(*)::int
  from public.partner_reviews r
  join public.partners p on p.id = r.partner_id and p.status = 'approved'
  where r.partner_id = any (p_partner_ids) and not r.hidden
  group by r.partner_id;
$$;

revoke execute on function public.submit_partner_review(uuid, integer, text) from public, anon;
revoke execute on function public.set_partner_review_hidden(bigint, boolean) from public, anon;
grant execute on function public.submit_partner_review(uuid, integer, text) to authenticated;
grant execute on function public.set_partner_review_hidden(bigint, boolean) to authenticated;
grant execute on function public.partner_reviews_public(uuid, integer) to anon, authenticated;
grant execute on function public.partner_rating_summary(uuid[]) to anon, authenticated;
