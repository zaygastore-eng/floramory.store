-- ============================================================
-- A Chapter — Clean Baseline Schema (Squashed)
-- ============================================================
-- Satu file skema final yang bersih untuk seluruh database A Chapter:
--   - Tabel inti: admin_users, app_settings, site_settings,
--     preorder_groups, preorder_orders, products, rate_limits, audit_log
--   - Keamanan: RLS + priviliges + audit log + rate limiting
--   - Memory Vault: Kata Unik (SHA-256 salted) + OTP Email recovery
--     (buka kunci edit sebelum completed & reset Kata Unik kapan saja)
--   - Storage buckets: product-images (10 MB) & vault-media (50 MB)
-- ============================================================

create extension if not exists pgcrypto with schema extensions;

-- ------------------------------------------------------------
-- 1) Admin & Pengaturan
-- ------------------------------------------------------------
create table if not exists public.admin_users (
  id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.admin_users enable row level security;
revoke all on public.admin_users from anon, authenticated;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.admin_users where id = auth.uid()
  );
$$;

grant execute on function public.is_admin() to anon, authenticated;

create table if not exists public.app_settings (
  key text primary key,
  value text not null default '',
  updated_at timestamptz not null default now()
);

alter table public.app_settings enable row level security;
revoke all on public.app_settings from anon, authenticated;
grant select on public.app_settings to anon, authenticated;
grant select, insert, update on public.app_settings to authenticated;

drop policy if exists "Public can read app settings" on public.app_settings;
create policy "Public can read app settings"
  on public.app_settings for select
  to anon, authenticated
  using (key in ('wa_number', 'product_categories'));

drop policy if exists "Authenticated admin can manage app settings" on public.app_settings;
create policy "Authenticated admin can manage app settings"
  on public.app_settings for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

insert into public.app_settings (key, value) values
  ('wa_number', '62818575645'),
  ('product_categories', '[{"id":"keychain","name":"Keychain"},{"id":"bag_charm","name":"Bag Charm"},{"id":"gelang","name":"Gelang"}]')
on conflict (key) do nothing;

create table if not exists public.site_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.site_settings enable row level security;
revoke all on public.site_settings from anon, authenticated;
grant select on public.site_settings to anon, authenticated;
grant select, insert, update, delete on public.site_settings to authenticated;

drop policy if exists "Public read site_settings" on public.site_settings;
create policy "Public read site_settings"
  on public.site_settings for select
  to anon, authenticated
  using (true);

drop policy if exists "Admin manage site_settings" on public.site_settings;
create policy "Admin manage site_settings"
  on public.site_settings for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ------------------------------------------------------------
-- 2) Pre-Order Groups & Orders
-- ------------------------------------------------------------
create table if not exists public.preorder_groups (
  id uuid primary key default gen_random_uuid(),
  group_number text unique,
  customer_name text not null default '',
  customer_email text not null default '',
  whatsapp text not null default '',
  is_vip boolean not null default false,
  total_amount numeric(12, 0) not null default 0,
  dp_amount numeric(12, 0) not null default 0,
  status text not null default 'new',
  dp_verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists preorder_groups_whatsapp_idx on public.preorder_groups (whatsapp);
create index if not exists preorder_groups_created_at_idx on public.preorder_groups (created_at desc);

alter table public.preorder_groups enable row level security;
revoke all on public.preorder_groups from anon, authenticated;
grant select, update on public.preorder_groups to authenticated;

drop policy if exists "Authenticated admin can manage preorder groups" on public.preorder_groups;
create policy "Authenticated admin can manage preorder groups"
  on public.preorder_groups for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create table if not exists public.preorder_orders (
  id uuid primary key default gen_random_uuid(),
  order_number text,
  group_id uuid references public.preorder_groups(id) on delete set null,
  group_number text not null default '',
  group_item_index integer not null default 1,
  group_item_count integer not null default 1,
  group_total_amount numeric(12, 0) not null default 0,
  group_dp_amount numeric(12, 0) not null default 0,
  total_amount numeric(12, 0),
  dp_amount numeric(12, 0),
  customer_name text not null default '',
  customer_email text not null default '',
  whatsapp text not null default '',
  shipping_city text not null default '',
  shipping_address text not null default '',
  recipient_whatsapp text not null default '',
  product_id text not null default '',
  product_name text not null default '',
  assigned_product_id text not null default '',
  nuansa text not null default '',
  inisial text not null default '',
  video_addon boolean not null default false,
  custom_request text not null default '',
  recipient_name text not null default '',
  sender_name text not null default '',
  personal_message text not null default '',
  foto_vault text not null default '',
  vault_photos text[] not null default '{}'::text[],
  vault_photobooth_theme text not null default 'cream',
  vault_photobooth_config jsonb not null default '{}'::jsonb,
  vault_letter_style jsonb not null default '{}'::jsonb,
  vault_moment text,
  vault_moment_label text not null default '',
  vault_opening_note text not null default '',
  vault_skin text not null default 'noir',
  vault_hook_id text not null default 'gift-box',
  audio_url text not null default '',
  audio_durasi integer not null default 0,
  vault_audio_message text not null default '',
  video_url text not null default '',
  vault_secret_clue text not null default '',
  vault_secret_word_hash text,
  vault_email_otp_hash text,
  vault_email_otp_expires_at timestamptz,
  vault_email_otp_sent_at timestamptz,
  vault_email_otp_attempts integer not null default 0,
  vault_email_otp_locked_until timestamptz,
  vault_email_otp_purpose text not null default '',
  vault_submitted_at timestamptz,
  vault_setup_token text default replace((gen_random_uuid()::text || gen_random_uuid()::text), '-', ''),
  vault_setup_expires_at timestamptz default (now() + interval '30 days'),
  vault_locked_at timestamptz,
  dp_verified_at timestamptz,
  wa_sent boolean not null default false,
  status text not null default 'new',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint preorder_orders_status_check check (
    status in ('new', 'waiting_dp', 'dp_verified', 'in_production', 'completed', 'cancelled')
  ),
  constraint preorder_orders_vault_moment_valid check (
    vault_moment is null or vault_moment in ('birthday', 'anniversary', 'graduation', 'custom')
  ),
  constraint preorder_orders_vault_skin_valid check (
    vault_skin in ('noir', 'crayon', 'romance')
  ),
  constraint preorder_orders_vault_hook_valid check (
    vault_hook_id in ('cake', 'rose', 'graduation', 'gift-box', 'bouquet', 'envelope', 'celebration', 'confetti')
  ),
  constraint preorder_orders_photobooth_theme_check check (
    vault_photobooth_theme in ('cream', 'wine', 'periwinkle', 'crimson', 'blossom', 'midnight', 'sage')
  ),
  constraint preorder_orders_vault_photos_len check (
    array_length(vault_photos, 1) is null or array_length(vault_photos, 1) <= 4
  ),
  constraint preorder_orders_audio_durasi_range check (
    audio_durasi >= 0 and audio_durasi <= 86400
  ),
  constraint preorder_orders_media_url_len check (
    char_length(foto_vault) <= 2048 and char_length(audio_url) <= 2048 and char_length(video_url) <= 2048
  ),
  constraint preorder_orders_personal_message_len check (
    char_length(personal_message) <= 4000
  ),
  constraint preorder_orders_field_lengths check (
    length(customer_name) <= 120
    and length(whatsapp) <= 20
    and length(product_id) <= 120
    and length(product_name) <= 160
    and length(custom_request) <= 2000
    and length(recipient_name) <= 120
    and length(sender_name) <= 120
    and length(personal_message) <= 2000
    and length(recipient_whatsapp) <= 20
  )
);

create index if not exists preorder_orders_created_at_idx on public.preorder_orders (created_at desc);
create index if not exists preorder_orders_status_idx on public.preorder_orders (status);
create index if not exists preorder_orders_status_created_idx on public.preorder_orders (status, created_at desc);
create index if not exists preorder_orders_whatsapp_created_idx on public.preorder_orders (whatsapp, created_at desc);
create index if not exists preorder_orders_group_id_idx on public.preorder_orders (group_id);
create index if not exists preorder_orders_customer_email_idx
  on public.preorder_orders (lower(customer_email)) where customer_email <> '';
create unique index if not exists preorder_orders_order_number_uidx
  on public.preorder_orders (order_number) where order_number is not null;
create unique index if not exists preorder_orders_vault_setup_token_uidx
  on public.preorder_orders (vault_setup_token) where vault_setup_token is not null;

alter table public.preorder_orders enable row level security;
revoke all on public.preorder_orders from anon, authenticated;
grant select, update on public.preorder_orders to authenticated;

drop policy if exists "Admins can manage preorder orders" on public.preorder_orders;
create policy "Admins can manage preorder orders"
  on public.preorder_orders for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ------------------------------------------------------------
-- 3) Products (Etalase Katalog & Produk Privat QR Vault)
-- ------------------------------------------------------------
create table if not exists public.products (
  id text primary key,
  order_id uuid references public.preorder_orders(id) on delete set null,
  nama_produk text not null default '',
  kategori text not null default '',
  tier text not null default 'classic',
  harga text not null default '',
  bunga text not null default '',
  deskripsi text not null default '',
  bahan text not null default '',
  ukuran text not null default '',
  nama_pembeli text not null default '',
  dari text not null default '',
  pesan_personal text not null default '',
  foto_produk text not null default '',
  foto_qr text not null default '',
  gallery_photos text[] not null default '{}'::text[],
  color_photos jsonb not null default '{}'::jsonb,
  foto_vault text not null default '',
  vault_photos text[] not null default '{}'::text[],
  vault_photobooth_theme text not null default 'cream',
  vault_photobooth_config jsonb not null default '{}'::jsonb,
  vault_letter_style jsonb not null default '{}'::jsonb,
  vault_moment text,
  vault_moment_label text not null default '',
  vault_opening_note text not null default '',
  vault_skin text not null default 'noir',
  vault_hook_id text not null default 'gift-box',
  audio_url text not null default '',
  audio_durasi integer not null default 0,
  vault_audio_message text not null default '',
  video_url text not null default '',
  vault_secret_clue text not null default '',
  vault_secret_word_hash text,
  recipient_whatsapp text not null default '',
  pin_attempts integer not null default 0,
  pin_locked_until timestamptz,
  is_catalog boolean not null default false,
  status text not null default 'active',
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint products_status_check check (status in ('active', 'archived')),
  constraint products_tier_check check (tier in ('classic', 'signature', 'masterpiece')),
  constraint products_gallery_photos_len check (
    array_length(gallery_photos, 1) is null or array_length(gallery_photos, 1) <= 4
  ),
  constraint products_vault_photos_len check (
    array_length(vault_photos, 1) is null or array_length(vault_photos, 1) <= 4
  ),
  constraint products_photobooth_theme_check check (
    vault_photobooth_theme in ('cream', 'wine', 'periwinkle', 'crimson', 'blossom', 'midnight', 'sage')
  ),
  constraint products_vault_moment_valid check (
    vault_moment is null or vault_moment in ('birthday', 'anniversary', 'graduation', 'custom')
  ),
  constraint products_vault_skin_valid check (
    vault_skin in ('noir', 'crayon', 'romance')
  ),
  constraint products_vault_hook_valid check (
    vault_hook_id in ('cake', 'rose', 'graduation', 'gift-box', 'bouquet', 'envelope', 'celebration', 'confetti')
  ),
  constraint products_audio_durasi_range check (audio_durasi >= 0 and audio_durasi <= 86400),
  constraint products_media_url_len check (
    char_length(foto_produk) <= 2048
    and char_length(foto_qr) <= 2048
    and char_length(foto_vault) <= 2048
    and char_length(audio_url) <= 2048
    and char_length(video_url) <= 2048
  ),
  constraint products_pesan_personal_len check (char_length(pesan_personal) <= 4000)
);

create index if not exists products_status_idx on public.products (status);
create index if not exists products_tier_idx on public.products (tier);
create index if not exists products_status_catalog_idx on public.products (status, is_catalog);
create index if not exists products_status_created_idx on public.products (status, created_at desc);
create index if not exists products_order_id_idx on public.products (order_id);
create index if not exists products_deleted_at_idx on public.products (deleted_at) where deleted_at is not null;
create index if not exists idx_products_catalog_active
  on public.products (status, is_catalog) where status = 'active' and is_catalog = true;

alter table public.products enable row level security;
revoke all on public.products from anon, authenticated;

-- Publik (anon) hanya bisa membaca kolom katalog yang aman (isi Memory Vault dicabut).
grant select (
  id, nama_produk, kategori, tier, harga, bunga, deskripsi, bahan, ukuran,
  foto_produk, foto_qr, gallery_photos, color_photos, is_catalog, status, created_at, updated_at
) on public.products to anon;

grant select, insert, update, delete on public.products to authenticated;

drop policy if exists "Public can read active products" on public.products;
create policy "Public can read active products"
  on public.products for select
  to anon
  using (status = 'active' and coalesce(is_catalog, true) = true and deleted_at is null);

drop policy if exists "Authenticated admin can manage products" on public.products;
create policy "Authenticated admin can manage products"
  on public.products for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ------------------------------------------------------------
-- 4) Audit Log & Rate Limiting
-- ------------------------------------------------------------
create table if not exists public.audit_log (
  id bigint generated always as identity primary key,
  table_name text not null,
  record_id text,
  action text not null check (action in ('insert', 'update', 'delete')),
  actor_id uuid,
  changed_columns text[],
  created_at timestamptz not null default now()
);

create index if not exists audit_log_created_idx on public.audit_log (created_at desc);
create index if not exists audit_log_table_record_idx on public.audit_log (table_name, record_id, created_at desc);

alter table public.audit_log enable row level security;
revoke all on public.audit_log from anon, authenticated;
grant select on public.audit_log to authenticated;

drop policy if exists "Admins can read audit log" on public.audit_log;
create policy "Admins can read audit log"
  on public.audit_log for select
  to authenticated
  using (public.is_admin());

create table if not exists public.rate_limits (
  bucket text not null,
  key text not null,
  window_start timestamptz not null,
  count integer not null default 0,
  primary key (bucket, key)
);

create index if not exists rate_limits_window_idx on public.rate_limits (window_start);
alter table public.rate_limits enable row level security;
revoke all on public.rate_limits from anon, authenticated;

-- ------------------------------------------------------------
-- 5) Functions & Triggers
-- ------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create or replace function public.normalize_product_tier()
returns trigger
language plpgsql
as $$
begin
  new.tier = case
    when lower(trim(coalesce(new.tier, ''))) in ('classic', 'lite') then 'classic'
    when lower(trim(coalesce(new.tier, ''))) = 'signature' then 'signature'
    when lower(trim(coalesce(new.tier, ''))) in ('masterpiece', 'home') then 'masterpiece'
    else 'classic'
  end;
  return new;
end;
$$;

create or replace function public.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_action  text;
  v_id      text;
  v_changed text[];
begin
  if tg_op = 'INSERT' then
    v_action := 'insert';
    v_id := coalesce(new.id::text, '');
  elsif tg_op = 'UPDATE' then
    v_action := 'update';
    v_id := coalesce(new.id::text, old.id::text, '');
    select array_agg(n.key order by n.key)
      into v_changed
      from jsonb_each(to_jsonb(new)) as n
     where n.value is distinct from (to_jsonb(old) -> n.key);
  else
    v_action := 'delete';
    v_id := coalesce(old.id::text, '');
  end if;

  insert into public.audit_log (table_name, record_id, action, actor_id, changed_columns)
  values (tg_table_name, v_id, v_action, auth.uid(), v_changed);

  return null;
end;
$$;

drop trigger if exists tr_app_settings_updated_at on public.app_settings;
create trigger tr_app_settings_updated_at
  before update on public.app_settings
  for each row execute function public.set_updated_at();

drop trigger if exists tr_preorder_orders_updated_at on public.preorder_orders;
create trigger tr_preorder_orders_updated_at
  before update on public.preorder_orders
  for each row execute function public.set_updated_at();

drop trigger if exists tr_preorder_orders_audit on public.preorder_orders;
create trigger tr_preorder_orders_audit
  after insert or update or delete on public.preorder_orders
  for each row execute function public.audit_row_change();

drop trigger if exists products_normalize_tier on public.products;
create trigger products_normalize_tier
  before insert or update on public.products
  for each row execute function public.normalize_product_tier();

drop trigger if exists tr_products_updated_at on public.products;
create trigger tr_products_updated_at
  before update on public.products
  for each row execute function public.set_updated_at();

drop trigger if exists tr_products_audit on public.products;
create trigger tr_products_audit
  after insert or update or delete on public.products
  for each row execute function public.audit_row_change();

create or replace function public.check_rate_limit(
  p_bucket text,
  p_key text,
  p_limit integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_window_start timestamptz;
  v_count integer;
begin
  if p_bucket is null or p_key is null or p_limit <= 0 or p_window_seconds <= 0 then
    return true;
  end if;

  v_window_start := to_timestamp(
    floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds
  );

  insert into public.rate_limits (bucket, key, window_start, count)
  values (p_bucket, p_key, v_window_start, 1)
  on conflict (bucket, key) do update
    set count = case
          when public.rate_limits.window_start = excluded.window_start
            then public.rate_limits.count + 1
          else 1
        end,
        window_start = excluded.window_start
  returning count into v_count;

  if random() < 0.01 then
    delete from public.rate_limits where window_start < now() - interval '1 day';
  end if;

  return v_count <= p_limit;
end;
$$;

revoke all on function public.check_rate_limit(text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.check_rate_limit(text, text, integer, integer) to service_role;

-- ------------------------------------------------------------
-- 6) Memory Vault RPCs (Kata Unik + OTP Email)
-- ------------------------------------------------------------
create or replace function public.save_vault_setup(
  p_order_id uuid,
  p_personal_message text,
  p_foto_vault text,
  p_audio_url text,
  p_audio_durasi integer,
  p_video_url text,
  p_audio_message text default '',
  p_photos text[] default '{}'::text[],
  p_photobooth_theme text default 'cream',
  p_letter_style jsonb default '{}'::jsonb,
  p_moment text default null,
  p_moment_label text default '',
  p_skin text default 'noir',
  p_hook_id text default 'gift-box',
  p_photobooth_config jsonb default '{}'::jsonb,
  p_secret_clue text default '',
  p_secret_word text default '',
  p_recipient_name text default '',
  p_sender_name text default '',
  p_opening_note text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_catalog
as $$
declare
  v_order public.preorder_orders%rowtype;
  v_catalog public.products%rowtype;
  v_now timestamptz := now();
  v_status text;
  v_photos text[];
  v_theme text;
  v_style jsonb;
  v_photobooth_config jsonb;
  v_product_id text;
  v_suffix integer := 0;
  v_secret_clue text;
  v_secret_word_norm text;
  v_secret_word_hash text := null;
  v_has_existing_secret boolean := false;
  v_word_count integer := 0;
  v_moment text;
  v_moment_label text;
  v_skin text;
  v_hook text;
  v_recipient_name text;
  v_sender_name text;
  v_opening_note text;
begin
  select * into v_order from public.preorder_orders where id = p_order_id for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;

  v_status := lower(coalesce(v_order.status, ''));
  if v_status = 'cancelled' then return jsonb_build_object('ok', false, 'code', 'cancelled'); end if;
  if v_status not in ('dp_verified', 'in_production', 'in_progress', 'completed', 'paid') then
    return jsonb_build_object('ok', false, 'code', 'dp_required');
  end if;
  if v_order.vault_setup_expires_at is not null and v_order.vault_setup_expires_at < v_now then
    return jsonb_build_object('ok', false, 'code', 'expired');
  end if;
  if v_order.vault_locked_at is not null then
    return jsonb_build_object('ok', false, 'code', 'locked');
  end if;

  v_has_existing_secret := coalesce(btrim(v_order.vault_secret_word_hash), '') <> '';
  v_secret_clue := left(btrim(coalesce(p_secret_clue, '')), 120);
  v_secret_word_norm := lower(regexp_replace(btrim(coalesce(p_secret_word, '')), '\s+', ' ', 'g'));

  if v_secret_word_norm <> '' then
    v_word_count := array_length(string_to_array(v_secret_word_norm, ' '), 1);
    if length(v_secret_word_norm) < 4 or length(v_secret_word_norm) > 60 or v_word_count > 3 then
      return jsonb_build_object('ok', false, 'code', 'invalid_secret_word');
    end if;
    if length(v_secret_clue) < 3 then
      return jsonb_build_object('ok', false, 'code', 'invalid_secret_clue');
    end if;
  elsif v_has_existing_secret then
    if length(v_secret_clue) < 3 then
      v_secret_clue := coalesce(v_order.vault_secret_clue, '');
    end if;
  else
    return jsonb_build_object('ok', false, 'code', 'invalid_secret_word');
  end if;

  v_moment := lower(btrim(coalesce(p_moment, '')));
  if v_moment not in ('birthday', 'anniversary', 'graduation', 'custom') then
    return jsonb_build_object('ok', false, 'code', 'invalid_moment');
  end if;
  v_moment_label := case when v_moment = 'custom' then left(btrim(coalesce(p_moment_label, '')), 40) else '' end;

  v_skin := lower(btrim(coalesce(p_skin, 'noir')));
  if v_skin not in ('noir', 'crayon', 'romance') then v_skin := 'noir'; end if;

  v_hook := lower(btrim(coalesce(p_hook_id, 'gift-box')));
  if v_hook not in ('cake', 'rose', 'graduation', 'gift-box', 'bouquet', 'envelope', 'celebration', 'confetti') then
    v_hook := 'gift-box';
  end if;

  v_recipient_name := left(btrim(coalesce(p_recipient_name, '')), 120);
  if v_recipient_name = '' then v_recipient_name := coalesce(v_order.recipient_name, ''); end if;

  v_sender_name := left(btrim(coalesce(p_sender_name, '')), 120);
  if v_sender_name = '' then v_sender_name := coalesce(nullif(btrim(v_order.sender_name), ''), v_order.customer_name, ''); end if;

  v_opening_note := left(btrim(coalesce(p_opening_note, '')), 160);

  v_photos := coalesce(
    (
      select array_agg(photo) from (
        select btrim(unnest_item) as photo
        from unnest(coalesce(p_photos, '{}'::text[])) as unnest_item
        where btrim(coalesce(unnest_item, '')) <> ''
        limit 4
      ) as cleaned
    ),
    '{}'::text[]
  );
  if coalesce(array_length(v_photos, 1), 0) = 0 and btrim(coalesce(p_foto_vault, '')) <> '' then
    v_photos := array[btrim(p_foto_vault)];
  end if;

  v_theme := lower(btrim(coalesce(p_photobooth_theme, 'cream')));
  if v_theme not in ('cream', 'wine', 'periwinkle', 'crimson', 'blossom', 'midnight', 'sage') then
    v_theme := 'cream';
  end if;

  v_style := case when p_letter_style is null or jsonb_typeof(p_letter_style) <> 'object' then '{}'::jsonb else p_letter_style end;
  v_photobooth_config := case when p_photobooth_config is null or jsonb_typeof(p_photobooth_config) <> 'object' then '{}'::jsonb else p_photobooth_config end;

  select id into v_product_id
    from public.products
   where order_id = p_order_id
   order by case when coalesce(is_catalog, false) then 1 else 0 end, created_at nulls last
   limit 1;

  if v_product_id is null then
    select * into v_catalog
      from public.products
     where id = v_order.product_id and coalesce(is_catalog, false) = true
     limit 1;

    v_product_id := 'ORD-' || upper(substr(replace(p_order_id::text, '-', ''), 1, 8));
    while exists (select 1 from public.products where id = v_product_id) loop
      v_suffix := v_suffix + 1;
      v_product_id := 'ORD-' || upper(substr(replace(p_order_id::text, '-', ''), 1, 8)) || '-' || v_suffix::text;
    end loop;

    if v_secret_word_norm <> '' then
      v_secret_word_hash := encode(
        extensions.digest(convert_to(v_secret_word_norm || ':' || v_product_id, 'UTF8'), 'sha256'),
        'hex'
      );
    end if;

    insert into public.products (
      id, order_id, nama_produk, kategori, tier, harga, bunga, deskripsi, bahan, ukuran,
      nama_pembeli, dari, pesan_personal, foto_produk, foto_vault, vault_photos,
      vault_photobooth_theme, vault_photobooth_config, vault_letter_style,
      vault_moment, vault_moment_label, vault_opening_note, vault_skin, vault_hook_id,
      audio_url, audio_durasi, vault_audio_message, video_url,
      vault_secret_clue, vault_secret_word_hash, recipient_whatsapp, is_catalog, status
    ) values (
      v_product_id, p_order_id,
      coalesce(nullif(btrim(v_catalog.nama_produk), ''), nullif(btrim(v_order.product_name), ''), 'Kado Botani A Chapter'),
      coalesce(v_catalog.kategori, ''),
      case when lower(coalesce(v_catalog.tier, '')) in ('classic', 'signature', 'masterpiece') then lower(v_catalog.tier) else 'classic' end,
      coalesce(v_catalog.harga, ''), coalesce(v_catalog.bunga, ''), coalesce(v_catalog.deskripsi, ''),
      coalesce(v_catalog.bahan, ''), coalesce(v_catalog.ukuran, ''),
      coalesce(nullif(v_recipient_name, ''), v_order.customer_name),
      coalesce(nullif(v_sender_name, ''), v_order.customer_name),
      p_personal_message, coalesce(v_catalog.foto_produk, ''), p_foto_vault, v_photos,
      v_theme, v_photobooth_config, v_style,
      v_moment, v_moment_label, v_opening_note, v_skin, v_hook,
      p_audio_url, p_audio_durasi, p_audio_message, p_video_url,
      v_secret_clue, coalesce(v_secret_word_hash, v_order.vault_secret_word_hash),
      coalesce(nullif(btrim(v_order.recipient_whatsapp), ''), ''), false, 'active'
    );
  else
    if v_secret_word_norm <> '' then
      v_secret_word_hash := encode(
        extensions.digest(convert_to(v_secret_word_norm || ':' || v_product_id, 'UTF8'), 'sha256'),
        'hex'
      );
    end if;

    update public.products
       set nama_pembeli = coalesce(nullif(v_recipient_name, ''), nama_pembeli),
           dari = coalesce(nullif(v_sender_name, ''), dari),
           pesan_personal = p_personal_message,
           foto_vault = p_foto_vault,
           vault_photos = v_photos,
           vault_photobooth_theme = v_theme,
           vault_photobooth_config = v_photobooth_config,
           vault_letter_style = v_style,
           vault_moment = v_moment,
           vault_moment_label = v_moment_label,
           vault_opening_note = v_opening_note,
           vault_skin = v_skin,
           vault_hook_id = v_hook,
           audio_url = p_audio_url,
           audio_durasi = p_audio_durasi,
           vault_audio_message = p_audio_message,
           video_url = p_video_url,
           vault_secret_clue = coalesce(nullif(v_secret_clue, ''), vault_secret_clue),
           vault_secret_word_hash = coalesce(v_secret_word_hash, vault_secret_word_hash),
           pin_attempts = case when v_secret_word_hash is not null then 0 else pin_attempts end,
           pin_locked_until = case when v_secret_word_hash is not null then null else pin_locked_until end
     where id = v_product_id;
  end if;

  update public.preorder_orders
     set recipient_name = v_recipient_name,
         sender_name = v_sender_name,
         personal_message = p_personal_message,
         foto_vault = p_foto_vault,
         vault_photos = v_photos,
         vault_photobooth_theme = v_theme,
         vault_photobooth_config = v_photobooth_config,
         vault_letter_style = v_style,
         audio_url = p_audio_url,
         audio_durasi = p_audio_durasi,
         vault_audio_message = p_audio_message,
         video_url = p_video_url,
         vault_moment = v_moment,
         vault_moment_label = v_moment_label,
         vault_opening_note = v_opening_note,
         vault_skin = v_skin,
         vault_hook_id = v_hook,
         vault_submitted_at = v_now,
         vault_locked_at = v_now,
         vault_secret_clue = coalesce(nullif(v_secret_clue, ''), vault_secret_clue),
         vault_secret_word_hash = coalesce(v_secret_word_hash, vault_secret_word_hash)
   where id = p_order_id;

  return jsonb_build_object(
    'ok', true,
    'auth_mode', 'passphrase',
    'secret_clue', v_secret_clue,
    'moment', v_moment,
    'skin', v_skin,
    'hook_id', v_hook,
    'locked_at', v_now
  );
end;
$$;

create or replace function public.vault_record_failed_attempt(
  p_product_id text,
  p_max_attempts integer default 5,
  p_lock_minutes integer default 15
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_attempts integer;
  v_locked_until timestamptz;
  v_now timestamptz := now();
  v_next integer;
  v_locked boolean;
  v_new_locked_until timestamptz;
begin
  select coalesce(pin_attempts, 0), pin_locked_until
    into v_attempts, v_locked_until
    from public.products
   where id = p_product_id
     for update;

  if not found then return jsonb_build_object('ok', false, 'not_found', true); end if;

  if v_locked_until is not null and v_locked_until > v_now then
    return jsonb_build_object('ok', true, 'locked', true, 'attempts', v_attempts, 'attempts_remaining', 0, 'locked_until', v_locked_until);
  end if;

  if v_locked_until is not null and v_locked_until <= v_now then v_attempts := 0; end if;

  v_next := v_attempts + 1;
  v_locked := v_next >= p_max_attempts;
  v_new_locked_until := case when v_locked then v_now + make_interval(mins => p_lock_minutes) else null end;

  update public.products set pin_attempts = v_next, pin_locked_until = v_new_locked_until where id = p_product_id;

  return jsonb_build_object(
    'ok', true, 'locked', v_locked, 'attempts', v_next,
    'attempts_remaining', greatest(0, p_max_attempts - v_next), 'locked_until', v_new_locked_until
  );
end;
$$;

create or replace function public.vault_email_otp_record_failure(
  p_order_id uuid,
  p_max_attempts integer default 5,
  p_lock_minutes integer default 15
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_attempts integer;
  v_locked_until timestamptz;
  v_now timestamptz := now();
  v_next integer;
  v_locked boolean;
  v_new_locked_until timestamptz;
begin
  select coalesce(vault_email_otp_attempts, 0), vault_email_otp_locked_until
    into v_attempts, v_locked_until
    from public.preorder_orders
   where id = p_order_id
     for update;

  if not found then return jsonb_build_object('ok', false, 'not_found', true); end if;

  if v_locked_until is not null and v_locked_until > v_now then
    return jsonb_build_object('ok', true, 'locked', true, 'attempts', v_attempts, 'attempts_remaining', 0, 'locked_until', v_locked_until);
  end if;

  if v_locked_until is not null and v_locked_until <= v_now then v_attempts := 0; end if;

  v_next := v_attempts + 1;
  v_locked := v_next >= p_max_attempts;
  v_new_locked_until := case when v_locked then v_now + make_interval(mins => p_lock_minutes) else null end;

  update public.preorder_orders
     set vault_email_otp_attempts = v_next, vault_email_otp_locked_until = v_new_locked_until
   where id = p_order_id;

  return jsonb_build_object(
    'ok', true, 'locked', v_locked, 'attempts', v_next,
    'attempts_remaining', greatest(0, p_max_attempts - v_next), 'locked_until', v_new_locked_until
  );
end;
$$;

create or replace function public.vault_email_otp_consume(
  p_order_id uuid,
  p_expected_hash text,
  p_expected_purpose text
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_updated integer := 0;
begin
  update public.preorder_orders
     set vault_email_otp_attempts = 0,
         vault_email_otp_locked_until = null,
         vault_email_otp_hash = null,
         vault_email_otp_expires_at = null,
         vault_email_otp_purpose = ''
   where id = p_order_id
     and vault_email_otp_hash = p_expected_hash
     and vault_email_otp_purpose = p_expected_purpose
     and (vault_email_otp_expires_at is null or vault_email_otp_expires_at >= now());

  get diagnostics v_updated = row_count;
  return v_updated > 0;
end;
$$;

create or replace function public.vault_reset_secret_word_by_order(
  p_order_id uuid,
  p_secret_clue text,
  p_secret_word text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_catalog
as $$
declare
  v_order public.preorder_orders%rowtype;
  v_product_id text;
  v_clue text;
  v_word_norm text;
  v_word_count integer;
  v_hash text;
begin
  select * into v_order from public.preorder_orders where id = p_order_id for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  if lower(coalesce(v_order.status, '')) = 'cancelled' then
    return jsonb_build_object('ok', false, 'code', 'cancelled');
  end if;

  v_clue := left(btrim(coalesce(p_secret_clue, '')), 120);
  v_word_norm := lower(regexp_replace(btrim(coalesce(p_secret_word, '')), '\s+', ' ', 'g'));
  v_word_count := case when v_word_norm = '' then 0 else array_length(string_to_array(v_word_norm, ' '), 1) end;

  if length(v_word_norm) < 4 or length(v_word_norm) > 60 or v_word_count > 3 then
    return jsonb_build_object('ok', false, 'code', 'invalid_secret_word');
  end if;
  if length(v_clue) < 3 then
    return jsonb_build_object('ok', false, 'code', 'invalid_secret_clue');
  end if;

  select id into v_product_id
    from public.products
   where order_id = p_order_id
   order by case when coalesce(is_catalog, false) then 1 else 0 end, created_at nulls last
   limit 1;

  if v_product_id is null then return jsonb_build_object('ok', false, 'code', 'product_not_found'); end if;

  v_hash := encode(extensions.digest(convert_to(v_word_norm || ':' || v_product_id, 'UTF8'), 'sha256'), 'hex');

  update public.products
     set vault_secret_clue = v_clue, vault_secret_word_hash = v_hash, pin_attempts = 0, pin_locked_until = null
   where id = v_product_id;

  update public.preorder_orders
     set vault_secret_clue = v_clue, vault_secret_word_hash = v_hash
   where id = p_order_id;

  return jsonb_build_object('ok', true, 'product_id', v_product_id, 'secret_clue', v_clue);
end;
$$;

revoke all on function public.save_vault_setup(
  uuid, text, text, text, integer, text, text, text[], text, jsonb, text, text, text, text, jsonb, text, text, text, text, text
) from public, anon, authenticated;
grant execute on function public.save_vault_setup(
  uuid, text, text, text, integer, text, text, text[], text, jsonb, text, text, text, text, jsonb, text, text, text, text, text
) to service_role;

revoke all on function public.vault_record_failed_attempt(text, integer, integer) from public, anon, authenticated;
grant execute on function public.vault_record_failed_attempt(text, integer, integer) to service_role;

revoke all on function public.vault_email_otp_record_failure(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.vault_email_otp_record_failure(uuid, integer, integer) to service_role;

revoke all on function public.vault_email_otp_consume(uuid, text, text) from public, anon, authenticated;
grant execute on function public.vault_email_otp_consume(uuid, text, text) to service_role;

revoke all on function public.vault_reset_secret_word_by_order(uuid, text, text) from public, anon, authenticated;
grant execute on function public.vault_reset_secret_word_by_order(uuid, text, text) to service_role;

-- ------------------------------------------------------------
-- 7) Storage Buckets & Policies
-- ------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  (
    'product-images', 'product-images', true, 10485760,
    array['image/jpeg', 'image/png', 'image/webp', 'image/avif']
  ),
  (
    'vault-media', 'vault-media', false, 52428800,
    array[
      'image/jpeg', 'image/png', 'image/webp',
      'audio/mpeg', 'audio/mp3', 'audio/mp4', 'audio/x-m4a', 'audio/ogg', 'audio/wav', 'audio/webm', 'audio/aac',
      'video/mp4', 'video/webm', 'video/quicktime', 'video/x-m4v', 'video/3gpp'
    ]
  )
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Public read product images" on storage.objects;
create policy "Public read product images"
  on storage.objects for select
  to anon, authenticated
  using (bucket_id = 'product-images' and name not like 'vault/%' and name not like 'payments/%');

drop policy if exists "Admin upload product images" on storage.objects;
create policy "Admin upload product images"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'product-images' and public.is_admin());

drop policy if exists "Admin update product images" on storage.objects;
create policy "Admin update product images"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'product-images' and public.is_admin())
  with check (bucket_id = 'product-images' and public.is_admin());

drop policy if exists "Admin delete product images" on storage.objects;
create policy "Admin delete product images"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'product-images' and public.is_admin());

drop policy if exists "Admin Access: Read Vault Media" on storage.objects;
create policy "Admin Access: Read Vault Media"
  on storage.objects for select
  to authenticated
  using (bucket_id = 'vault-media' and public.is_admin());

drop policy if exists "Admin Access: Upload Vault Media" on storage.objects;
create policy "Admin Access: Upload Vault Media"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'vault-media' and public.is_admin() and (storage.foldername(name))[1] <> 'private');

drop policy if exists "Admin Access: Update Vault Media" on storage.objects;
create policy "Admin Access: Update Vault Media"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'vault-media' and public.is_admin())
  with check (bucket_id = 'vault-media' and public.is_admin());

drop policy if exists "Admin Access: Manage Vault Media" on storage.objects;
create policy "Admin Access: Manage Vault Media"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'vault-media' and public.is_admin());
