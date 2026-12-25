-- Repair requests: up to 15 pictures (was 8) and 2 short videos.
-- The same limits are in src/lib/tasks/tasks.ts.
alter table public.repair_tasks drop constraint repair_tasks_photo_paths_check;
alter table public.repair_tasks add constraint repair_tasks_photo_paths_check check (cardinality(photo_paths) <= 17);

create or replace function public.set_repair_task_photos(p_task_id uuid, p_paths text[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_path text;
  v_videos int := 0;
begin
  if not exists (select 1 from public.repair_tasks
                  where id = p_task_id and customer_id = (select auth.uid()) and status = 'pending_review') then
    raise exception 'task not found' using errcode = 'P0002';
  end if;
  foreach v_path in array coalesce(p_paths, '{}') loop
    if private.task_of_photo_path(v_path) is distinct from p_task_id then
      raise exception 'bad path' using errcode = '22023', hint = 'photos';
    end if;
    if v_path ~ '\.(mp4|webm|mov)$' then v_videos := v_videos + 1; end if;
  end loop;
  if v_videos > 2 or cardinality(coalesce(p_paths, '{}')) - v_videos > 15 then
    raise exception 'at most 15 photos and 2 videos' using errcode = '22023', hint = 'photos';
  end if;
  update public.repair_tasks set photo_paths = coalesce(p_paths, '{}') where id = p_task_id;
end;
$$;
