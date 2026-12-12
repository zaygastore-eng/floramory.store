-- ============================================================
-- A Chapter — Migration: Atomic RPCs for Vault PIN/OTP Security
-- ============================================================
-- Mencegah race condition (TOCTOU) pada percobaan PIN/OTP paralel
-- dengan row-level lock (SELECT ... FOR UPDATE).
-- ============================================================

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

  if not found then
    return jsonb_build_object('ok', false, 'not_found', true);
  end if;

  if v_locked_until is not null and v_locked_until > v_now then
    return jsonb_build_object(
      'ok', true,
      'locked', true,
      'attempts', v_attempts,
      'attempts_remaining', 0,
      'locked_until', v_locked_until
    );
  end if;

  if v_locked_until is not null and v_locked_until <= v_now then
    v_attempts := 0;
  end if;

  v_next := v_attempts + 1;
  v_locked := v_next >= p_max_attempts;
  v_new_locked_until := case
    when v_locked then v_now + make_interval(mins => p_lock_minutes)
    else null
  end;

  update public.products
     set pin_attempts = v_next,
         pin_locked_until = v_new_locked_until
   where id = p_product_id;

  return jsonb_build_object(
    'ok', true,
    'locked', v_locked,
    'attempts', v_next,
    'attempts_remaining', greatest(0, p_max_attempts - v_next),
    'locked_until', v_new_locked_until
  );
end;
$$;

create or replace function public.vault_consume_otp(
  p_product_id text,
  p_expected_hash text
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_updated integer := 0;
begin
  update public.products
     set pin_attempts = 0,
         pin_locked_until = null,
         vault_otp_hash = null,
         vault_otp_expires_at = null
   where id = p_product_id
     and vault_otp_hash = p_expected_hash
     and (vault_otp_expires_at is null or vault_otp_expires_at >= now());

  get diagnostics v_updated = row_count;
  return v_updated > 0;
end;
$$;

revoke all on function public.vault_record_failed_attempt(text, integer, integer) from public, anon, authenticated;
grant execute on function public.vault_record_failed_attempt(text, integer, integer) to service_role;

revoke all on function public.vault_consume_otp(text, text) from public, anon, authenticated;
grant execute on function public.vault_consume_otp(text, text) to service_role;
