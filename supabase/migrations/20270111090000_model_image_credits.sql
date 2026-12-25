-- =============================================================================
-- RepairNearMe: credits for device model pictures (2026-12-13)
--
-- Many model pictures come from Wikimedia Commons under Creative Commons
-- licences (CC BY / CC BY-SA), which require naming the author and licence.
-- These columns hold that information; the public "Photo credits" page lists
-- every model whose picture has a credit. Admin-only writes, like image_path.
-- =============================================================================

alter table public.device_models
  add column image_credit text check (image_credit is null or char_length(image_credit) <= 300),
  add column image_license text check (image_license is null or char_length(image_license) <= 100),
  add column image_source_url text check (image_source_url is null or (char_length(image_source_url) <= 500 and image_source_url ~ '^https://'));

-- A credit belongs to one picture: when the picture is replaced or removed
-- without a new credit, the old photographer's name goes with it.
create function private.clear_model_image_credit()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.image_path is distinct from old.image_path
     and new.image_credit is not distinct from old.image_credit
     and new.image_source_url is not distinct from old.image_source_url then
    new.image_credit := null;
    new.image_license := null;
    new.image_source_url := null;
  end if;
  return new;
end;
$$;
revoke execute on function private.clear_model_image_credit() from public;

create trigger device_models_clear_image_credit
  before update of image_path on public.device_models
  for each row execute function private.clear_model_image_credit();
