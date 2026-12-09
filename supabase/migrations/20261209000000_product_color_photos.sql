-- ============================================================
-- Migration: Foto varian nuansa warna produk & default kategori Gelang
-- ============================================================
-- 1. Kolom `color_photos` (jsonb) untuk menyimpan URL foto produk per nuansa warna
--    (crimson-romance, bridgerton-blue, classic-ivory).
alter table public.products
  add column if not exists color_photos jsonb not null default '{}'::jsonb;

comment on column public.products.color_photos is
  'Peta URL foto varian per nuansa warna (crimson-romance, bridgerton-blue, classic-ivory).';

-- 2. Izinkan anon membaca kolom `color_photos` pada produk katalog publik.
grant select (color_photos) on public.products to anon;

-- 3. Pastikan kategori default mencakup Keychain, Bag Charm, dan Gelang.
insert into public.app_settings (key, value)
values (
  'product_categories',
  '[{"id":"keychain","name":"Keychain"},{"id":"bag_charm","name":"Bag Charm"},{"id":"gelang","name":"Gelang"}]'
)
on conflict (key) do update
set value = '[{"id":"keychain","name":"Keychain"},{"id":"bag_charm","name":"Bag Charm"},{"id":"gelang","name":"Gelang"}]'
where public.app_settings.value = '[{"id":"keychain","name":"Keychain"},{"id":"bag_charm","name":"Bag Charm"}]';

notify pgrst, 'reload schema';
