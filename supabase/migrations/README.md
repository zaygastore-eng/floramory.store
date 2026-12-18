# Supabase Migrations — A Chapter

Riwayat 47 migrasi lama telah di-squash menjadi satu file baseline bersih:

- `20261218000001_baseline_schema.sql` — seluruh skema final (tabel `admin_users`, `app_settings`, `site_settings`, `preorder_groups`, `preorder_orders`, `products`, `audit_log`, `rate_limits`, RLS & privilege, RPC Memory Vault Kata Unik + OTP Email, serta bucket storage `product-images` & `vault-media`).

## Cara Menambahkan Migrasi Baru

Buat file baru dengan format `<timestamp>_<nama>.sql` setelah `20261218000001`, lalu jalankan:

```bash
supabase db push --project-ref fcevjiflawxmzrccramo
```

## Mendaftarkan Admin Baru (SQL Editor)

```sql
insert into public.admin_users (id)
select id from auth.users where email = 'EMAIL_ADMIN_KAMU';
```
