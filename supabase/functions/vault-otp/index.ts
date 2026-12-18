import { createClient } from "jsr:@supabase/supabase-js@2";
import { checkDbRateLimit } from "../_shared/rate-limit.ts";
import {
  isValidEmail,
  maskEmail,
  normalizeEmail,
  otpEmailLayout,
  sendCustomerEmail,
} from "../_shared/email.ts";

// ============================================================
// A Chapter — Edge Function: vault-otp
// ============================================================
// Satu-satunya pintu untuk membaca isi Memory Vault penerima.
// Kolom sensitif sudah dicabut dari role anon, sehingga Kata Unik
// (passphrase SHA-256 salted) menjadi gerbang akses server-side.
//
// Aksi:
//   { action: "preview", product_id }
//     -> metadata aman + auth_mode ("passphrase" | "none") + clue + masked email pemulihan
//   { action: "open", product_id, passphrase } -> verifikasi Kata Unik
//   { action: "open", product_id, token }      -> buka ulang sesi 7 hari
//   { action: "request_secret_reset_otp", product_id }
//     -> kirim OTP 6 digit ke email pengirim (Resend) untuk lupa Kata Unik
//   { action: "confirm_secret_reset", product_id, otp_code, secret_clue, secret_word }
//     -> verifikasi OTP email & simpan Kata Unik + Petunjuk baru
// ============================================================

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const UNLOCK_SECRET = Deno.env.get("VAULT_UNLOCK_SECRET") || SERVICE_ROLE_KEY;

const DEFAULT_ORIGIN = "https://www.achapter.my.id";
const ALLOWED_ORIGINS = new Set([
  "https://www.achapter.my.id",
  "https://achapter.my.id",
  "http://localhost:5173",
  "http://localhost:5199",
  "http://localhost:3000",
  "http://127.0.0.1:5173",
  "http://127.0.0.1:5199",
]);

function isAllowedOrigin(origin: string): boolean {
  if (ALLOWED_ORIGINS.has(origin)) return true;
  return /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}

const PRODUCT_SELECT = [
  "id",
  "order_id",
  "nama_produk",
  "tier",
  "harga",
  "deskripsi",
  "foto_produk",
  "foto_qr",
  "is_catalog",
  "status",
  "nama_pembeli",
  "dari",
  "pesan_personal",
  "foto_vault",
  "vault_photos",
  "vault_photobooth_theme",
  "vault_photobooth_config",
  "vault_letter_style",
  "vault_moment",
  "vault_moment_label",
  "vault_opening_note",
  "vault_skin",
  "vault_hook_id",
  "audio_url",
  "audio_durasi",
  "vault_audio_message",
  "video_url",
  "vault_secret_clue",
  "vault_secret_word_hash",
  "pin_attempts",
  "pin_locked_until",
].join(",");

const MAX_ATTEMPTS = 5;
const LOCK_MINUTES = 15;
const EMAIL_OTP_TTL_MS = 10 * 60 * 1000; // 10 menit
const EMAIL_OTP_COOLDOWN_MS = 60 * 1000; // 60 detik
const UNLOCK_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 hari di perangkat yang sama

const MAX_REQUESTS_PER_IP = 40;
const IP_WINDOW_MS = 10 * 60 * 1000;
const ipLimiters = new Map<string, number[]>();

function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get("origin") || "";
  const allowOrigin = isAllowedOrigin(origin) ? origin : DEFAULT_ORIGIN;
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    Vary: "Origin",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
  };
}

function json(req: Request, data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders(req), "Content-Type": "application/json" },
  });
}

function getClientIp(req: Request): string {
  const real = req.headers.get("x-real-ip");
  if (real) return real.replace(/^::ffff:/, "");
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim() || "";
    if (first) return first.replace(/^::ffff:/, "");
  }
  return "unknown";
}

function isIpRateLimited(ip: string): boolean {
  const now = Date.now();
  const events = (ipLimiters.get(ip) || []).filter((t) => now - t < IP_WINDOW_MS);
  if (events.length >= MAX_REQUESTS_PER_IP) {
    ipLimiters.set(ip, events);
    return true;
  }
  events.push(now);
  ipLimiters.set(ip, events);
  return false;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function generateSixDigitOtp(): string {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return String(100000 + (buf[0] % 900000));
}

async function hashSecretCode(productId: string, code: string): Promise<string> {
  const data = new TextEncoder().encode(`${code.trim()}:${productId}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return toHex(new Uint8Array(digest));
}

// Kompatibilitas mundur untuk brankas yang tersimpan sebelum perbaikan urutan salt hash.
async function hashLegacySecretCode(productId: string, code: string): Promise<string> {
  const data = new TextEncoder().encode(`${productId}:${code.trim()}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return toHex(new Uint8Array(digest));
}

async function hmac(payload: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(UNLOCK_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return toBase64Url(new Uint8Array(signature));
}

async function signUnlockToken(productId: string): Promise<string> {
  const expiresAt = Date.now() + UNLOCK_TTL_MS;
  const payload = `${productId}.${expiresAt}`;
  return `${payload}.${await hmac(payload)}`;
}

async function verifyUnlockToken(token: string): Promise<string | null> {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [productId, expiresAtRaw, signature] = parts;
  const expiresAt = Number(expiresAtRaw);
  if (!productId || !Number.isFinite(expiresAt) || expiresAt < Date.now()) return null;
  const expected = await hmac(`${productId}.${expiresAtRaw}`);
  return safeEqual(expected, signature) ? productId : null;
}

type ProductRow = Record<string, unknown>;
type VaultAuthMode = "passphrase" | "none";

function publicProduct(product: ProductRow): Record<string, unknown> {
  return {
    id: product.id,
    nama_produk: product.nama_produk,
    tier: product.tier,
    harga: product.harga,
    deskripsi: product.deskripsi,
    foto_produk: product.foto_produk,
    foto_qr: product.foto_qr,
    is_catalog: product.is_catalog,
    nama_pembeli: product.nama_pembeli,
    dari: product.dari,
    vault_moment: product.vault_moment ?? null,
    vault_moment_label: product.vault_moment_label ?? "",
    vault_opening_note: product.vault_opening_note ?? "",
    vault_skin: product.vault_skin ?? "noir",
    vault_hook_id: product.vault_hook_id ?? "gift-box",
  };
}

function vaultProduct(product: ProductRow): Record<string, unknown> {
  return {
    ...publicProduct(product),
    pesan_personal: product.pesan_personal,
    foto_vault: product.foto_vault,
    vault_photos: Array.isArray(product.vault_photos) ? product.vault_photos : [],
    vault_photobooth_theme: product.vault_photobooth_theme,
    vault_photobooth_config:
      product.vault_photobooth_config && typeof product.vault_photobooth_config === "object"
        ? product.vault_photobooth_config
        : {},
    vault_letter_style: product.vault_letter_style,
    audio_url: product.audio_url,
    audio_durasi: product.audio_durasi,
    vault_audio_message: product.vault_audio_message,
    video_url: product.video_url,
  };
}

function getAuthMode(product: ProductRow): VaultAuthMode {
  return String(product.vault_secret_word_hash || "").trim() ? "passphrase" : "none";
}

function normalizeSecretWord(value: unknown): string {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function hasVault(product: ProductRow): boolean {
  const photos = Array.isArray(product.vault_photos) ? product.vault_photos.length : 0;
  return Boolean(
    String(product.foto_vault || "").trim() ||
      photos > 0 ||
      String(product.audio_url || "").trim() ||
      String(product.video_url || "").trim() ||
      String(product.pesan_personal || "").trim()
  );
}

function isLocked(product: ProductRow): boolean {
  const lockedUntil = String(product.pin_locked_until || "").trim();
  if (!lockedUntil) return false;
  const timestamp = new Date(lockedUntil).getTime();
  return Number.isFinite(timestamp) && timestamp > Date.now();
}

function normalizeProductId(value: unknown): string {
  const id = String(value || "").trim().toUpperCase();
  return id.length > 0 && id.length <= 120 ? id : "";
}

async function signVaultMediaUrl(
  admin: ReturnType<typeof createClient>,
  rawUrl: unknown,
  expiresInSeconds = 7200
): Promise<string> {
  const urlStr = String(rawUrl || "").trim();
  if (!urlStr || !SUPABASE_URL) return urlStr;
  try {
    const parsed = new URL(urlStr);
    const supabaseHost = new URL(SUPABASE_URL).host;
    if (parsed.host !== supabaseHost) return urlStr;
    const match = parsed.pathname.match(
      /^\/storage\/v1\/object\/(?:public|sign)\/(vault-media|product-images)\/(.+)$/
    );
    if (!match) return urlStr;
    const [, bucket, objectPath] = match;
    if (bucket !== "vault-media" && !objectPath.startsWith("vault/")) return urlStr;
    const { data, error } = await admin.storage
      .from(bucket)
      .createSignedUrl(decodeURIComponent(objectPath), expiresInSeconds);
    if (error || !data?.signedUrl) return urlStr;
    return data.signedUrl;
  } catch {
    return urlStr;
  }
}

async function signedVaultProduct(
  admin: ReturnType<typeof createClient>,
  product: ProductRow
): Promise<Record<string, unknown>> {
  const base = vaultProduct(product);
  const [fotoVault, audioUrl, videoUrl, vaultPhotos] = await Promise.all([
    signVaultMediaUrl(admin, base.foto_vault),
    signVaultMediaUrl(admin, base.audio_url),
    signVaultMediaUrl(admin, base.video_url),
    Array.isArray(base.vault_photos)
      ? Promise.all(base.vault_photos.map((u) => signVaultMediaUrl(admin, u)))
      : Promise.resolve([]),
  ]);
  return {
    ...base,
    foto_vault: fotoVault,
    audio_url: audioUrl,
    video_url: videoUrl,
    vault_photos: vaultPhotos,
  };
}

async function loadProduct(
  admin: ReturnType<typeof createClient>,
  productId: string
): Promise<{ product: ProductRow | null; error: boolean }> {
  const { data, error } = await admin
    .from("products")
    .select(PRODUCT_SELECT)
    .eq("id", productId)
    .eq("status", "active")
    .is("deleted_at", null)
    .maybeSingle();

  if (error) {
    console.error("[VAULT_OTP_ERROR] Could not load product:", error.message);
    return { product: null, error: true };
  }
  return { product: (data as ProductRow | null) ?? null, error: false };
}

async function loadLinkedOrder(
  admin: ReturnType<typeof createClient>,
  orderId: unknown
): Promise<Record<string, unknown> | null> {
  const cleanOrderId = String(orderId || "").trim();
  if (!cleanOrderId) return null;
  const { data, error } = await admin
    .from("preorder_orders")
    .select(
      "id,order_number,status,customer_email,vault_email_otp_hash,vault_email_otp_expires_at,vault_email_otp_sent_at,vault_email_otp_attempts,vault_email_otp_locked_until,vault_email_otp_purpose"
    )
    .eq("id", cleanOrderId)
    .maybeSingle();
  if (error || !data) return null;
  if (String(data.status || "").toLowerCase() === "cancelled") return null;
  return data as Record<string, unknown>;
}

function isOrderEmailOtpLocked(order: Record<string, unknown>): boolean {
  const lockedUntil = String(order.vault_email_otp_locked_until || "").trim();
  if (!lockedUntil) return false;
  const ts = new Date(lockedUntil).getTime();
  return Number.isFinite(ts) && ts > Date.now();
}

function getOrderEmailOtpCooldownSeconds(order: Record<string, unknown>): number {
  const sentAt = String(order.vault_email_otp_sent_at || "").trim();
  if (!sentAt) return 0;
  const elapsed = Date.now() - new Date(sentAt).getTime();
  if (!Number.isFinite(elapsed) || elapsed >= EMAIL_OTP_COOLDOWN_MS) return 0;
  return Math.ceil((EMAIL_OTP_COOLDOWN_MS - elapsed) / 1000);
}

async function handlePreview(
  req: Request,
  admin: ReturnType<typeof createClient>,
  body: Record<string, unknown>
): Promise<Response> {
  const productId = normalizeProductId(body.product_id);
  if (!productId) return json(req, { ok: false, message: "ID produk tidak valid." }, 400);

  const { product, error } = await loadProduct(admin, productId);
  if (error) return json(req, { ok: false, message: "Gagal memuat brankas." }, 500);
  if (!product) return json(req, { ok: false, message: "Brankas tidak ditemukan." }, 404);

  const authMode = getAuthMode(product);
  const locked = isLocked(product);

  let hasRecoveryEmail = false;
  let maskedRecoveryEmail = "";
  let recoveryCooldownSeconds = 0;
  if (authMode === "passphrase" && product.order_id) {
    const linkedOrder = await loadLinkedOrder(admin, product.order_id);
    if (linkedOrder) {
      const email = normalizeEmail(linkedOrder.customer_email);
      if (isValidEmail(email)) {
        hasRecoveryEmail = true;
        maskedRecoveryEmail = maskEmail(email);
        recoveryCooldownSeconds = getOrderEmailOtpCooldownSeconds(linkedOrder);
      }
    }
  }

  const payload: Record<string, unknown> = {
    ok: true,
    product: publicProduct(product),
    auth_mode: authMode,
    has_vault: hasVault(product),
    locked,
    ...(authMode === "passphrase"
      ? {
          secret_clue: String(product.vault_secret_clue || "").trim(),
          has_recovery_email: hasRecoveryEmail,
          masked_recovery_email: maskedRecoveryEmail,
          recovery_cooldown_seconds: recoveryCooldownSeconds,
        }
      : {}),
  };

  if (authMode === "none") {
    payload.unlocked = true;
    payload.product = await signedVaultProduct(admin, product);
  }

  return json(req, payload);
}

async function handleOpen(
  req: Request,
  admin: ReturnType<typeof createClient>,
  body: Record<string, unknown>
): Promise<Response> {
  const productId = normalizeProductId(body.product_id);
  if (!productId) return json(req, { ok: false, message: "ID produk tidak valid." }, 400);

  const code = String(body.passphrase ?? body.secret_word ?? "").trim();
  const token = String(body.token ?? "").trim();
  if (!code && !token) {
    return json(
      req,
      { ok: false, verified: false, message: "Kata unik pembuka brankas wajib diisi." },
      400
    );
  }

  const { product, error } = await loadProduct(admin, productId);
  if (error) return json(req, { ok: false, verified: false, message: "Gagal memuat brankas." }, 500);
  if (!product) return json(req, { ok: false, verified: false, message: "Brankas tidak ditemukan." }, 404);

  const canonicalId = String(product.id || productId);

  if (token) {
    const tokenProductId = await verifyUnlockToken(token);
    if (tokenProductId && tokenProductId === canonicalId) {
      return json(req, {
        ok: true,
        verified: true,
        product: await signedVaultProduct(admin, product),
        token: await signUnlockToken(canonicalId),
      });
    }
    if (!code) {
      return json(
        req,
        { ok: false, verified: false, message: "Sesi brankas sudah kedaluwarsa. Masukkan kata unik kembali." },
        401
      );
    }
  }

  const normalizedWord = normalizeSecretWord(code);
  const wordCount = normalizedWord ? normalizedWord.split(" ").filter(Boolean).length : 0;
  if (!normalizedWord || normalizedWord.length > 60 || wordCount > 3) {
    return json(
      req,
      { ok: false, verified: false, message: "Kata unik maksimal 3 kata." },
      400
    );
  }

  if (isLocked(product)) {
    return json(
      req,
      {
        ok: false,
        verified: false,
        locked: true,
        message: `Terlalu banyak percobaan salah. Coba lagi dalam ${LOCK_MINUTES} menit.`,
      },
      429
    );
  }

  const expectedHash = String(product.vault_secret_word_hash || "").trim();
  const [submittedHash, legacyHash] = await Promise.all([
    hashSecretCode(canonicalId, normalizedWord),
    hashLegacySecretCode(canonicalId, normalizedWord),
  ]);
  const isMatch =
    expectedHash.length === 64 &&
    (safeEqual(expectedHash, submittedHash) || safeEqual(expectedHash, legacyHash));

  if (isMatch) {
    const { error: resetError } = await admin
      .from("products")
      .update({ pin_attempts: 0, pin_locked_until: null })
      .eq("id", product.id);
    if (resetError) {
      console.error("[VAULT_OTP_ERROR] Could not reset attempts:", resetError.message);
      return json(req, { ok: false, verified: false, message: "Gagal menyimpan verifikasi." }, 500);
    }

    return json(req, {
      ok: true,
      verified: true,
      product: await signedVaultProduct(admin, product),
      token: await signUnlockToken(canonicalId),
    });
  }

  const { data: attemptResult, error: attemptError } = await admin.rpc("vault_record_failed_attempt", {
    p_product_id: product.id,
    p_max_attempts: MAX_ATTEMPTS,
    p_lock_minutes: LOCK_MINUTES,
  });

  if (attemptError) {
    console.error("[VAULT_OTP_ERROR] Could not update attempts:", attemptError.message);
    return json(req, { ok: false, verified: false, message: "Gagal mencatat percobaan verifikasi." }, 500);
  }

  const locked = Boolean((attemptResult as Record<string, unknown> | null)?.locked);
  const attemptsRemaining = Number((attemptResult as Record<string, unknown> | null)?.attempts_remaining ?? 0);

  return json(
    req,
    {
      ok: false,
      verified: false,
      locked,
      attemptsRemaining: Math.max(0, attemptsRemaining),
      message: locked
        ? `Terlalu banyak percobaan salah. Brankas terkunci ${LOCK_MINUTES} menit.`
        : "Kata unik tidak cocok. Periksa petunjuk di atas lalu coba lagi.",
    },
    locked ? 429 : 400
  );
}

async function handleRequestSecretResetOtp(
  req: Request,
  admin: ReturnType<typeof createClient>,
  body: Record<string, unknown>
): Promise<Response> {
  const productId = normalizeProductId(body.product_id);
  if (!productId) return json(req, { ok: false, message: "ID produk tidak valid." }, 400);

  const { product, error } = await loadProduct(admin, productId);
  if (error) return json(req, { ok: false, message: "Gagal memuat brankas." }, 500);
  if (!product) return json(req, { ok: false, message: "Brankas tidak ditemukan." }, 404);

  if (getAuthMode(product) !== "passphrase") {
    return json(req, { ok: false, message: "Brankas ini tidak menggunakan mode Kata Unik." }, 400);
  }

  const linkedOrder = await loadLinkedOrder(admin, product.order_id);
  if (!linkedOrder) {
    return json(
      req,
      { ok: false, no_email: true, message: "Email pemulihan belum tersedia untuk brankas ini. Hubungi Concierge." },
      400
    );
  }

  const customerEmail = normalizeEmail(linkedOrder.customer_email);
  if (!isValidEmail(customerEmail)) {
    return json(
      req,
      {
        ok: false,
        no_email: true,
        message: "Email pengirim belum terdaftar untuk pesanan ini. Hubungi Concierge WhatsApp untuk mendaftarkannya.",
      },
      400
    );
  }

  if (isOrderEmailOtpLocked(linkedOrder)) {
    return json(
      req,
      {
        ok: false,
        locked: true,
        message: `Terlalu banyak percobaan OTP salah. Coba lagi dalam ${LOCK_MINUTES} menit.`,
      },
      429
    );
  }

  const cooldown = getOrderEmailOtpCooldownSeconds(linkedOrder);
  if (cooldown > 0) {
    return json(
      req,
      {
        ok: false,
        cooldown_seconds: cooldown,
        message: `Tunggu ${cooldown} detik sebelum meminta kode OTP baru.`,
      },
      429
    );
  }

  const orderId = String(linkedOrder.id);
  if (!(await checkDbRateLimit(admin, "vault-email-otp-send", orderId, 5, 60 * 60))) {
    return json(
      req,
      {
        ok: false,
        message: "Batas pengiriman OTP email tercapai (maks. 5× per jam). Coba lagi nanti atau hubungi Concierge.",
      },
      429
    );
  }

  const otpCode = generateSixDigitOtp();
  const otpHash = await hashSecretCode(orderId, otpCode);
  const nowIso = new Date().toISOString();
  const expiresAtIso = new Date(Date.now() + EMAIL_OTP_TTL_MS).toISOString();

  const { error: saveOtpError } = await admin
    .from("preorder_orders")
    .update({
      vault_email_otp_hash: otpHash,
      vault_email_otp_expires_at: expiresAtIso,
      vault_email_otp_sent_at: nowIso,
      vault_email_otp_purpose: "reset_secret_word",
    })
    .eq("id", orderId);

  if (saveOtpError) {
    console.error("[VAULT_EMAIL_OTP_SAVE_ERROR]", saveOtpError.message);
    return json(req, { ok: false, message: "Gagal menyiapkan kode OTP email." }, 500);
  }

  const orderNumber = String(linkedOrder.order_number || orderId.slice(0, 8).toUpperCase());
  const sendRes = await sendCustomerEmail(
    customerEmail,
    `Kode OTP Reset Kata Unik Memory Vault (#${orderNumber})`,
    otpEmailLayout({
      code: otpCode,
      purposeTitle: "Reset Kata Unik Memory Vault",
      purposeDescription:
        "Ada permintaan reset Kata Unik untuk Memory Vault Anda. Masukkan kode OTP 6 digit di bawah ini untuk membuat Kata Unik dan petunjuk baru.",
      orderRef: orderNumber,
      expiresMinutes: Math.round(EMAIL_OTP_TTL_MS / 60_000),
    })
  );

  if (!sendRes.ok) {
    await admin
      .from("preorder_orders")
      .update({
        vault_email_otp_hash: null,
        vault_email_otp_expires_at: null,
        vault_email_otp_sent_at: null,
        vault_email_otp_purpose: "",
      })
      .eq("id", orderId);
    return json(req, { ok: false, message: sendRes.error || "Gagal mengirim email OTP." }, 502);
  }

  const masked = maskEmail(customerEmail);
  return json(req, {
    ok: true,
    sent: true,
    masked_email: masked,
    cooldown_seconds: Math.floor(EMAIL_OTP_COOLDOWN_MS / 1000),
    expires_in: Math.floor(EMAIL_OTP_TTL_MS / 1000),
    message: `Kode OTP 6 digit telah dikirim ke email pengirim (${masked}).`,
  });
}

async function handleConfirmSecretReset(
  req: Request,
  admin: ReturnType<typeof createClient>,
  body: Record<string, unknown>
): Promise<Response> {
  const productId = normalizeProductId(body.product_id);
  if (!productId) return json(req, { ok: false, message: "ID produk tidak valid." }, 400);

  const otpCode = String(body.otp_code || "").replace(/\D/g, "");
  if (!/^\d{6}$/.test(otpCode)) {
    return json(req, { ok: false, message: "Kode OTP harus berupa 6 digit angka." }, 400);
  }

  const secretClue = String(body.secret_clue || "").trim().slice(0, 120);
  const normalizedWord = normalizeSecretWord(body.secret_word);
  const wordCount = normalizedWord ? normalizedWord.split(" ").filter(Boolean).length : 0;
  if (secretClue.length < 3) {
    return json(req, { ok: false, message: "Tuliskan pertanyaan petunjuk (clue) minimal 3 karakter." }, 422);
  }
  if (normalizedWord.length < 4 || normalizedWord.length > 60) {
    return json(req, { ok: false, message: "Kata unik baru harus terdiri dari 4–60 karakter." }, 422);
  }
  if (wordCount > 3) {
    return json(req, { ok: false, message: "Kata unik maksimal 3 kata." }, 422);
  }

  const { product, error } = await loadProduct(admin, productId);
  if (error) return json(req, { ok: false, message: "Gagal memuat brankas." }, 500);
  if (!product) return json(req, { ok: false, message: "Brankas tidak ditemukan." }, 404);

  const linkedOrder = await loadLinkedOrder(admin, product.order_id);
  if (!linkedOrder) {
    return json(req, { ok: false, message: "Pesanan terkait brankas tidak ditemukan." }, 404);
  }

  if (isOrderEmailOtpLocked(linkedOrder)) {
    return json(
      req,
      {
        ok: false,
        locked: true,
        message: `Terlalu banyak percobaan OTP salah. Coba lagi dalam ${LOCK_MINUTES} menit.`,
      },
      429
    );
  }

  const orderId = String(linkedOrder.id);
  const expectedHash = String(linkedOrder.vault_email_otp_hash || "").trim();
  const storedPurpose = String(linkedOrder.vault_email_otp_purpose || "").trim();
  const expiresAtRaw = String(linkedOrder.vault_email_otp_expires_at || "").trim();
  const expiresAt = expiresAtRaw ? new Date(expiresAtRaw).getTime() : 0;

  if (
    !expectedHash ||
    storedPurpose !== "reset_secret_word" ||
    !Number.isFinite(expiresAt) ||
    expiresAt < Date.now()
  ) {
    return json(
      req,
      { ok: false, message: "Kode OTP belum diminta atau sudah kedaluwarsa. Klik 'Kirim Kode OTP' terlebih dahulu." },
      400
    );
  }

  const submittedHash = await hashSecretCode(orderId, otpCode);
  if (expectedHash.length !== 64 || !safeEqual(expectedHash, submittedHash)) {
    const { data: failResult } = await admin.rpc("vault_email_otp_record_failure", {
      p_order_id: orderId,
      p_max_attempts: MAX_ATTEMPTS,
      p_lock_minutes: LOCK_MINUTES,
    });
    const locked = Boolean((failResult as Record<string, unknown> | null)?.locked);
    const remaining = Number((failResult as Record<string, unknown> | null)?.attempts_remaining ?? 0);
    return json(
      req,
      {
        ok: false,
        locked,
        attemptsRemaining: Math.max(0, remaining),
        message: locked
          ? `Terlalu banyak percobaan OTP salah. Coba lagi dalam ${LOCK_MINUTES} menit.`
          : `Kode OTP tidak cocok. Sisa ${Math.max(0, remaining)} percobaan.`,
      },
      locked ? 429 : 400
    );
  }

  const { data: consumed, error: consumeError } = await admin.rpc("vault_email_otp_consume", {
    p_order_id: orderId,
    p_expected_hash: expectedHash,
    p_expected_purpose: "reset_secret_word",
  });
  if (consumeError) {
    console.error("[VAULT_EMAIL_OTP_CONSUME_ERROR]", consumeError.message);
    return json(req, { ok: false, message: "Gagal memverifikasi kode OTP." }, 500);
  }
  if (!consumed) {
    return json(req, { ok: false, message: "Kode OTP sudah digunakan atau kedaluwarsa. Minta kode baru." }, 400);
  }

  const { data: resetData, error: resetError } = await admin.rpc("vault_reset_secret_word_by_order", {
    p_order_id: orderId,
    p_secret_clue: secretClue,
    p_secret_word: normalizedWord,
  });
  if (resetError || (resetData as Record<string, unknown> | null)?.ok !== true) {
    console.error("[VAULT_RESET_SECRET_ERROR]", resetError?.message || JSON.stringify(resetData));
    return json(req, { ok: false, message: "Gagal memperbarui Kata Unik brankas." }, 500);
  }

  return json(req, {
    ok: true,
    secret_clue: secretClue,
    message: "Kata Unik berhasil diperbarui! Silakan masukkan Kata Unik baru Anda untuk membuka brankas.",
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(req) });
  }
  if (req.method !== "POST") {
    return json(req, { ok: false, message: "Method tidak diizinkan." }, 405);
  }
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
    return json(req, { ok: false, message: "Server belum dikonfigurasi dengan benar." }, 500);
  }

  const clientIp = getClientIp(req);
  if (isIpRateLimited(clientIp)) {
    return json(req, { ok: false, message: "Terlalu banyak permintaan. Silakan coba lagi nanti." }, 429);
  }

  let payload: unknown;
  try {
    payload = await req.json();
  } catch {
    return json(req, { ok: false, message: "Format data tidak valid." }, 400);
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return json(req, { ok: false, message: "Format data tidak valid." }, 400);
  }

  const body = payload as Record<string, unknown>;
  const action = String(body.action || (body.passphrase || body.secret_word || body.token ? "open" : "preview")).toLowerCase();

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  if (!(await checkDbRateLimit(admin, "vault-otp-ip", clientIp, MAX_REQUESTS_PER_IP, 10 * 60))) {
    return json(req, { ok: false, message: "Terlalu banyak permintaan. Silakan coba lagi nanti." }, 429);
  }

  try {
    if (action === "preview") return await handlePreview(req, admin, body);
    if (action === "request_secret_reset_otp") return await handleRequestSecretResetOtp(req, admin, body);
    if (action === "confirm_secret_reset") return await handleConfirmSecretReset(req, admin, body);
    if (action === "open" || action === "verify") return await handleOpen(req, admin, body);
    return json(req, { ok: false, message: "Aksi tidak dikenal." }, 400);
  } catch (error) {
    console.error(
      "[VAULT_OTP_ERROR]",
      error instanceof Error ? error.message : "Unexpected error."
    );
    return json(req, { ok: false, message: "Gagal memproses verifikasi brankas." }, 500);
  }
});
