-- =============================================================================
-- Admin audit log viewer (spec 2.C admin navigation "Audit Logs").
--
-- admin_audit_log() pages through audit_logs, newest first, for admins only,
-- with the actor's email (from auth.users, which the API cannot read).
-- Filters: action prefix (e.g. 'repair_job.'), entity type, entity id, and a
-- cursor (rows with an id below p_before). The log stays append-only.
-- =============================================================================

create function public.admin_audit_log(
  p_action      text default null,
  p_entity_type text default null,
  p_entity_id   text default null,
  p_before      bigint default null,
  p_limit       integer default 50
)
returns table (
  id          bigint,
  created_at  timestamptz,
  action      text,
  entity_type text,
  entity_id   text,
  details     jsonb,
  actor_id    uuid,
  actor_email text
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
  select l.id, l.created_at, l.action, l.entity_type, l.entity_id, l.details, l.actor_id, u.email::text
  from public.audit_logs l
  left join auth.users u on u.id = l.actor_id
  where (nullif(trim(p_action), '') is null or l.action like replace(replace(trim(p_action), '%', ''), '_', '\_') || '%')
    and (nullif(trim(p_entity_type), '') is null or l.entity_type = trim(p_entity_type))
    and (nullif(trim(p_entity_id), '') is null or l.entity_id = trim(p_entity_id))
    and (p_before is null or l.id < p_before)
  order by l.id desc
  limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$$;

revoke execute on function public.admin_audit_log(text, text, text, bigint, integer) from public, anon;
grant execute on function public.admin_audit_log(text, text, text, bigint, integer) to authenticated;
