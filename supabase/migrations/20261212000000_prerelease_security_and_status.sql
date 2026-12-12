-- ============================================================
-- A Chapter — Migration: Pre-Release Security & Status Fixes
-- ============================================================
-- 1. Izinkan status 'in_production' pada preorder_orders agar Tahap 3
--    Order Tracking ("Produksi Atelier") berfungsi.
-- 2. Jadikan bucket storage `vault-media` PRIVAT (public = false),
--    hapus policy SELECT publiknya, dan tambahkan MIME gambar/audio/video
--    yang didukung konsol vault-setup.
-- 3. Batasi policy baca publik `product-images` agar tidak mencakup
--    folder `vault/%` maupun `payments/%`.
-- 4. Perbaiki `save_vault_setup` agar tidak menyalin nomor WA pembeli
--    ke `products.recipient_whatsapp` (memulihkan mode Kartu PIN 6 digit).
-- ============================================================

-- 1) Perluas CHECK constraint status preorder_orders
alter table public.preorder_orders
  drop constraint if exists preorder_orders_status_check;

alter table public.preorder_orders
  add constraint preorder_orders_status_check
  check (status in ('new', 'waiting_dp', 'dp_verified', 'in_production', 'completed', 'cancelled'));

-- 2) Bucket vault-media: PRIVAT (public = false) + MIME lengkap (foto, audio, video)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'vault-media',
  'vault-media',
  false,
  52428800,
  array[
    'image/jpeg',
    'image/png',
    'image/webp',
    'audio/mpeg',
    'audio/mp3',
    'audio/mp4',
    'audio/x-m4a',
    'audio/aac',
    'audio/ogg',
    'audio/wav',
    'audio/webm',
    'video/mp4',
    'video/webm',
    'video/quicktime',
    'video/x-m4v',
    'video/3gpp'
  ]
)
on conflict (id) do update set
  public = false,
  file_size_limit = 52428800,
  allowed_mime_types = excluded.allowed_mime_types;

-- Hapus akses baca publik pada vault-media (hanya service_role / signed URL / admin)
drop policy if exists "Public Access: Read Vault Media" on storage.objects;
drop policy if exists "Admin Access: Read Vault Media" on storage.objects;

create policy "Admin Access: Read Vault Media"
  on storage.objects for select
  to authenticated
  using (bucket_id = 'vault-media' and public.is_admin());

-- 3) Batasi baca publik product-images agar tidak bisa enumerasi vault/ atau payments/
drop policy if exists "Public read product images" on storage.objects;

create policy "Public read product images"
  on storage.objects for select
  to anon, authenticated
  using (
    bucket_id = 'product-images'
    and name not like 'vault/%'
    and name not like 'payments/%'
  );

-- 4) Perbaiki save_vault_setup: jangan salin WA pembeli ke recipient_whatsapp
create or replace function public.save_vault_setup(
  p_order_id uuid,
  p_pin text,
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
  p_photobooth_config jsonb default '{}'::jsonb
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
  v_pin text;
  v_pin_encrypted text;
  v_moment text;
  v_moment_label text;
  v_skin text;
  v_hook text;
begin
  select *
    into v_order
    from public.preorder_orders
   where id = p_order_id
     for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  v_status := lower(coalesce(v_order.status, ''));

  if v_status = 'cancelled' then
    return jsonb_build_object('ok', false, 'code', 'cancelled');
  end if;

  if v_status not in ('dp_verified', 'in_production', 'in_progress', 'completed', 'paid') then
    return jsonb_build_object('ok', false, 'code', 'dp_required');
  end if;

  if v_order.vault_setup_expires_at is not null
     and v_order.vault_setup_expires_at < v_now then
    return jsonb_build_object('ok', false, 'code', 'expired');
  end if;

  if v_order.vault_locked_at is not null then
    return jsonb_build_object('ok', false, 'code', 'locked');
  end if;

  select id, vault_pin_encrypted
    into v_product_id, v_pin_encrypted
    from public.products
   where order_id = p_order_id
     and coalesce(btrim(vault_pin_encrypted), '') <> ''
   order by case when coalesce(is_catalog, false) then 1 else 0 end,
            created_at nulls last
   limit 1;

  if found then
    v_pin := public.decrypt_vault_pin(v_pin_encrypted);
  elsif v_order.vault_pin_encrypted is not null
        and btrim(v_order.vault_pin_encrypted) <> '' then
    v_pin_encrypted := v_order.vault_pin_encrypted;
    v_pin := public.decrypt_vault_pin(v_pin_encrypted);
  else
    v_pin := btrim(coalesce(p_pin, ''));
    if v_pin !~ '^[0-9]{6}$' then
      return jsonb_build_object('ok', false, 'code', 'invalid_pin');
    end if;
    v_pin_encrypted := public.encrypt_vault_pin(v_pin);
  end if;

  if v_pin is null or v_pin !~ '^[0-9]{6}$' then
    return jsonb_build_object('ok', false, 'code', 'invalid_pin');
  end if;

  v_moment := lower(btrim(coalesce(p_moment, '')));
  if v_moment not in ('birthday', 'anniversary', 'graduation', 'custom') then
    return jsonb_build_object('ok', false, 'code', 'invalid_moment');
  end if;

  v_moment_label := case
    when v_moment = 'custom' then left(btrim(coalesce(p_moment_label, '')), 40)
    else ''
  end;

  v_skin := lower(btrim(coalesce(p_skin, 'noir')));
  if v_skin not in ('noir', 'crayon', 'romance') then
    v_skin := 'noir';
  end if;

  v_hook := lower(btrim(coalesce(p_hook_id, 'gift-box')));
  if v_hook not in ('cake', 'rose', 'graduation', 'gift-box', 'bouquet', 'envelope', 'celebration', 'confetti') then
    v_hook := 'gift-box';
  end if;

  v_photos := coalesce(
    (
      select array_agg(photo)
      from (
        select btrim(unnest_item) as photo
        from unnest(coalesce(p_photos, '{}'::text[])) as unnest_item
        where btrim(coalesce(unnest_item, '')) <> ''
        limit 4
      ) as cleaned
    ),
    '{}'::text[]
  );

  if coalesce(array_length(v_photos, 1), 0) = 0
     and btrim(coalesce(p_foto_vault, '')) <> '' then
    v_photos := array[btrim(p_foto_vault)];
  end if;

  v_theme := lower(btrim(coalesce(p_photobooth_theme, 'cream')));
  if v_theme not in ('cream', 'wine', 'periwinkle', 'crimson', 'blossom', 'midnight', 'sage') then
    v_theme := 'cream';
  end if;

  v_style := case
    when p_letter_style is null or jsonb_typeof(p_letter_style) <> 'object' then '{}'::jsonb
    else p_letter_style
  end;

  v_photobooth_config := case
    when p_photobooth_config is null or jsonb_typeof(p_photobooth_config) <> 'object' then '{}'::jsonb
    else p_photobooth_config
  end;

  update public.preorder_orders
     set personal_message = p_personal_message,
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
         vault_skin = v_skin,
         vault_hook_id = v_hook,
         vault_submitted_at = v_now,
         vault_locked_at = v_now,
         vault_pin_encrypted = v_pin_encrypted
   where id = p_order_id;

  if not exists (select 1 from public.products where order_id = p_order_id) then
    select * into v_catalog
      from public.products
     where id = v_order.product_id
       and coalesce(is_catalog, false) = true
     limit 1;

    v_product_id := 'ORD-' || upper(substr(replace(p_order_id::text, '-', ''), 1, 8));
    while exists (select 1 from public.products where id = v_product_id) loop
      v_suffix := v_suffix + 1;
      v_product_id := 'ORD-' || upper(substr(replace(p_order_id::text, '-', ''), 1, 8)) || '-' || v_suffix::text;
    end loop;

    insert into public.products (
      id,
      order_id,
      nama_produk,
      kategori,
      tier,
      harga,
      bunga,
      deskripsi,
      bahan,
      ukuran,
      nama_pembeli,
      dari,
      pesan_personal,
      foto_produk,
      foto_vault,
      vault_photos,
      vault_photobooth_theme,
      vault_photobooth_config,
      vault_letter_style,
      vault_moment,
      vault_moment_label,
      vault_skin,
      vault_hook_id,
      audio_url,
      audio_durasi,
      vault_audio_message,
      video_url,
      vault_pin_encrypted,
      recipient_whatsapp,
      is_catalog,
      status
    ) values (
      v_product_id,
      p_order_id,
      coalesce(nullif(btrim(v_catalog.nama_produk), ''), nullif(btrim(v_order.product_name), ''), 'Kado Botani A Chapter'),
      coalesce(v_catalog.kategori, ''),
      case
        when lower(coalesce(v_catalog.tier, '')) in ('classic', 'signature', 'masterpiece')
          then lower(v_catalog.tier)
        else 'classic'
      end,
      coalesce(v_catalog.harga, ''),
      coalesce(v_catalog.bunga, ''),
      coalesce(v_catalog.deskripsi, ''),
      coalesce(v_catalog.bahan, ''),
      coalesce(v_catalog.ukuran, ''),
      coalesce(nullif(btrim(v_order.recipient_name), ''), v_order.customer_name),
      coalesce(nullif(btrim(v_order.sender_name), ''), v_order.customer_name),
      p_personal_message,
      coalesce(v_catalog.foto_produk, ''),
      p_foto_vault,
      v_photos,
      v_theme,
      v_photobooth_config,
      v_style,
      v_moment,
      v_moment_label,
      v_skin,
      v_hook,
      p_audio_url,
      p_audio_durasi,
      p_audio_message,
      p_video_url,
      v_pin_encrypted,
      coalesce(nullif(btrim(v_order.recipient_whatsapp), ''), ''),
      false,
      'active'
    );
  end if;

  update public.products
     set pesan_personal = p_personal_message,
         foto_vault = p_foto_vault,
         vault_photos = v_photos,
         vault_photobooth_theme = v_theme,
         vault_photobooth_config = v_photobooth_config,
         vault_letter_style = v_style,
         vault_moment = v_moment,
         vault_moment_label = v_moment_label,
         vault_skin = v_skin,
         vault_hook_id = v_hook,
         audio_url = p_audio_url,
         audio_durasi = p_audio_durasi,
         vault_audio_message = p_audio_message,
         video_url = p_video_url,
         vault_pin_encrypted = case
           when coalesce(btrim(vault_pin_encrypted), '') = '' then v_pin_encrypted
           else vault_pin_encrypted
         end
   where order_id = p_order_id;

  return jsonb_build_object(
    'ok', true,
    'pin', v_pin,
    'moment', v_moment,
    'skin', v_skin,
    'hook_id', v_hook,
    'locked_at', v_now
  );
end;
$$;

revoke all on function public.save_vault_setup(
  uuid, text, text, text, text, integer, text, text, text[], text, jsonb, text, text, text, text, jsonb
) from public, anon, authenticated;

grant execute on function public.save_vault_setup(
  uuid, text, text, text, text, integer, text, text, text[], text, jsonb, text, text, text, text, jsonb
) to service_role;
