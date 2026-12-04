-- =============================================================================
-- Saved addresses (spec 2.A customer dashboard "Addresses").
--
-- The addresses table and its RLS (owner only, admins read) exist since the
-- core schema. This adds:
-- * no visitor access at all (RLS already returned nothing);
-- * set_default_address(): makes one of the user's addresses the default and
--   clears the old one, in one call (the table allows one default per user).
-- =============================================================================

revoke all on public.addresses from anon;

create function public.set_default_address(p_address_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null or not exists (
    select 1 from public.addresses a where a.id = p_address_id and a.user_id = v_uid
  ) then
    raise exception 'address not found' using errcode = 'P0002';
  end if;
  update public.addresses set is_default = false
   where user_id = v_uid and is_default and id <> p_address_id;
  update public.addresses set is_default = true
   where id = p_address_id and user_id = v_uid;
end;
$$;

revoke execute on function public.set_default_address(uuid) from public, anon;
grant execute on function public.set_default_address(uuid) to authenticated;
