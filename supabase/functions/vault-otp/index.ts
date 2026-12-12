import { createClient } from "jsr:@supabase/supabase-js@2";
import { checkDbRateLimit } from "../_shared/rate-limit.ts";

// ============================================================
// A Chapter — Edge Function: vault-otp
// ============================================================
// Satu-satunya pintu untuk membaca isi Memory Vault. Kolom sensitif
// (surat, foto, audio, video, nama penerima) sudah dicabut dari role
// anon, jadi OTP WhatsApp (atau PIN lama untuk arsip) benar-benar
// menjadi gerbang akses — bukan sekadar lapisan UI.
//
// Aksi:
//   { action: "preview", product_id }
//     -> metadata aman + auth_mode ("whatsapp_otp" | "pin" | "none")
//        + masked_whatsapp + cooldown_seconds.
//   { action: "request_otp", product_id }
//     -> buat kode OTP 6 digit, simpan SHA-256 hash (berlaku 5 menit),
//        kirim via Meta WhatsApp Cloud API ke products.recipient_whatsapp.
//   { action: "open", product_id, pin }   -> verifikasi OTP atau PIN
//   { action: "open", product_id, token } -> buka ulang sesi 7 hari
// ============================================================

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const UNLOCK_SECRET = Deno.env.get("VAULT_UNLOCK_SECRET") || SERVICE_ROLE_KEY;

const WHATSAPP_PHONE_NUMBER_ID = (Deno.env.get("WHATSAPP_PHONE_NUMBER_ID") || "").trim();
const WHATSAPP_ACCESS_TOKEN = (Deno.env.get("WHATSAPP_ACCESS_TOKEN") || "").trim();
const WHATSAPP_OTP_TEMPLATE_NAME = (Deno.env.get("WHATSAPP_OTP_TEMPLATE_NAME") || "vault_otp").trim();
const WHATSAPP_OTP_TEMPLATE_LANG = (Deno.env.get("WHATSAPP_OTP_TEMPLATE_LANG") || "id").trim();
const WHATSAPP_API_VERSION = (Deno.env.get("WHATSAPP_API_VERSION") || "v22.0").trim();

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
  "recipient_whatsapp",
  "pesan_personal",
  "foto_vault",
  "vault_photos",
  "vault_photobooth_theme",
  "vault_photobooth_config",
  "vault_letter_style",
  "vault_moment",
  "vault_moment_label",
  "vault_skin",
  "vault_hook_id",
  "audio_url",
  "audio_durasi",
  "vault_audio_message",
  "video_url",
  "vault_pin_hash",
  "vault_secret_clue",
  "vault_secret_word_hash",
  "vault_otp_hash",
  "vault_otp_expires_at",
  "vault_otp_sent_at",
  "pin_attempts",
  "pin_locked_until",
].join(",");

const MAX_ATTEMPTS = 5;
const LOCK_MINUTES = 15;
const OTP_TTL_MS = 5 * 60 * 1000; // 5 menit
const OTP_COOLDOWN_MS = 60 * 1000; // 60 detik antar pengiriman
const UNLOCK_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 hari di perangkat yang sama

// Rate limit per-IP (in-memory). Melindungi preview & percobaan OTP/PIN
// dari enumerasi cepat. Lockout per produk tetap menjadi lapisan utama di DB.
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

function normalizeWhatsAppDigits(raw: unknown): string {
  let digits = String(raw || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("0")) digits = `62${digits.slice(1)}`;
  else if (digits.startsWith("8") && !digits.startsWith("62")) digits = `62${digits}`;
  return digits.length >= 9 && digits.length <= 16 ? digits : "";
}

function maskWhatsApp(digits: string): string {
  if (!digits) return "";
  if (digits.startsWith("62") && digits.length >= 10) {
    const prefix = digits.slice(2, 5);
    const suffix = digits.slice(-4);
    return `+62 ${prefix}-****-${suffix}`;
  }
  const suffix = digits.slice(-4);
  return `+${digits.slice(0, 2)} ****-${suffix}`;
}

type ProductRow = Record<string, unknown>;
type VaultAuthMode = "passphrase" | "whatsapp_otp" | "pin" | "none";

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

function hasSecretWord(product: ProductRow): boolean {
  return Boolean(String(product.vault_secret_word_hash || "").trim());
}

function hasPin(product: ProductRow): boolean {
  return Boolean(String(product.vault_pin_hash || "").trim());
}

function getAuthMode(product: ProductRow): VaultAuthMode {
  if (hasSecretWord(product)) return "passphrase";
  if (normalizeWhatsAppDigits(product.recipient_whatsapp)) return "whatsapp_otp";
  if (hasPin(product)) return "pin";
  return "none";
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

function getRemainingCooldownSeconds(product: ProductRow): number {
  const sentAt = String(product.vault_otp_sent_at || "").trim();
  if (!sentAt) return 0;
  const elapsed = Date.now() - new Date(sentAt).getTime();
  if (!Number.isFinite(elapsed) || elapsed >= OTP_COOLDOWN_MS) return 0;
  return Math.ceil((OTP_COOLDOWN_MS - elapsed) / 1000);
}

function normalizeProductId(value: unknown): string {
  const id = String(value || "").trim().toUpperCase();
  return id.length > 0 && id.length <= 120 ? id : "";
}

async function sendWhatsAppOtp(
  recipientDigits: string,
  otpCode: string
): Promise<{ ok: boolean; error?: string }> {
  if (!WHATSAPP_PHONE_NUMBER_ID || !WHATSAPP_ACCESS_TOKEN) {
    return { ok: false, error: "Layanan WhatsApp OTP belum dikonfigurasi di server." };
  }

  const endpoint = `https://graph.facebook.com/${WHATSAPP_API_VERSION}/${WHATSAPP_PHONE_NUMBER_ID}/messages`;
  const payload = {
    messaging_product: "whatsapp",
    to: recipientDigits,
    type: "template",
    template: {
      name: WHATSAPP_OTP_TEMPLATE_NAME,
      language: { code: WHATSAPP_OTP_TEMPLATE_LANG },
      components: [
        {
          type: "body",
          parameters: [{ type: "text", text: otpCode }],
        },
        {
          type: "button",
          sub_type: "url",
          index: "0",
          parameters: [{ type: "text", text: otpCode }],
        },
      ],
    },
  };

  try {
    const resp = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${WHATSAPP_ACCESS_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      const metaMsg =
        typeof data?.error?.message === "string" ? data.error.message : `HTTP ${resp.status}`;
      console.error("[VAULT_WA_OTP_ERROR]", metaMsg);
      return {
        ok: false,
        error: "Gagal mengirim kode OTP ke WhatsApp. Silakan coba sesaat lagi atau hubungi Concierge.",
      };
    }

    return { ok: true };
  } catch (err) {
    console.error("[VAULT_WA_OTP_FETCH_ERROR]", err instanceof Error ? err.message : "fetch failed");
    return {
      ok: false,
      error: "Tidak dapat terhubung ke layanan WhatsApp. Silakan coba lagi.",
    };
  }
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
  const waDigits = normalizeWhatsAppDigits(product.recipient_whatsapp);
  const locked = isLocked(product);

  const payload: Record<string, unknown> = {
    ok: true,
    product: publicProduct(product),
    auth_mode: authMode,
    has_pin: authMode !== "none",
    has_vault: hasVault(product),
    locked,
    ...(authMode === "passphrase"
      ? {
          secret_clue: String(product.vault_secret_clue || "").trim(),
        }
      : {}),
    ...(authMode === "whatsapp_otp"
      ? {
          masked_whatsapp: maskWhatsApp(waDigits),
          cooldown_seconds: getRemainingCooldownSeconds(product),
        }
      : {}),
  };

  if (authMode === "none") {
    payload.unlocked = true;
    payload.product = await signedVaultProduct(admin, product);
  }

  return json(req, payload);
}

async function handleRequestOtp(
  req: Request,
  admin: ReturnType<typeof createClient>,
  body: Record<string, unknown>
): Promise<Response> {
  const productId = normalizeProductId(body.product_id);
  if (!productId) return json(req, { ok: false, message: "ID produk tidak valid." }, 400);

  const { product, error } = await loadProduct(admin, productId);
  if (error) return json(req, { ok: false, message: "Gagal memuat brankas." }, 500);
  if (!product) return json(req, { ok: false, message: "Brankas tidak ditemukan." }, 404);

  const recipientDigits = normalizeWhatsAppDigits(product.recipient_whatsapp);
  if (!recipientDigits) {
    return json(
      req,
      { ok: false, message: "Produk ini tidak menggunakan verifikasi OTP WhatsApp." },
      400
    );
  }

  if (isLocked(product)) {
    return json(
      req,
      {
        ok: false,
        locked: true,
        message: `Terlalu banyak percobaan salah. Coba lagi dalam ${LOCK_MINUTES} menit.`,
      },
      429
    );
  }

  const cooldown = getRemainingCooldownSeconds(product);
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

  const canonicalId = String(product.id || productId);

  // Maksimal 5 kali kirim OTP per produk dalam 1 jam untuk mencegah spam
  if (!(await checkDbRateLimit(admin, "vault-otp-send", canonicalId, 5, 60 * 60))) {
    return json(
      req,
      {
        ok: false,
        message: "Batas pengiriman kode OTP tercapai. Silakan coba lagi dalam 1 jam atau hubungi Concierge.",
      },
      429
    );
  }

  const otpCode = generateSixDigitOtp();
  const otpHash = await hashSecretCode(canonicalId, otpCode);
  const nowIso = new Date().toISOString();
  const expiresAtIso = new Date(Date.now() + OTP_TTL_MS).toISOString();

  const { error: saveError } = await admin
    .from("products")
    .update({
      vault_otp_hash: otpHash,
      vault_otp_expires_at: expiresAtIso,
      vault_otp_sent_at: nowIso,
    })
    .eq("id", product.id);

  if (saveError) {
    console.error("[VAULT_OTP_ERROR] Could not store OTP hash:", saveError.message);
    return json(req, { ok: false, message: "Gagal menyiapkan kode OTP." }, 500);
  }

  const sendResult = await sendWhatsAppOtp(recipientDigits, otpCode);
  if (!sendResult.ok) {
    // Batalkan hash & cooldown agar pengguna bisa coba lagi setelah masalah selesai
    await admin
      .from("products")
      .update({
        vault_otp_hash: null,
        vault_otp_expires_at: null,
        vault_otp_sent_at: null,
      })
      .eq("id", product.id);

    return json(req, { ok: false, message: sendResult.error }, 502);
  }

  return json(req, {
    ok: true,
    sent: true,
    masked_whatsapp: maskWhatsApp(recipientDigits),
    expires_in: Math.floor(OTP_TTL_MS / 1000),
    cooldown_seconds: Math.floor(OTP_COOLDOWN_MS / 1000),
    message: `Kode OTP 6 digit telah dikirim ke WhatsApp ${maskWhatsApp(recipientDigits)}.`,
  });
}

async function handleOpen(
  req: Request,
  admin: ReturnType<typeof createClient>,
  body: Record<string, unknown>
): Promise<Response> {
  const productId = normalizeProductId(body.product_id);
  if (!productId) return json(req, { ok: false, message: "ID produk tidak valid." }, 400);

  const code = String(body.passphrase ?? body.secret_word ?? body.pin ?? body.otp_code ?? "").trim();
  const token = String(body.token ?? "").trim();
  if (!code && !token) {
    return json(
      req,
      { ok: false, verified: false, message: "Kata rahasia atau kode verifikasi wajib diisi." },
      400
    );
  }

  const { product, error } = await loadProduct(admin, productId);
  if (error) return json(req, { ok: false, verified: false, message: "Gagal memuat brankas." }, 500);
  if (!product) return json(req, { ok: false, verified: false, message: "Brankas tidak ditemukan." }, 404);

  const canonicalId = String(product.id || productId);
  const authMode = getAuthMode(product);

  // Jalur sesi: token HMAC 7 hari, diterbitkan setelah OTP/PIN valid.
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
        {
          ok: false,
          verified: false,
          message:
            authMode === "passphrase"
              ? "Sesi brankas sudah kedaluwarsa. Masukkan kata rahasia kembali."
              : authMode === "whatsapp_otp"
                ? "Sesi brankas sudah kedaluwarsa. Minta kode OTP baru untuk membuka."
                : "Sesi brankas sudah kedaluwarsa. Masukkan PIN kembali.",
        },
        401
      );
    }
  }

  if (authMode === "passphrase") {
    const normalizedWord = normalizeSecretWord(code);
    const wordCount = normalizedWord ? normalizedWord.split(" ").filter(Boolean).length : 0;
    if (!normalizedWord || normalizedWord.length > 60 || wordCount > 3) {
      return json(
        req,
        { ok: false, verified: false, message: "Kata rahasia maksimal 3 kata." },
        400
      );
    }
  } else if (authMode === "whatsapp_otp" && !/^\d{6}$/.test(code)) {
    return json(req, { ok: false, verified: false, message: "Kode OTP harus berupa 6 digit angka." }, 400);
  } else if (authMode === "pin" && !/^\d{4,6}$/.test(code)) {
    return json(req, { ok: false, verified: false, message: "PIN harus berupa 4–6 digit angka." }, 400);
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

  let attempts = Number(product.pin_attempts) || 0;
  if (product.pin_locked_until && !isLocked(product)) attempts = 0;

  let isMatch = false;

  if (authMode === "passphrase") {
    const expectedHash = String(product.vault_secret_word_hash || "").trim();
    const submittedHash = await hashSecretCode(canonicalId, normalizeSecretWord(code));
    isMatch = expectedHash.length === 64 && safeEqual(expectedHash, submittedHash);
  } else if (authMode === "whatsapp_otp") {
    const expectedOtpHash = String(product.vault_otp_hash || "").trim();
    const expiresAtRaw = String(product.vault_otp_expires_at || "").trim();
    const expiresAt = expiresAtRaw ? new Date(expiresAtRaw).getTime() : 0;

    if (!expectedOtpHash || !Number.isFinite(expiresAt) || expiresAt < Date.now()) {
      return json(
        req,
        {
          ok: false,
          verified: false,
          message: "Kode OTP belum diminta atau sudah kedaluwarsa. Klik 'Kirim Kode OTP' terlebih dahulu.",
        },
        400
      );
    }

    const submittedHash = await hashSecretCode(canonicalId, code);
    isMatch = expectedOtpHash.length === 64 && safeEqual(expectedOtpHash, submittedHash);
  } else {
    const expectedHash = String(product.vault_pin_hash || "").trim();
    const submittedHash = await hashSecretCode(canonicalId, code);
    isMatch = expectedHash.length === 64 && safeEqual(expectedHash, submittedHash);
  }

  if (isMatch) {
    if (authMode === "passphrase") {
    const expectedHash = String(product.vault_secret_word_hash || "").trim();
    const submittedHash = await hashSecretCode(canonicalId, normalizeSecretWord(code));
    isMatch = expectedHash.length === 64 && safeEqual(expectedHash, submittedHash);
  } else if (authMode === "whatsapp_otp") {
      // Atomik single-use: hanya berhasil jika hash OTP masih cocok dan belum dipakai request lain
      const { data: consumed, error: consumeError } = await admin.rpc("vault_consume_otp", {
        p_product_id: product.id,
        p_expected_hash: String(product.vault_otp_hash || "").trim(),
      });
      if (consumeError) {
        console.error("[VAULT_OTP_ERROR] Could not consume OTP:", consumeError.message);
        return json(req, { ok: false, verified: false, message: "Gagal menyimpan verifikasi." }, 500);
      }
      if (!consumed) {
        return json(
          req,
          { ok: false, verified: false, message: "Kode OTP sudah digunakan atau kedaluwarsa. Minta kode baru." },
          400
        );
      }
    } else {
      const { error: resetError } = await admin
        .from("products")
        .update({ pin_attempts: 0, pin_locked_until: null })
        .eq("id", product.id);
      if (resetError) {
        console.error("[VAULT_OTP_ERROR] Could not reset attempts:", resetError.message);
        return json(req, { ok: false, verified: false, message: "Gagal menyimpan verifikasi." }, 500);
      }
    }

    return json(req, {
      ok: true,
      verified: true,
      product: await signedVaultProduct(admin, product),
      token: await signUnlockToken(canonicalId),
    });
  }

  // Atomik increment & lockout (SELECT ... FOR UPDATE) untuk mencegah brute-force paralel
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
        : authMode === "passphrase"
          ? "Kata rahasia tidak cocok. Periksa petunjuk di atas lalu coba lagi."
          : authMode === "whatsapp_otp"
            ? "Kode OTP tidak cocok. Periksa kembali pesan WhatsApp dari A Chapter."
            : "PIN tidak cocok. Silakan periksa kembali angka di balik stiker gosok kartu kamu.",
    },
    locked ? 429 : 400
  );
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
  const action = String(body.action || (body.pin || body.otp_code || body.token ? "open" : "preview")).toLowerCase();

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  if (!(await checkDbRateLimit(admin, "vault-otp-ip", clientIp, MAX_REQUESTS_PER_IP, 10 * 60))) {
    return json(req, { ok: false, message: "Terlalu banyak permintaan. Silakan coba lagi nanti." }, 429);
  }

  try {
    if (action === "preview") return await handlePreview(req, admin, body);
    if (action === "request_otp") return await handleRequestOtp(req, admin, body);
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
