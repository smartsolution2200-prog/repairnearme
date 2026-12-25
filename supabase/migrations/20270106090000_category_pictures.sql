-- =============================================================================
-- RepairNearMe: own pictures for the main categories (owner request 2026-12-25)
--
-- * main_categories.image_path: a picture in the public "category-images"
--   bucket, shown instead of the icon. Empty = the icon.
-- * Bucket "category-images": public read, JPEG, PNG or WebP, at most 2 MB.
--   Only admins can add, change or remove files.
-- =============================================================================

alter table public.main_categories
  add column image_path text check (image_path is null or (char_length(image_path) <= 200 and image_path ~ '^categories/[a-z0-9-]+\.(jpg|png|webp)$'));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('category-images', 'category-images', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy category_images_admin_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'category-images' and (select private.is_admin()));
create policy category_images_admin_update on storage.objects
  for update to authenticated
  using (bucket_id = 'category-images' and (select private.is_admin()))
  with check (bucket_id = 'category-images' and (select private.is_admin()));
create policy category_images_admin_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'category-images' and (select private.is_admin()));
