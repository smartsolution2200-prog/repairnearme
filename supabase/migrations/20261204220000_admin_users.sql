-- =============================================================================
-- RepairNearMe: admin user accounts and manual email confirmation
--
-- Supabase's built-in email service sends very few emails, so a confirmation
-- email can fail to arrive. Admins can see accounts and confirm an email by
-- hand after checking who the person is.
-- * public.admin_list_users(): accounts with email, name, sign-up time and
--   whether the email is confirmed. Admins only.
-- * public.admin_confirm_email(): marks one account's email as confirmed.
--   Admins only; written to the audit log. Does nothing to an account that is
--   already confirmed.
-- Both run as security definer because auth.users is not readable by app
-- users; each checks private.is_admin() first. No service-role key is used.
-- =============================================================================

create function public.admin_list_users(p_search text default null, p_unconfirmed_only boolean default false)
returns table (
  user_id            uuid,
  email              text,
  full_name          text,
  created_at         timestamptz,
  email_confirmed_at timestamptz,
  last_sign_in_at    timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_search text := nullif(trim(coalesce(p_search, '')), '');
begin
  if not private.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  return query
    select u.id, u.email::text, pr.full_name, u.created_at, u.email_confirmed_at, u.last_sign_in_at
    from auth.users u
    left join public.profiles pr on pr.id = u.id
    where (v_search is null
           or u.email ilike '%' || replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%'
           or pr.full_name ilike '%' || replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%')
      and (not coalesce(p_unconfirmed_only, false) or u.email_confirmed_at is null)
      and u.deleted_at is null
    order by (u.email_confirmed_at is null) desc, u.created_at desc
    limit 200;
end;
$$;

create function public.admin_confirm_email(p_user_id uuid)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_at timestamptz;
begin
  if not private.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  update auth.users
     set email_confirmed_at = now()
   where id = p_user_id and email_confirmed_at is null and deleted_at is null
  returning email_confirmed_at into v_at;
  if v_at is null then
    select email_confirmed_at into v_at from auth.users where id = p_user_id and deleted_at is null;
    if v_at is null then
      raise exception 'user not found' using errcode = 'P0002';
    end if;
    return v_at;
  end if;
  perform private.write_audit_log('user.email_confirmed_by_admin', 'user', p_user_id::text, '{}'::jsonb);
  return v_at;
end;
$$;

revoke execute on function public.admin_list_users(text, boolean) from public, anon;
revoke execute on function public.admin_confirm_email(uuid) from public, anon;
grant execute on function public.admin_list_users(text, boolean) to authenticated;
grant execute on function public.admin_confirm_email(uuid) to authenticated;
