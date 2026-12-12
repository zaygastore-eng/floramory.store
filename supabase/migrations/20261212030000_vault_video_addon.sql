-- ============================================================
-- A Chapter — Migration: Exclusive Video Memoir Add-on (+Rp 10.000)
-- ============================================================
-- Menambahkan penanda `video_addon` pada `public.preorder_orders`
-- agar fitur Video Memoir di Memory Vault hanya terbuka untuk
-- pesanan yang memilih upgrade video (+Rp 10.000 / karya) saat checkout.
-- ============================================================

alter table public.preorder_orders
  add column if not exists video_addon boolean not null default false;

comment on column public.preorder_orders.video_addon is
  'True jika pelanggan memilih upgrade eksklusif Video Memoir (+Rp 10.000/karya) saat checkout.';
