-- =============================================================================
-- RepairNearMe: partner opening hours (Phase 2, step 2)
--
-- One row per partner and weekday (ISO: 1 = Monday ... 7 = Sunday). A day is
-- either closed or open from opens_at to closes_at (local Copenhagen time).
-- Saving always upserts all seven days, so no rows are ever deleted by the app.
-- Same access rules as partner_locations: members read, owners and managers
-- write, admins everything. Not public yet; public opening hours come with the
-- partner profile page.
-- =============================================================================

create table public.partner_opening_hours (
  partner_id uuid not null references public.partners (id) on delete cascade,
  weekday    smallint not null check (weekday between 1 and 7),
  closed     boolean not null default false,
  opens_at   time,
  closes_at  time,
  updated_at timestamptz not null default now(),
  primary key (partner_id, weekday),
  constraint partner_opening_hours_valid check (
    (closed and opens_at is null and closes_at is null)
    or (not closed and opens_at is not null and closes_at is not null and closes_at > opens_at)
  )
);

comment on table public.partner_opening_hours is
  'Weekly opening hours per partner. weekday: 1 = Monday ... 7 = Sunday (Europe/Copenhagen).';

create trigger partner_opening_hours_set_updated_at
  before update on public.partner_opening_hours
  for each row execute function private.set_updated_at();

alter table public.partner_opening_hours enable row level security;

create policy partner_opening_hours_select_member on public.partner_opening_hours
  for select to authenticated
  using (private.is_partner_member(partner_id) or (select private.is_admin()));
create policy partner_opening_hours_insert on public.partner_opening_hours
  for insert to authenticated
  with check (private.is_partner_member(partner_id, array['owner', 'manager']::public.partner_member_role[]) or (select private.is_admin()));
create policy partner_opening_hours_update on public.partner_opening_hours
  for update to authenticated
  using (private.is_partner_member(partner_id, array['owner', 'manager']::public.partner_member_role[]) or (select private.is_admin()))
  with check (private.is_partner_member(partner_id, array['owner', 'manager']::public.partner_member_role[]) or (select private.is_admin()));
create policy partner_opening_hours_delete on public.partner_opening_hours
  for delete to authenticated
  using (private.is_partner_member(partner_id, array['owner', 'manager']::public.partner_member_role[]) or (select private.is_admin()));

revoke all on public.partner_opening_hours from anon;
