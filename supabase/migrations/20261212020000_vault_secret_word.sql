-- ============================================================
-- A Chapter — Migration: Vault Secret Word (Kata Rahasia)
-- ============================================================
-- Menambahkan sistem kunci Memory Vault berbasis Kata Rahasia
-- (maksimal 3 kata, tidak peka huruf besar/kecil, di-hash SHA-256
-- dengan salt ID produk) beserta Pertanyaan Petunjuk (Clue).
-- Tanpa biaya cetak kartu PIN gosok & tanpa OTP/NIB.
-- ============================================================

alter table public.preorder_orders
  add column if not exists vault_secret_clue text not null default '',
  add column if not exists vault_secret_word_hash text;

alter table public.products
  add column if not exists vault_secret_clue text not null default '',
  add column if not exists vault_secret_word_hash text;

comment on column public.preorder_orders.vault_secret_clue is
  'Pertanyaan petunjuk (clue) yang tampil di layar penerima sebelum membuka Memory Vault.';
comment on column public.preorder_orders.vault_secret_word_hash is
  'Hash SHA-256 dari kata rahasia (maks. 3 kata) yang dinormalisasi; plaintext tidak pernah disimpan.';
comment on column public.products.vault_secret_clue is
  'Pertanyaan petunjuk (clue) untuk membuka brankas Memory Vault.';
comment on column public.products.vault_secret_word_hash is
  'Hash SHA-256 salted per-produk (product_id:normalized_word) untuk verifikasi server-side.';

drop function if exists public.save_vault_setup(
  uuid, text, text, text, text, integer, text, text, text[], text, jsonb, text, text, text, text, jsonb
);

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
  p_photobooth_config jsonb default '{}'::jsonb,
  p_secret_clue text default '',
  p_secret_word text default ''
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
  v_pin text := '';
  v_pin_encrypted text := '';
  v_secret_clue text;
  v_secret_word_norm text;
  v_secret_word_hash text := null;
  v_word_count integer := 0;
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

  -- Normalisasi Kata Rahasia (jika diisi)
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
  else
    -- Fallback ke PIN 6 digit jika mode kata rahasia tidak digunakan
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

  -- Pastikan product tertaut sudah ada agar kita punya canonical product_id untuk salt hash
  select id into v_product_id
    from public.products
   where order_id = p_order_id
   order by case when coalesce(is_catalog, false) then 1 else 0 end,
            created_at nulls last
   limit 1;

  if v_product_id is null then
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

    if v_secret_word_norm <> '' then
      v_secret_word_hash := encode(
        extensions.digest(convert_to(v_product_id || ':' || v_secret_word_norm, 'UTF8'), 'sha256'),
        'hex'
      );
    end if;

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
      vault_secret_clue,
      vault_secret_word_hash,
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
      nullif(v_pin_encrypted, ''),
      v_secret_clue,
      v_secret_word_hash,
      coalesce(nullif(btrim(v_order.recipient_whatsapp), ''), ''),
      false,
      'active'
    );
  else
    if v_secret_word_norm <> '' then
      v_secret_word_hash := encode(
        extensions.digest(convert_to(v_product_id || ':' || v_secret_word_norm, 'UTF8'), 'sha256'),
        'hex'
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
           vault_secret_clue = v_secret_clue,
           vault_secret_word_hash = coalesce(v_secret_word_hash, vault_secret_word_hash),
           vault_pin_encrypted = case
             when v_secret_word_hash is not null then vault_pin_encrypted
             when coalesce(btrim(vault_pin_encrypted), '') = '' then nullif(v_pin_encrypted, '')
             else vault_pin_encrypted
           end
     where id = v_product_id;
  end if;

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
         vault_secret_clue = v_secret_clue,
         vault_secret_word_hash = coalesce(v_secret_word_hash, vault_secret_word_hash),
         vault_pin_encrypted = coalesce(nullif(v_pin_encrypted, ''), vault_pin_encrypted)
   where id = p_order_id;

  return jsonb_build_object(
    'ok', true,
    'pin', v_pin,
    'auth_mode', case when v_secret_word_hash is not null then 'passphrase' else 'pin' end,
    'secret_clue', v_secret_clue,
    'moment', v_moment,
    'skin', v_skin,
    'hook_id', v_hook,
    'locked_at', v_now
  );
end;
$$;

revoke all on function public.save_vault_setup(
  uuid, text, text, text, text, integer, text, text, text[], text, jsonb, text, text, text, text, jsonb, text, text
) from public, anon, authenticated;

grant execute on function public.save_vault_setup(
  uuid, text, text, text, text, integer, text, text, text[], text, jsonb, text, text, text, text, jsonb, text, text
) to service_role;
