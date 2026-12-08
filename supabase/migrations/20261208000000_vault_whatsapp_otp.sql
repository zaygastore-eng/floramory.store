-- ============================================================
-- A Chapter — Migration: WhatsApp Cloud API OTP for Memory Vault
-- ============================================================
-- Menyimpan hash OTP sementara (SHA-256) + waktu kedaluwarsa (5 menit)
-- dan timestamp kirim terakhir (cooldown 60 detik) pada tabel products.
-- Kolom ini dicabut dari role anon & authenticated sehingga hanya
-- Edge Function `vault-otp` (service_role) yang dapat membaca/menulis.
-- ============================================================

alter table public.products
  add column if not exists vault_otp_hash text,
  add column if not exists vault_otp_expires_at timestamptz,
  add column if not exists vault_otp_sent_at timestamptz;

revoke select (vault_otp_hash, vault_otp_expires_at, vault_otp_sent_at)
  on public.products from anon, authenticated;
