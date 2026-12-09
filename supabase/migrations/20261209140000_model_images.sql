-- =============================================================================
-- RepairNearMe: pictures for device models (owner request 2026-12-09: "prices
-- with pictures")
--
-- * device_models.image_path: a picture of the model in the public
--   "model-images" storage bucket, shown next to the model on shop price
--   lists. Admins upload, replace and remove pictures.
-- * Bucket "model-images": public read (pictures are on public pages), JPEG,
--   PNG or WebP, at most 2 MB. Only admins can add, change or remove files.
-- =============================================================================

alter table public.device_models
  add column image_path text check (image_path is null or (char_length(image_path) <= 200 and image_path ~ '^models/[a-z0-9-]+\.(jpg|png|webp)$'));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('model-images', 'model-images', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy model_images_admin_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'model-images' and (select private.is_admin()));
create policy model_images_admin_update on storage.objects
  for update to authenticated
  using (bucket_id = 'model-images' and (select private.is_admin()))
  with check (bucket_id = 'model-images' and (select private.is_admin()));
create policy model_images_admin_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'model-images' and (select private.is_admin()));
