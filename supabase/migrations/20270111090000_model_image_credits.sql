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
