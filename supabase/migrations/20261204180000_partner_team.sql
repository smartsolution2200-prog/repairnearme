-- =============================================================================
-- RepairNearMe: partner team members (Phase 2, step 4)
--
-- * partner_invites: an owner invites a person by email as manager or
--   technician. The person accepts after signing in with that email
--   (accept_partner_invite). No email is sent yet (no email provider), so the
--   owner tells the person to sign up; the invite waits on their partner page.
-- * Owners can no longer add arbitrary users to their team directly: members
--   join only by accepting an invite (or via an admin).
-- * Guard: a partner always keeps at least one active owner, and a member row
--   cannot be moved to another user or partner.
-- * partner_team(): names and emails of a partner's members, for members only.
-- =============================================================================

create table public.partner_invites (
  id          uuid primary key default gen_random_uuid(),
  partner_id  uuid not null references public.partners (id) on delete cascade,
  email       text not null check (char_length(email) <= 254 and email = lower(email)
                and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  role        public.partner_member_role not null check (role in ('manager', 'technician')),
  invited_by  uuid references auth.users (id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now(),
  accepted_at timestamptz,
  accepted_by uuid references auth.users (id) on delete set null,
  revoked_at  timestamptz
);
create index partner_invites_partner_id_idx on public.partner_invites (partner_id);
create index partner_invites_email_idx on public.partner_invites (email);
-- One open invite per partner and email.
create unique index partner_invites_one_open on public.partner_invites (partner_id, email)
  where accepted_at is null and revoked_at is null;

alter table public.partner_invites enable row level security;

create policy partner_invites_select_owner on public.partner_invites
  for select to authenticated
  using (private.is_partner_member(partner_id, array['owner']::public.partner_member_role[]) or (select private.is_admin()));
create policy partner_invites_insert_owner on public.partner_invites
  for insert to authenticated
  with check (
    (private.is_partner_member(partner_id, array['owner']::public.partner_member_role[]) or (select private.is_admin()))
    and accepted_at is null and accepted_by is null and revoked_at is null
  );
-- Owners may only revoke (set revoked_at) an open invite.
create policy partner_invites_update_owner on public.partner_invites
  for update to authenticated
  using (
    (private.is_partner_member(partner_id, array['owner']::public.partner_member_role[]) or (select private.is_admin()))
    and accepted_at is null
  )
  with check (
    (private.is_partner_member(partner_id, array['owner']::public.partner_member_role[]) or (select private.is_admin()))
    and accepted_at is null
  );

revoke all on public.partner_invites from anon;

-- Owners keep the invite fields fixed; only revoked_at may change.
create function private.partner_invites_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated') then
    if new.partner_id is distinct from old.partner_id or new.email is distinct from old.email
       or new.role is distinct from old.role or new.invited_by is distinct from old.invited_by
       or new.created_at is distinct from old.created_at
       or new.accepted_at is distinct from old.accepted_at or new.accepted_by is distinct from old.accepted_by then
      raise exception 'an invite can only be revoked' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
create trigger partner_invites_guard
  before update on public.partner_invites
  for each row execute function private.partner_invites_guard();

-- Members join only through an accepted invite (or an admin).
drop policy partner_employees_owner_insert on public.partner_employees;
create policy partner_employees_admin_insert on public.partner_employees
  for insert to authenticated
  with check ((select private.is_admin()));

-- A partner always keeps an active owner; rows stay with their user/partner.
create function private.partner_employees_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and (new.user_id is distinct from old.user_id or new.partner_id is distinct from old.partner_id) then
    raise exception 'a team member cannot be moved' using errcode = '42501';
  end if;
  if old.role = 'owner' and old.active
     and (tg_op = 'DELETE' or new.role <> 'owner' or not new.active)
     and exists (select 1 from public.partners p where p.id = old.partner_id)
     and not exists (
       select 1 from public.partner_employees pe
       where pe.partner_id = old.partner_id and pe.id <> old.id and pe.role = 'owner' and pe.active
     ) then
    raise exception 'a partner must keep at least one active owner'
      using errcode = 'P0001', hint = 'last_owner';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
create trigger partner_employees_guard
  before update or delete on public.partner_employees
  for each row execute function private.partner_employees_guard();

-- Accept an invite sent to the signed-in user's email address.
create function public.accept_partner_invite(p_invite_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_email text;
  v_invite public.partner_invites;
begin
  if v_uid is null then
    raise exception 'sign in to accept' using errcode = '42501';
  end if;
  select lower(email) into v_email from auth.users where id = v_uid;
  select * into v_invite from public.partner_invites
    where id = p_invite_id and accepted_at is null and revoked_at is null
    for update;
  if v_invite.id is null or v_invite.email <> v_email then
    raise exception 'invite not found' using errcode = 'P0002';
  end if;

  insert into public.partner_employees (partner_id, user_id, role, active)
  values (v_invite.partner_id, v_uid, v_invite.role, true)
  on conflict (partner_id, user_id) do update
    set role = case when public.partner_employees.role = 'owner' then 'owner'::public.partner_member_role
                    else excluded.role end,
        active = true;

  update public.partner_invites set accepted_at = now(), accepted_by = v_uid where id = v_invite.id;
  perform private.write_audit_log('partner.invite_accepted', 'partner', v_invite.partner_id::text,
    jsonb_build_object('role', v_invite.role));
  return v_invite.partner_id;
end;
$$;

-- Open invites for the signed-in user's email, with the partner's name.
create function public.my_partner_invites()
returns table (invite_id uuid, partner_name text, role public.partner_member_role, created_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select i.id, p.display_name, i.role, i.created_at
  from public.partner_invites i
  join public.partners p on p.id = i.partner_id
  where i.accepted_at is null and i.revoked_at is null
    and i.email = (select lower(u.email) from auth.users u where u.id = (select auth.uid()))
  order by i.created_at;
$$;

-- The team of a partner, for its members (and admins).
create function public.partner_team(p_partner_id uuid)
returns table (member_id uuid, user_id uuid, full_name text, email text, role public.partner_member_role,
               active boolean, joined_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select pe.id, pe.user_id, pr.full_name, u.email::text, pe.role, pe.active, pe.created_at
  from public.partner_employees pe
  join auth.users u on u.id = pe.user_id
  left join public.profiles pr on pr.id = pe.user_id
  where pe.partner_id = p_partner_id
    and (private.is_partner_member(p_partner_id) or private.is_admin())
  order by pe.active desc, pe.role, pe.created_at;
$$;

revoke execute on function public.accept_partner_invite(uuid) from public, anon;
revoke execute on function public.my_partner_invites() from public, anon;
revoke execute on function public.partner_team(uuid) from public, anon;
grant execute on function public.accept_partner_invite(uuid) to authenticated;
grant execute on function public.my_partner_invites() to authenticated;
grant execute on function public.partner_team(uuid) to authenticated;
