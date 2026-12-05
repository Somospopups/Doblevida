-- ============================================================
-- DOBLEVIDA - Bucket de imagenes del catalogo
-- Idempotente.
-- ============================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('products', 'products', true, 52428800, array['image/webp','image/png','image/jpeg','image/avif'])
on conflict (id) do nothing;

-- lectura publica de imagenes
drop policy if exists products_images_public_read on storage.objects;
create policy products_images_public_read
  on storage.objects for select
  to public
  using (bucket_id = 'products');

-- solo usuarios autenticados suben/modifican/borran
drop policy if exists products_images_auth_insert on storage.objects;
create policy products_images_auth_insert
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'products');

drop policy if exists products_images_auth_update on storage.objects;
create policy products_images_auth_update
  on storage.objects for update
  to authenticated
  using (bucket_id = 'products')
  with check (bucket_id = 'products');

drop policy if exists products_images_auth_delete on storage.objects;
create policy products_images_auth_delete
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'products');
