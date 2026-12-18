import { createClient } from "jsr:@supabase/supabase-js@2";
import { checkDbRateLimit } from "../_shared/rate-limit.ts";
import {
  emailLayout,
  escapeHtml,
  isValidEmail,
  maskEmail,
  normalizeEmail,
  otpEmailLayout,
  sendAdminEmail,
  sendCustomerEmail,
} from "../_shared/email.ts";

// ============================================================
// A Chapter — Edge Function: vault-setup
// ============================================================
// Konsol privat pengirim untuk mengisi Memory Vault.
//
// Keamanan:
//   - Link memakai `vault_setup_token` acak (64 hex) yang terpisah
//     dari order id. Link lama berbasis UUID tetap diterima agar
//     tautan yang sudah beredar tidak langsung mati.
//   - Token punya masa berlaku (`vault_setup_expires_at`).
//   - Setelah penyimpanan pertama, `vault_locked_at` diisi dan semua
//     perubahan berikutnya ditolak (423) sampai admin membuka kunci.
//   - URL media divalidasi: hanya folder vault pesanan ini di Supabase
//     Storage atau penyedia embed yang dikenal (Spotify/YouTube/Drive).
//   - Kata Unik disimpan sebagai SHA-256 salted hash oleh fungsi save_vault_setup.
// ============================================================

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";

const ORDER_ID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SETUP_TOKEN_REGEX = /^[A-Za-z0-9_-]{16,80}$/;

const PHOTO_MAX_BYTES = 10 * 1024 * 1024; // 10 MB
const AUDIO_MAX_BYTES = 25 * 1024 * 1024; // 25 MB
const VIDEO_MAX_BYTES = 50 * 1024 * 1024; // 50 MB
const MAX_URL_LENGTH = 2048;
const MAX_MESSAGE_LENGTH = 2000;

const PHOTO_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const PHOTO_EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};
const AUDIO_EXTENSIONS: Record<string, string> = {
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/mp4": "m4a",
  "audio/x-m4a": "m4a",
  "audio/ogg": "ogg",
  "audio/wav": "wav",
  "audio/webm": "webm",
  "audio/aac": "aac",
};
const VIDEO_EXTENSIONS: Record<string, string> = {
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
  "video/x-m4v": "m4v",
  "video/3gpp": "3gp",
};

function inferMimeType(fileName: string, mimeType: string, fileType: string): string {
  const cleanMime = (mimeType || "").toLowerCase().trim();
  if (cleanMime && cleanMime !== "application/octet-stream") {
    return cleanMime;
  }
  const ext = fileName.slice(fileName.lastIndexOf(".") + 1).toLowerCase();
  const map: Record<string, string> = {
    mp4: "video/mp4",
    mov: "video/quicktime",
    webm: "video/webm",
    m4v: "video/x-m4v",
    "3gp": "video/3gpp",
    mp3: "audio/mpeg",
    m4a: "audio/mp4",
    ogg: "audio/ogg",
    wav: "audio/wav",
    aac: "audio/aac",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
  };
  if (map[ext]) return map[ext];
  if (fileType === "video") return "video/mp4";
  if (fileType === "audio") return "audio/mpeg";
  if (fileType === "photo") return "image/jpeg";
  return cleanMime;
}

const EMBED_HOSTS = new Set([
  "open.spotify.com",
  "spotify.com",
  "www.youtube.com",
  "youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtu.be",
  "www.youtube-nocookie.com",
  "youtube-nocookie.com",
  "drive.google.com",
]);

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

const ORDER_SELECT = [
  "id",
  "order_number",
  "group_id",
  "group_number",
  "group_item_index",
  "group_item_count",
  "nuansa",
  "inisial",
  "customer_name",
  "customer_email",
  "recipient_name",
  "sender_name",
  "product_name",
  "personal_message",
  "foto_vault",
  "vault_photos",
  "vault_photobooth_theme",
  "vault_photobooth_config",
  "vault_letter_style",
  "audio_url",
  "audio_durasi",
  "vault_audio_message",
  "video_url",
  "video_addon",
  "vault_moment",
  "vault_moment_label",
  "vault_opening_note",
  "vault_skin",
  "vault_hook_id",
  "status",
  "vault_submitted_at",
  "vault_secret_clue",
  "vault_secret_word_hash",
  "vault_email_otp_hash",
  "vault_email_otp_expires_at",
  "vault_email_otp_sent_at",
  "vault_email_otp_attempts",
  "vault_email_otp_locked_until",
  "vault_email_otp_purpose",
  "vault_setup_token",
  "vault_setup_expires_at",
  "vault_locked_at",
  "dp_verified_at",
].join(",");

// Status pesanan yang sudah lolos verifikasi DP 50%.
const DP_VERIFIED_STATUSES = new Set([
  "dp_verified",
  "in_production",
  "in_progress",
  "completed",
  "paid",
]);

// Status pesanan yang masih memperbolehkan pelanggan membuka kunci & edit isi Memory Vault
// via OTP Email (sebelum status selesai / completed).
const EDITABLE_VAULT_STATUSES = new Set([
  "dp_verified",
  "in_production",
  "in_progress",
]);

const EMAIL_OTP_TTL_MS = 10 * 60 * 1000; // 10 menit
const EMAIL_OTP_COOLDOWN_MS = 60 * 1000; // 60 detik antar pengiriman
const EMAIL_OTP_MAX_ATTEMPTS = 5;
const EMAIL_OTP_LOCK_MINUTES = 15;

const PHOTOBOOTH_THEMES = new Set([
  "cream",
  "wine",
  "periwinkle",
  "crimson",
  "blossom",
  "midnight",
  "sage",
]);
const PHOTOBOOTH_LAYOUTS = new Set(["strip-1x4", "grid-2x2", "strip-1x3", "strip-1x2"]);
const PHOTOBOOTH_FILTERS = new Set([
  "original",
  "warm-film",
  "soft-glow",
  "rosy-pastel",
  "vintage-sepia",
  "noir-bw",
]);
const PHOTOBOOTH_PATTERNS = new Set([
  "solid",
  "lace-atelier",
  "gingham-blush",
  "gingham-sky",
  "polka-cream",
  "film-analog",
  "gradient-rose",
  "gradient-midnight",
]);
const PHOTOBOOTH_STICKER_PACKS = new Set([
  "none",
  "coquette-bows",
  "starry-sparkle",
  "botanical-flora",
  "birthday-party",
  "sweet-hearts",
  "graduation-cap",
]);
const HEX_COLOR_REGEX = /^#[0-9A-Fa-f]{6}$/;
const LETTER_FONTS = new Set(["parisienne", "cinzel", "cormorant", "sans"]);
const LETTER_SIZES = new Set(["sm", "md", "lg", "xl"]);
const LETTER_ALIGNS = new Set(["left", "center", "right"]);
const LETTER_COLORS = new Set(["#531B21", "#2A2523", "#783642"]);
const MAX_VAULT_PHOTOS = 4;

// Celebration mode. Vault baru wajib punya momen; vault lama yang
// tersimpan sebelum migrasi tetap `null` dan dirender sebagai arsip.
const VAULT_MOMENTS = new Set(["birthday", "anniversary", "graduation", "custom"]);
const VAULT_SKINS = new Set(["noir", "crayon", "romance"]);
const VAULT_HOOKS = new Set([
  "cake",
  "rose",
  "graduation",
  "gift-box",
  "bouquet",
  "envelope",
  "celebration",
  "confetti",
]);
const MAX_MOMENT_LABEL = 40;

// Rate limit per-IP (in-memory) untuk mencegah penyalahgunaan token.
const MAX_REQUESTS_PER_IP = 60;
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

function cleanText(value: unknown, maxLength: number): string {
  return String(value || "").trim().slice(0, maxLength);
}

function generateEmailOtpCode(): string {
  const buffer = new Uint32Array(1);
  crypto.getRandomValues(buffer);
  return String(100_000 + (buffer[0] % 900_000));
}

function isLocked(order: Record<string, unknown>): boolean {
  return Boolean(order.vault_locked_at);
}

function isDpVerified(order: Record<string, unknown>): boolean {
  const status = String(order.status || "").trim().toLowerCase();
  return DP_VERIFIED_STATUSES.has(status);
}

function canEditVaultContent(order: Record<string, unknown>): boolean {
  const status = String(order.status || "").trim().toLowerCase();
  return EDITABLE_VAULT_STATUSES.has(status);
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function hashEmailOtp(orderId: string, code: string): Promise<string> {
  const data = new TextEncoder().encode(`${code.trim()}:${orderId}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return toHex(new Uint8Array(digest));
}

function isEmailOtpLocked(order: Record<string, unknown>): boolean {
  const lockedUntil = String(order.vault_email_otp_locked_until || "").trim();
  if (!lockedUntil) return false;
  const ts = new Date(lockedUntil).getTime();
  return Number.isFinite(ts) && ts > Date.now();
}

function getEmailOtpCooldownSeconds(order: Record<string, unknown>): number {
  const sentAt = String(order.vault_email_otp_sent_at || "").trim();
  if (!sentAt) return 0;
  const elapsed = Date.now() - new Date(sentAt).getTime();
  if (!Number.isFinite(elapsed) || elapsed >= EMAIL_OTP_COOLDOWN_MS) return 0;
  return Math.ceil((EMAIL_OTP_COOLDOWN_MS - elapsed) / 1000);
}

/**
 * Sanitasi gaya surat. Hanya nilai yang dikenal yang disimpan, agar
 * tidak ada CSS/HTML liar yang ikut ke halaman penerima.
 */
function cleanLetterStyle(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const raw = value as Record<string, unknown>;
  const font = String(raw.font || "").toLowerCase();
  const size = String(raw.size || "").toLowerCase();
  const align = String(raw.align || "").toLowerCase();
  const color = String(raw.color || "").trim();

  return {
    font: LETTER_FONTS.has(font) ? font : "cormorant",
    size: LETTER_SIZES.has(size) ? size : "md",
    bold: raw.bold === true,
    italic: raw.italic === true,
    underline: raw.underline === true,
    align: LETTER_ALIGNS.has(align) ? align : "center",
    color: LETTER_COLORS.has(color) ? color : "#531B21",
  };
}

function cleanPhotoboothTheme(value: unknown): string {
  const theme = String(value || "").trim().toLowerCase();
  return PHOTOBOOTH_THEMES.has(theme) ? theme : "cream";
}

function cleanPhotoboothConfig(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const raw = value as Record<string, unknown>;
  const layout = String(raw.layout || "").trim().toLowerCase();
  const filter = String(raw.filter || "").trim().toLowerCase();
  const pattern = String(raw.pattern || "").trim().toLowerCase();
  const stickerPack = String(raw.stickerPack || "").trim().toLowerCase();
  const footerText = cleanText(raw.footerText, 48);
  const customColorRaw = String(raw.customColor || "").trim();
  const customColor = HEX_COLOR_REGEX.test(customColorRaw) ? customColorRaw.toUpperCase() : "";

  return {
    layout: PHOTOBOOTH_LAYOUTS.has(layout) ? layout : "grid-2x2",
    filter: PHOTOBOOTH_FILTERS.has(filter) ? filter : "original",
    pattern: PHOTOBOOTH_PATTERNS.has(pattern) ? pattern : "solid",
    stickerPack: PHOTOBOOTH_STICKER_PACKS.has(stickerPack) ? stickerPack : "none",
    footerText,
    ...(customColor ? { customColor } : {}),
  };
}

/** Kosong berarti momen tidak dikirim/tidak dikenal. */
function cleanVaultMoment(value: unknown): string {
  const moment = String(value || "").trim().toLowerCase();
  return VAULT_MOMENTS.has(moment) ? moment : "";
}

function cleanMomentLabel(value: unknown): string {
  return cleanText(value, MAX_MOMENT_LABEL);
}

function cleanVaultSkin(value: unknown): string {
  const skin = String(value || "").trim().toLowerCase();
  return VAULT_SKINS.has(skin) ? skin : "noir";
}

function cleanVaultHook(value: unknown): string {
  const hook = String(value || "").trim().toLowerCase();
  return VAULT_HOOKS.has(hook) ? hook : "gift-box";
}

function normalizePhotoSlot(value: unknown): number {
  const slot = Number(value);
  return Number.isInteger(slot) && slot >= 1 && slot <= MAX_VAULT_PHOTOS ? slot : 1;
}

function cleanPhotoList(value: unknown, orderId: string): string[] {
  const list = Array.isArray(value) ? value : [];
  const cleaned: string[] = [];
  for (const item of list) {
    const url = cleanMediaUrl(item, orderId, false);
    if (url && !cleaned.includes(url)) cleaned.push(url);
    if (cleaned.length >= MAX_VAULT_PHOTOS) break;
  }
  return cleaned;
}

function isExpired(order: Record<string, unknown>): boolean {
  const expiresAt = String(order.vault_setup_expires_at || "").trim();
  if (!expiresAt) return false;
  const timestamp = new Date(expiresAt).getTime();
  return Number.isFinite(timestamp) && timestamp < Date.now();
}

/**
 * Hanya izinkan URL media dari folder vault pesanan ini di Supabase,
 * atau penyedia embed yang dikenal. Mencegah penyerang menyisipkan
 * URL eksternal/pelacak ke dalam brankas penerima.
 */
function cleanMediaUrl(value: unknown, orderId: string, allowEmbedHosts: boolean): string {
  const raw = String(value || "").trim();
  if (!raw) return "";
  if (raw.length > MAX_URL_LENGTH) return "";

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return "";
  }
  if (url.protocol !== "https:") return "";

  const supabaseHost = SUPABASE_URL ? new URL(SUPABASE_URL).host : "";
  if (supabaseHost && url.host === supabaseHost) {
    if (!url.pathname.includes(`/vault/${orderId}/`)) return "";
    // Normalisasi signed URL (/storage/v1/object/sign/...) kembali ke path
    // kanonik (/storage/v1/object/public/...) tanpa query token agar konsisten
    // di database dan saat pruning orphan media.
    url.pathname = url.pathname.replace(
      "/storage/v1/object/sign/",
      "/storage/v1/object/public/"
    );
    url.search = "";
    url.hash = "";
    return url.toString();
  }

  if (!allowEmbedHosts) return "";
  return EMBED_HOSTS.has(url.host) ? raw : "";
}

/**
 * Hapus berkas media di folder vault pesanan yang tidak lagi dipakai
 * (mis. audio.mp3 lama setelah pengirim mengganti ke audio.webm).
 * Dipanggil saat save agar hanya berkas yang benar-benar tersimpan
 * yang tertinggal — mencegah orphan Storage.
 */
async function pruneOrderMedia(
  admin: ReturnType<typeof createClient>,
  orderId: string,
  keepUrls: string[]
): Promise<void> {
  const normalize = (value: string): string => {
    const raw = String(value || "").trim();
    if (!raw) return "";
    try {
      const url = new URL(raw);
      url.search = "";
      url.hash = "";
      return url.toString();
    } catch {
      return raw;
    }
  };
  const keep = new Set(keepUrls.map(normalize).filter(Boolean));
  const folder = `vault/${orderId}`;

  for (const bucket of ["product-images", "vault-media"]) {
    try {
      const { data: entries, error } = await admin.storage.from(bucket).list(folder, { limit: 100 });
      if (error || !entries) continue;

      const stale = entries
        .map((entry) => `${folder}/${entry.name}`)
        .filter((path) => {
          const publicUrl = admin.storage.from(bucket).getPublicUrl(path).data.publicUrl;
          return !keep.has(normalize(publicUrl));
        });

      if (stale.length > 0) {
        const { error: removeError } = await admin.storage.from(bucket).remove(stale);
        if (removeError) {
          console.warn("[VAULT_SETUP_STORAGE_CLEANUP]", removeError.message);
        }
      }
    } catch (error) {
      console.warn(
        "[VAULT_SETUP_STORAGE_CLEANUP]",
        error instanceof Error ? error.message : "Unexpected error."
      );
    }
  }
}

async function signStorageUrl(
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

async function loadOrder(admin: ReturnType<typeof createClient>, token: string) {
  let query = admin.from("preorder_orders").select(ORDER_SELECT);

  // Token baru (64 hex) selalu dicocokkan ke vault_setup_token.
  // Fallback UUID lama HANYA berlaku untuk pesanan lama yang belum punya vault_setup_token.
  if (ORDER_ID_REGEX.test(token)) {
    query = query.eq("id", token).is("vault_setup_token", null);
  } else {
    query = query.eq("vault_setup_token", token);
  }

  const { data: order, error } = await query.maybeSingle();
  if (error) {
    console.error("[VAULT_SETUP_ERROR] Could not load order:", error.message);
    return { order: null, error: true };
  }
  if (!order || String(order.status || "").toLowerCase() === "cancelled") {
    return { order: null, error: false };
  }
  return { order: order as Record<string, unknown>, error: false };
}

function rejectIfClosed(req: Request, order: Record<string, unknown>, forWrite: boolean): Response | null {
  if (isExpired(order) && (forWrite || !isLocked(order))) {
    return json(
      req,
      {
        ok: false,
        expired: true,
        message: "Link konfigurasi sudah kedaluwarsa. Hubungi atelier A Chapter untuk tautan baru.",
      },
      410
    );
  }
  if (forWrite && !isDpVerified(order)) {
    return json(
      req,
      {
        ok: false,
        dp_required: true,
        message:
          "Konsol Memory Vault terbuka setelah DP 50% diverifikasi atelier. Hubungi concierge bila pembayaran sudah dilakukan.",
      },
      403
    );
  }
  if (forWrite && isLocked(order)) {
    return json(
      req,
      {
        ok: false,
        locked: true,
        message: "Memory Vault sudah dikunci. Gunakan verifikasi OTP Email untuk membuka kunci edit.",
      },
      423
    );
  }
  return null;
}

async function handleGet(
  req: Request,
  admin: ReturnType<typeof createClient>,
  token: string
): Promise<Response> {
  const result = await loadOrder(admin, token);
  if (result.error) return json(req, { ok: false, message: "Gagal memuat pesanan." }, 500);
  if (!result.order) {
    return json(req, { ok: false, message: "Pesanan tidak ditemukan atau sudah dibatalkan." }, 404);
  }

  const order = { ...result.order };
  const customerEmail = normalizeEmail(result.order.customer_email);
  const hasCustomerEmail = isValidEmail(customerEmail);
  const hasSecretWordHash = Boolean(String(result.order.vault_secret_word_hash || "").trim());

  // Data sensitif (hash kata unik, hash OTP, token, email penuh) tidak pernah dikirim balik ke browser.
  for (const secretField of [
    "vault_setup_token",
    "customer_email",
    "vault_secret_word_hash",
    "vault_email_otp_hash",
    "vault_email_otp_expires_at",
    "vault_email_otp_sent_at",
    "vault_email_otp_attempts",
    "vault_email_otp_locked_until",
    "vault_email_otp_purpose",
  ]) {
    Reflect.deleteProperty(order, secretField);
  }

  const closed = rejectIfClosed(req, result.order, false);
  if (closed) return closed;

  const dpRequired = !isDpVerified(result.order);

  if (!dpRequired) {
    order.foto_vault = await signStorageUrl(admin, order.foto_vault);
    order.audio_url = await signStorageUrl(admin, order.audio_url);
    order.video_url = await signStorageUrl(admin, order.video_url);
    if (Array.isArray(order.vault_photos)) {
      order.vault_photos = await Promise.all(
        order.vault_photos.map((u) => signStorageUrl(admin, u))
      );
    }
  }

  // Muat daftar karya lain dalam grup transaksi yang sama (bila memesan > 1 karya)
  // agar pemesan dapat mengisi seluruh QR Memory Vault dari satu tautan saja.
  let groupItems: Record<string, unknown>[] = [];
  const groupId = String(result.order.group_id || "").trim();
  if (groupId) {
    const { data: siblingRows } = await admin
      .from("preorder_orders")
      .select(
        "id,order_number,product_name,nuansa,inisial,group_item_index,group_item_count,vault_locked_at,vault_submitted_at,vault_setup_token,status"
      )
      .eq("group_id", groupId)
      .neq("status", "cancelled")
      .order("group_item_index", { ascending: true })
      .order("created_at", { ascending: true });
    if (Array.isArray(siblingRows) && siblingRows.length > 0) {
      groupItems = siblingRows.map((row, idx) => {
        const r = row as Record<string, unknown>;
        return {
          id: String(r.id || ""),
          order_number: String(r.order_number || ""),
          product_name: String(r.product_name || ""),
          nuansa: String(r.nuansa || ""),
          inisial: String(r.inisial || ""),
          group_item_index: Number(r.group_item_index) || idx + 1,
          group_item_count: Number(r.group_item_count) || siblingRows.length,
          vault_locked: Boolean(r.vault_locked_at),
          vault_submitted_at: r.vault_submitted_at || "",
          vault_setup_token: String(r.vault_setup_token || r.id || ""),
        };
      });
    }
  }

  // Sebelum DP terverifikasi, hanya metadata pesanan yang dikirim.
  // Isi vault (surat/media) tidak pernah ikut sebelum gate terbuka.
  const safeOrder = dpRequired
    ? {
        id: result.order.id,
        order_number: result.order.order_number,
        group_id: result.order.group_id,
        group_number: result.order.group_number,
        group_item_index: result.order.group_item_index,
        group_item_count: result.order.group_item_count,
        nuansa: result.order.nuansa,
        inisial: result.order.inisial,
        customer_name: result.order.customer_name,
        recipient_name: result.order.recipient_name,
        sender_name: result.order.sender_name,
        product_name: result.order.product_name,
        status: result.order.status,
        vault_setup_expires_at: result.order.vault_setup_expires_at,
      }
    : order;

  return json(req, {
    ok: true,
    order: safeOrder,
    group_items: groupItems,
    vault_locked: isLocked(result.order),
    vault_expired: isExpired(result.order),
    dp_required: dpRequired,
    dp_verified_at: result.order.dp_verified_at || null,
    can_edit_vault: canEditVaultContent(result.order),
    has_secret_word: hasSecretWordHash,
    has_customer_email: hasCustomerEmail,
    masked_email: hasCustomerEmail ? maskEmail(customerEmail) : "",
    email_otp_cooldown: getEmailOtpCooldownSeconds(result.order),
    email_otp_locked: isEmailOtpLocked(result.order),
  });
}

async function handleGetUploadUrl(
  req: Request,
  admin: ReturnType<typeof createClient>,
  token: string,
  body: Record<string, unknown>
): Promise<Response> {
  const result = await loadOrder(admin, token);
  if (result.error) return json(req, { ok: false, message: "Gagal memuat pesanan." }, 500);
  if (!result.order) {
    return json(req, { ok: false, message: "Pesanan tidak ditemukan atau sudah dibatalkan." }, 404);
  }
  const closed = rejectIfClosed(req, result.order, true);
  if (closed) return closed;

  const orderId = String(result.order.id);
  const fileType = body.file_type;
  const rawMime = typeof body.mime_type === "string" ? body.mime_type.toLowerCase().trim() : "";
  const fileName = typeof body.file_name === "string" ? body.file_name.trim() : "";
  const isPhoto = fileType === "photo";
  const isAudio = fileType === "audio";
  const isVideo = fileType === "video";
  if (!isPhoto && !isAudio && !isVideo) {
    return json(req, { ok: false, message: "Tipe file tidak didukung." }, 400);
  }
  if (isVideo && result.order.video_addon !== true) {
    return json(
      req,
      {
        ok: false,
        message: "Fitur Video Memoir adalah upgrade eksklusif (+Rp 10.000). Hubungi Concierge untuk mengaktifkan.",
      },
      403
    );
  }

  const mimeType = inferMimeType(fileName, rawMime, String(fileType));

  const allowed = isPhoto
    ? PHOTO_TYPES.has(mimeType)
    : isAudio
      ? Boolean(AUDIO_EXTENSIONS[mimeType])
      : Boolean(VIDEO_EXTENSIONS[mimeType]);
  if (!allowed) return json(req, { ok: false, message: "Format file tidak didukung." }, 415);

  const bucket = "vault-media";
  const photoSlot = normalizePhotoSlot(body.slot);
  const filePath = isPhoto
    ? `vault/${orderId}/polaroid-${photoSlot}.${PHOTO_EXTENSIONS[mimeType] || "webp"}`
    : isAudio
      ? `vault/${orderId}/audio.${AUDIO_EXTENSIONS[mimeType] || "mp3"}`
      : `vault/${orderId}/video.${VIDEO_EXTENSIONS[mimeType] || "mp4"}`;

  const { data: signData, error: signError } = await admin.storage
    .from(bucket)
    .createSignedUploadUrl(filePath, { upsert: true });

  if (signError || !signData) {
    console.error("[VAULT_SETUP_SIGN_ERROR]", signError?.message);
    return json(req, { ok: false, message: "Gagal membuat izin unggah media. Silakan coba lagi." }, 502);
  }

  const { data: pubData } = admin.storage.from(bucket).getPublicUrl(filePath);

  return json(req, {
    ok: true,
    bucket,
    filePath,
    token: signData.token,
    signedUrl: signData.signedUrl,
    publicUrl: pubData.publicUrl,
  });
}

async function handleUpload(
  req: Request,
  admin: ReturnType<typeof createClient>,
  token: string,
  body: Record<string, unknown>
): Promise<Response> {
  const result = await loadOrder(admin, token);
  if (result.error) return json(req, { ok: false, message: "Gagal memuat pesanan." }, 500);
  if (!result.order) {
    return json(req, { ok: false, message: "Pesanan tidak ditemukan atau sudah dibatalkan." }, 404);
  }
  const closed = rejectIfClosed(req, result.order, true);
  if (closed) return closed;

  const orderId = String(result.order.id);
  const fileType = body.file_type;
  const rawMime = typeof body.mime_type === "string" ? body.mime_type.toLowerCase().trim() : "";
  const fileName = typeof body.file_name === "string" ? body.file_name.trim() : "";
  const fileBase64 = typeof body.file_base64 === "string" ? body.file_base64 : "";
  const isPhoto = fileType === "photo";
  const isAudio = fileType === "audio";
  const isVideo = fileType === "video";
  if (!isPhoto && !isAudio && !isVideo) {
    return json(req, { ok: false, message: "Tipe file tidak didukung." }, 400);
  }
  if (isVideo && result.order.video_addon !== true) {
    return json(
      req,
      {
        ok: false,
        message: "Fitur Video Memoir adalah upgrade eksklusif (+Rp 10.000). Hubungi Concierge untuk mengaktifkan.",
      },
      403
    );
  }

  const mimeType = inferMimeType(fileName, rawMime, String(fileType));

  const allowed = isPhoto
    ? PHOTO_TYPES.has(mimeType)
    : isAudio
      ? Boolean(AUDIO_EXTENSIONS[mimeType])
      : Boolean(VIDEO_EXTENSIONS[mimeType]);
  const maxBytes = isPhoto ? PHOTO_MAX_BYTES : isAudio ? AUDIO_MAX_BYTES : VIDEO_MAX_BYTES;
  if (!allowed) return json(req, { ok: false, message: "Format file tidak didukung." }, 415);
  if (!fileBase64 || fileBase64.length > Math.ceil((maxBytes * 4) / 3) + 8) {
    return json(req, { ok: false, message: "Ukuran file melebihi batas." }, 413);
  }

  let bytes: Uint8Array;
  try {
    const binary = atob(fileBase64);
    if (binary.length === 0 || binary.length > maxBytes) {
      return json(req, { ok: false, message: "Ukuran file melebihi batas." }, 413);
    }
    bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  } catch {
    return json(req, { ok: false, message: "Data file tidak valid." }, 400);
  }

  const bucket = "vault-media";
  const photoSlot = normalizePhotoSlot(body.slot);
  const filePath = isPhoto
    ? `vault/${orderId}/polaroid-${photoSlot}.${PHOTO_EXTENSIONS[mimeType] || "webp"}`
    : isAudio
      ? `vault/${orderId}/audio.${AUDIO_EXTENSIONS[mimeType] || "mp3"}`
      : `vault/${orderId}/video.${VIDEO_EXTENSIONS[mimeType] || "mp4"}`;

  const { error: uploadError } = await admin.storage.from(bucket).upload(filePath, bytes, {
    contentType: mimeType,
    upsert: true,
  });
  if (uploadError) {
    console.error("[VAULT_SETUP_UPLOAD_ERROR]", uploadError.message);
    return json(req, { ok: false, message: "Gagal mengunggah media. Silakan coba lagi." }, 502);
  }
  const { data: signedData } = await admin.storage.from(bucket).createSignedUrl(filePath, 7200);
  const { data: pubData } = admin.storage.from(bucket).getPublicUrl(filePath);
  return json(req, { ok: true, publicUrl: signedData?.signedUrl || pubData.publicUrl });
}

async function handleSignReadUrl(
  req: Request,
  admin: ReturnType<typeof createClient>,
  token: string,
  body: Record<string, unknown>
): Promise<Response> {
  const result = await loadOrder(admin, token);
  if (result.error) return json(req, { ok: false, message: "Gagal memuat pesanan." }, 500);
  if (!result.order) {
    return json(req, { ok: false, message: "Pesanan tidak ditemukan atau sudah dibatalkan." }, 404);
  }
  const closed = rejectIfClosed(req, result.order, false);
  if (closed) return closed;
  if (!isDpVerified(result.order)) {
    return json(req, { ok: false, message: "Akses ditolak sebelum DP diverifikasi." }, 403);
  }

  const orderId = String(result.order.id);
  const filePath = String(body.file_path || "").trim().replace(/^\/+/, "");
  if (!filePath.startsWith(`vault/${orderId}/`) || filePath.includes("..")) {
    return json(req, { ok: false, message: "Path media tidak valid." }, 400);
  }

  const { data, error } = await admin.storage.from("vault-media").createSignedUrl(filePath, 7200);
  if (error || !data?.signedUrl) {
    return json(req, { ok: false, message: "Gagal membuat tautan preview media." }, 502);
  }
  return json(req, { ok: true, signedUrl: data.signedUrl });
}

async function handleSave(
  req: Request,
  admin: ReturnType<typeof createClient>,
  token: string,
  body: Record<string, unknown>
): Promise<Response> {
  const result = await loadOrder(admin, token);
  if (result.error) return json(req, { ok: false, message: "Gagal memuat pesanan." }, 500);
  if (!result.order) {
    return json(req, { ok: false, message: "Pesanan tidak ditemukan atau sudah dibatalkan." }, 404);
  }
  const closed = rejectIfClosed(req, result.order, true);
  if (closed) return closed;

  const orderId = String(result.order.id);
  const existingSecretHash = String(result.order.vault_secret_word_hash || "").trim();
  const secretClue = cleanText(body.vault_secret_clue, 120);
  const rawSecretWord = String(body.vault_secret_word || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
  const hasSecretWord = rawSecretWord.length > 0;
  if (hasSecretWord) {
    const words = rawSecretWord.split(" ").filter(Boolean);
    if (rawSecretWord.length < 4 || rawSecretWord.length > 60) {
      return json(
        req,
        { ok: false, message: "Kata unik harus terdiri dari 4–60 karakter." },
        422
      );
    }
    if (words.length > 3) {
      return json(
        req,
        { ok: false, message: "Kata unik maksimal 3 kata agar mudah diingat penerima." },
        422
      );
    }
    if (secretClue.length < 3) {
      return json(
        req,
        { ok: false, message: "Tuliskan pertanyaan petunjuk (clue) minimal 3 karakter." },
        422
      );
    }
  } else if (existingSecretHash) {
    // Saat edit ulang setelah buka kunci, pengguna boleh membiarkan kata unik kosong untuk memakai kata lama.
    if (secretClue && secretClue.length < 3) {
      return json(
        req,
        { ok: false, message: "Pertanyaan petunjuk (clue) minimal 3 karakter." },
        422
      );
    }
  } else {
    return json(
      req,
      { ok: false, message: "Kata unik dan pertanyaan petunjuk wajib diisi sebelum mengunci brankas." },
      422
    );
  }

  const recipientName = cleanText(body.recipient_name, 120);
  const senderName = cleanText(body.sender_name, 120);
  const openingNote = cleanText(body.vault_opening_note, 160);
  const personalMessage = cleanText(body.personal_message, MAX_MESSAGE_LENGTH);
  const audioMessage = cleanText(body.vault_audio_message, 600);
  const hasVideoAddon = result.order.video_addon === true;
  const fotoVault = cleanMediaUrl(body.foto_vault, orderId, false);
  const audioUrl = cleanMediaUrl(body.audio_url, orderId, true);
  const videoUrl = hasVideoAddon ? cleanMediaUrl(body.video_url, orderId, true) : "";

  // Photobooth strip (maks. 4) + tema border + gaya surat.
  let photos = cleanPhotoList(body.vault_photos, orderId);
  if (photos.length === 0 && fotoVault) photos = [fotoVault];
  const photoboothTheme = cleanPhotoboothTheme(body.vault_photobooth_theme);
  const photoboothConfig = cleanPhotoboothConfig(body.vault_photobooth_config);
  const letterStyle = cleanLetterStyle(body.vault_letter_style);

  // Celebration mode: momen wajib eksplisit. Label yang kosong pada
  // momen custom juga ditolak agar hub penerima tidak tampil kosong.
  const moment = cleanVaultMoment(body.vault_moment);
  if (!moment) {
    return json(
      req,
      { ok: false, message: "Pilih momen perayaan untuk brankas ini sebelum mengunci." },
      422
    );
  }
  const momentLabel = moment === "custom" ? cleanMomentLabel(body.vault_moment_label) : "";
  if (moment === "custom" && !momentLabel) {
    return json(
      req,
      { ok: false, message: "Tuliskan nama momen custom (mis. “Perpisahan SMA”)." },
      422
    );
  }
  const skin = cleanVaultSkin(body.vault_skin);
  const hookId = cleanVaultHook(body.vault_hook_id);

  // Jika klien mengirim URL yang tidak diizinkan, tolak dengan jelas
  // daripada menyimpan tautan asing ke brankas penerima.
  const rawFoto = String(body.foto_vault || "").trim();
  const rawAudio = String(body.audio_url || "").trim();
  const rawVideo = hasVideoAddon ? String(body.video_url || "").trim() : "";
  if ((rawFoto && !fotoVault) || (rawAudio && !audioUrl) || (rawVideo && !videoUrl)) {
    return json(
      req,
      { ok: false, message: "Tautan media tidak valid. Unggah ulang berkas atau gunakan tautan resmi yang didukung." },
      422
    );
  }
  const rawPhotos = Array.isArray(body.vault_photos) ? body.vault_photos.length : 0;
  if (rawPhotos > 0 && photos.length === 0) {
    return json(
      req,
      { ok: false, message: "Tautan foto photobooth tidak valid. Unggah ulang foto Anda." },
      422
    );
  }

  const audioDuration = Number(body.audio_durasi);
  const audioDurationValue = Number.isFinite(audioDuration)
    ? Math.max(0, Math.min(86_400, Math.round(audioDuration)))
    : 0;

  // Satu transaksi: pesanan + produk tertaut + pemeriksaan lock/expiry
  // atomik. Mencegah dua tab/penyerang menimpa vault yang sudah dikunci.
  const { data: rpcData, error: rpcError } = await admin.rpc("save_vault_setup", {
    p_order_id: orderId,
    p_personal_message: personalMessage,
    p_foto_vault: fotoVault,
    p_audio_url: audioUrl,
    p_audio_durasi: audioDurationValue,
    p_audio_message: audioMessage,
    p_video_url: videoUrl,
    p_photos: photos,
    p_photobooth_theme: photoboothTheme,
    p_letter_style: letterStyle,
    p_moment: moment,
    p_moment_label: momentLabel,
    p_skin: skin,
    p_hook_id: hookId,
    p_photobooth_config: photoboothConfig,
    p_secret_clue: secretClue,
    p_secret_word: rawSecretWord,
    p_recipient_name: recipientName,
    p_sender_name: senderName,
    p_opening_note: openingNote,
  });

  if (rpcError) {
    console.error("[VAULT_SETUP_SAVE_ERROR] RPC failed:", rpcError.message);
    return json(
      req,
      { ok: false, message: "Gagal menyimpan Memory Vault. Silakan coba lagi atau hubungi atelier A Chapter." },
      500
    );
  }

  const saveResult = (rpcData || {}) as Record<string, unknown>;
  if (saveResult.ok !== true) {
    const code = String(saveResult.code || "");
    if (code === "expired") {
      return json(
        req,
        {
          ok: false,
          expired: true,
          message: "Link konfigurasi sudah kedaluwarsa. Hubungi atelier A Chapter untuk tautan baru.",
        },
        410
      );
    }
    if (code === "locked") {
      return json(
        req,
        {
          ok: false,
          locked: true,
          message: "Memory Vault sudah dikunci. Hubungi atelier A Chapter jika ingin mengubah kenangan.",
        },
        423
      );
    }
    if (code === "dp_required") {
      return json(
        req,
        {
          ok: false,
          dp_required: true,
          message:
            "Konsol Memory Vault terbuka setelah DP 50% diverifikasi atelier. Hubungi concierge bila pembayaran sudah dilakukan.",
        },
        403
      );
    }
    if (code === "invalid_secret_word") {
      return json(req, { ok: false, message: "Kata unik harus 4–60 karakter dan maksimal 3 kata." }, 422);
    }
    if (code === "invalid_secret_clue") {
      return json(req, { ok: false, message: "Tuliskan pertanyaan petunjuk (clue) minimal 3 karakter." }, 422);
    }
    if (code === "invalid_moment") {
      return json(req, { ok: false, message: "Momen perayaan tidak valid. Pilih ulang momen." }, 422);
    }
    if (code === "not_found" || code === "cancelled") {
      return json(req, { ok: false, message: "Pesanan tidak ditemukan atau sudah dibatalkan." }, 404);
    }
    return json(req, { ok: false, message: "Gagal menyimpan Memory Vault." }, 500);
  }

  const orderNumber = String(result.order.order_number || orderId.slice(0, 8).toUpperCase());

  // Bersihkan berkas media yang tidak lagi dipakai setelah save sukses.
  await pruneOrderMedia(admin, orderId, [fotoVault, audioUrl, videoUrl, ...photos]);

  // Notifikasi email ke atelier agar kartu PIN bisa segera dicetak.
  // PIN sengaja tidak dimasukkan ke email.
  await sendAdminEmail(
    `Memory Vault siap #${orderNumber}`,
    emailLayout("Memory Vault selesai dikunci", [
      ["Nomor", escapeHtml(orderNumber)],
      ["Penerima", escapeHtml(recipientName || String(result.order.recipient_name || ""))],
      ["Produk", escapeHtml(String(result.order.product_name || ""))],
      ["Momen", escapeHtml(moment === "custom" ? `custom — ${momentLabel}` : moment)],
      ["Skin", escapeHtml(skin)],
      ["Keamanan", "Kata Unik & Petunjuk (terenkripsi hash)"],
    ], "Vault terkunci. Siap dicetak stiker QR dari panel Admin.")
  );

  return json(req, {
    ok: true,
    message: "Kenangan berhasil disimpan dan dikunci ke Memory Vault!",
    auth_mode: "passphrase",
    secret_clue: String(saveResult.secret_clue || secretClue),
    moment,
    moment_label: momentLabel,
    skin,
    hook_id: hookId,
    locked: true,
  });
}

async function handleRequestEmailOtp(
  req: Request,
  admin: ReturnType<typeof createClient>,
  token: string,
  body: Record<string, unknown>
): Promise<Response> {
  const result = await loadOrder(admin, token);
  if (result.error) return json(req, { ok: false, message: "Gagal memuat pesanan." }, 500);
  if (!result.order) {
    return json(req, { ok: false, message: "Pesanan tidak ditemukan atau sudah dibatalkan." }, 404);
  }

  const purpose = String(body.purpose || "").trim();
  if (purpose !== "unlock_vault" && purpose !== "reset_secret_word") {
    return json(req, { ok: false, message: "Tujuan verifikasi OTP tidak valid." }, 400);
  }

  if (purpose === "unlock_vault") {
    if (!isDpVerified(result.order)) {
      return json(req, { ok: false, message: "DP 50% belum diverifikasi atelier." }, 403);
    }
    if (!canEditVaultContent(result.order)) {
      return json(
        req,
        {
          ok: false,
          message:
            "Pesanan sudah berstatus Selesai / Terkirim sehingga isi Memory Vault tidak dapat diubah lagi. Anda tetap dapat mereset Kata Unik.",
        },
        403
      );
    }
    if (!isLocked(result.order)) {
      return json(req, { ok: false, message: "Memory Vault sudah dalam keadaan terbuka untuk diedit." }, 400);
    }
  }

  const customerEmail = normalizeEmail(result.order.customer_email);
  if (!isValidEmail(customerEmail)) {
    return json(
      req,
      {
        ok: false,
        no_email: true,
        message:
          "Alamat email belum terdaftar pada pesanan ini. Hubungi Concierge WhatsApp A Chapter untuk mendaftarkan email Anda.",
      },
      400
    );
  }

  if (isEmailOtpLocked(result.order)) {
    return json(
      req,
      {
        ok: false,
        locked: true,
        message: `Terlalu banyak percobaan OTP salah. Silakan coba lagi dalam ${EMAIL_OTP_LOCK_MINUTES} menit.`,
      },
      429
    );
  }

  const cooldown = getEmailOtpCooldownSeconds(result.order);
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

  const orderId = String(result.order.id);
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

  const otpCode = generateEmailOtpCode();
  const otpHash = await hashEmailOtp(orderId, otpCode);
  const nowIso = new Date().toISOString();
  const expiresAtIso = new Date(Date.now() + EMAIL_OTP_TTL_MS).toISOString();

  const { error: saveOtpError } = await admin
    .from("preorder_orders")
    .update({
      vault_email_otp_hash: otpHash,
      vault_email_otp_expires_at: expiresAtIso,
      vault_email_otp_sent_at: nowIso,
      vault_email_otp_purpose: purpose,
    })
    .eq("id", orderId);

  if (saveOtpError) {
    console.error("[VAULT_EMAIL_OTP_SAVE_ERROR]", saveOtpError.message);
    return json(req, { ok: false, message: "Gagal menyiapkan kode OTP email." }, 500);
  }

  const orderNumber = String(result.order.order_number || orderId.slice(0, 8).toUpperCase());
  const isUnlock = purpose === "unlock_vault";
  const emailResult = await sendCustomerEmail(
    customerEmail,
    isUnlock
      ? `Kode OTP Buka Kunci Edit Memory Vault (#${orderNumber})`
      : `Kode OTP Reset Kata Unik Memory Vault (#${orderNumber})`,
    otpEmailLayout({
      code: otpCode,
      purposeTitle: isUnlock ? "Buka Kunci Edit Memory Vault" : "Reset Kata Unik Memory Vault",
      purposeDescription: isUnlock
        ? "Masukkan kode OTP 6 digit di bawah ini pada halaman Vault Setup untuk membuka kembali kunci dan mengubah isi Memory Vault Anda."
        : "Masukkan kode OTP 6 digit di bawah ini untuk mengatur ulang Kata Unik dan pertanyaan petunjuk Memory Vault Anda.",
      orderRef: orderNumber,
      expiresMinutes: Math.round(EMAIL_OTP_TTL_MS / 60_000),
    })
  );

  if (!emailResult.ok) {
    await admin
      .from("preorder_orders")
      .update({
        vault_email_otp_hash: null,
        vault_email_otp_expires_at: null,
        vault_email_otp_sent_at: null,
        vault_email_otp_purpose: "",
      })
      .eq("id", orderId);
    return json(req, { ok: false, message: emailResult.error || "Gagal mengirim email OTP." }, 502);
  }

  const masked = maskEmail(customerEmail);
  return json(req, {
    ok: true,
    sent: true,
    masked_email: masked,
    cooldown_seconds: Math.floor(EMAIL_OTP_COOLDOWN_MS / 1000),
    expires_in: Math.floor(EMAIL_OTP_TTL_MS / 1000),
    message: `Kode OTP 6 digit telah dikirim ke email ${masked}. Periksa Inbox atau folder Spam.`,
  });
}

async function verifyAndConsumeEmailOtp(
  req: Request,
  admin: ReturnType<typeof createClient>,
  order: Record<string, unknown>,
  otpCode: string,
  expectedPurpose: "unlock_vault" | "reset_secret_word"
): Promise<Response | null> {
  if (!/^\d{6}$/.test(otpCode)) {
    return json(req, { ok: false, message: "Kode OTP harus berupa 6 digit angka." }, 400);
  }
  if (isEmailOtpLocked(order)) {
    return json(
      req,
      {
        ok: false,
        locked: true,
        message: `Terlalu banyak percobaan OTP salah. Coba lagi dalam ${EMAIL_OTP_LOCK_MINUTES} menit.`,
      },
      429
    );
  }

  const orderId = String(order.id);
  const expectedHash = String(order.vault_email_otp_hash || "").trim();
  const storedPurpose = String(order.vault_email_otp_purpose || "").trim();
  const expiresAtRaw = String(order.vault_email_otp_expires_at || "").trim();
  const expiresAt = expiresAtRaw ? new Date(expiresAtRaw).getTime() : 0;

  if (!expectedHash || storedPurpose !== expectedPurpose || !Number.isFinite(expiresAt) || expiresAt < Date.now()) {
    return json(
      req,
      { ok: false, message: "Kode OTP belum diminta atau sudah kedaluwarsa. Klik 'Kirim Kode OTP' terlebih dahulu." },
      400
    );
  }

  const submittedHash = await hashEmailOtp(orderId, otpCode);
  if (expectedHash.length !== 64 || !safeEqual(expectedHash, submittedHash)) {
    const { data: failResult } = await admin.rpc("vault_email_otp_record_failure", {
      p_order_id: orderId,
      p_max_attempts: EMAIL_OTP_MAX_ATTEMPTS,
      p_lock_minutes: EMAIL_OTP_LOCK_MINUTES,
    });
    const locked = Boolean((failResult as Record<string, unknown> | null)?.locked);
    const remaining = Number((failResult as Record<string, unknown> | null)?.attempts_remaining ?? 0);
    return json(
      req,
      {
        ok: false,
        locked,
        attempts_remaining: Math.max(0, remaining),
        message: locked
          ? `Terlalu banyak percobaan OTP salah. Coba lagi dalam ${EMAIL_OTP_LOCK_MINUTES} menit.`
          : `Kode OTP tidak cocok. Sisa ${Math.max(0, remaining)} percobaan.`,
      },
      locked ? 429 : 400
    );
  }

  const { data: consumed, error: consumeError } = await admin.rpc("vault_email_otp_consume", {
    p_order_id: orderId,
    p_expected_hash: expectedHash,
    p_expected_purpose: expectedPurpose,
  });
  if (consumeError) {
    console.error("[VAULT_EMAIL_OTP_CONSUME_ERROR]", consumeError.message);
    return json(req, { ok: false, message: "Gagal memverifikasi kode OTP." }, 500);
  }
  if (!consumed) {
    return json(req, { ok: false, message: "Kode OTP sudah digunakan atau kedaluwarsa. Minta kode baru." }, 400);
  }

  return null;
}

async function handleVerifyEmailOtpUnlock(
  req: Request,
  admin: ReturnType<typeof createClient>,
  token: string,
  body: Record<string, unknown>
): Promise<Response> {
  const result = await loadOrder(admin, token);
  if (result.error) return json(req, { ok: false, message: "Gagal memuat pesanan." }, 500);
  if (!result.order) {
    return json(req, { ok: false, message: "Pesanan tidak ditemukan atau sudah dibatalkan." }, 404);
  }
  if (!canEditVaultContent(result.order)) {
    return json(
      req,
      {
        ok: false,
        message: "Pesanan sudah berstatus Selesai / Terkirim sehingga isi Memory Vault tidak dapat diubah lagi.",
      },
      403
    );
  }

  const otpCode = String(body.otp_code || "").replace(/\D/g, "");
  const otpError = await verifyAndConsumeEmailOtp(req, admin, result.order, otpCode, "unlock_vault");
  if (otpError) return otpError;

  const orderId = String(result.order.id);
  const currentExpiry = result.order.vault_setup_expires_at
    ? new Date(String(result.order.vault_setup_expires_at)).getTime()
    : 0;
  const minNextExpiry = Date.now() + 7 * 24 * 60 * 60 * 1000;
  const nextExpiryIso =
    !Number.isFinite(currentExpiry) || currentExpiry < minNextExpiry
      ? new Date(minNextExpiry).toISOString()
      : String(result.order.vault_setup_expires_at);

  const { error: unlockError } = await admin
    .from("preorder_orders")
    .update({
      vault_locked_at: null,
      vault_setup_expires_at: nextExpiryIso,
      updated_at: new Date().toISOString(),
    })
    .eq("id", orderId);

  if (unlockError) {
    console.error("[VAULT_UNLOCK_ERROR]", unlockError.message);
    return json(req, { ok: false, message: "Gagal membuka kunci Memory Vault." }, 500);
  }

  return json(req, {
    ok: true,
    unlocked: true,
    message: "Memory Vault berhasil dibuka kembali! Silakan ubah kenangan Anda lalu kunci ulang.",
  });
}

async function handleVerifyEmailOtpResetSecret(
  req: Request,
  admin: ReturnType<typeof createClient>,
  token: string,
  body: Record<string, unknown>
): Promise<Response> {
  const result = await loadOrder(admin, token);
  if (result.error) return json(req, { ok: false, message: "Gagal memuat pesanan." }, 500);
  if (!result.order) {
    return json(req, { ok: false, message: "Pesanan tidak ditemukan atau sudah dibatalkan." }, 404);
  }

  const secretClue = cleanText(body.vault_secret_clue, 120);
  const normalizedWord = String(body.vault_secret_word || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
  const words = normalizedWord ? normalizedWord.split(" ").filter(Boolean) : [];
  if (secretClue.length < 3) {
    return json(req, { ok: false, message: "Tuliskan pertanyaan petunjuk (clue) minimal 3 karakter." }, 422);
  }
  if (normalizedWord.length < 4 || normalizedWord.length > 60) {
    return json(req, { ok: false, message: "Kata unik baru harus terdiri dari 4–60 karakter." }, 422);
  }
  if (words.length > 3) {
    return json(req, { ok: false, message: "Kata unik maksimal 3 kata." }, 422);
  }

  const otpCode = String(body.otp_code || "").replace(/\D/g, "");
  const otpError = await verifyAndConsumeEmailOtp(req, admin, result.order, otpCode, "reset_secret_word");
  if (otpError) return otpError;

  const orderId = String(result.order.id);
  const { data: resetData, error: resetError } = await admin.rpc("vault_reset_secret_word_by_order", {
    p_order_id: orderId,
    p_secret_clue: secretClue,
    p_secret_word: normalizedWord,
  });

  if (resetError || (resetData as Record<string, unknown> | null)?.ok !== true) {
    console.error("[VAULT_RESET_SECRET_ERROR]", resetError?.message || JSON.stringify(resetData));
    return json(req, { ok: false, message: "Gagal memperbarui Kata Unik Memory Vault." }, 500);
  }

  return json(req, {
    ok: true,
    secret_clue: secretClue,
    message: "Kata Unik dan pertanyaan petunjuk berhasil diperbarui!",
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
  const token = String(body.order_id || body.token || "").trim();
  if (!ORDER_ID_REGEX.test(token) && !SETUP_TOKEN_REGEX.test(token)) {
    return json(req, { ok: false, message: "Token pesanan tidak valid." }, 400);
  }

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  if (!(await checkDbRateLimit(admin, "vault-setup-ip", clientIp, MAX_REQUESTS_PER_IP, 10 * 60))) {
    return json(req, { ok: false, message: "Terlalu banyak permintaan. Silakan coba lagi nanti." }, 429);
  }

  try {
    if (body.action === "get") return await handleGet(req, admin, token);
    if (body.action === "get-upload-url") return await handleGetUploadUrl(req, admin, token, body);
    if (body.action === "sign-read-url") return await handleSignReadUrl(req, admin, token, body);
    if (body.action === "upload") return await handleUpload(req, admin, token, body);
    if (body.action === "save") return await handleSave(req, admin, token, body);
    if (body.action === "request-email-otp") return await handleRequestEmailOtp(req, admin, token, body);
    if (body.action === "verify-email-otp-unlock") return await handleVerifyEmailOtpUnlock(req, admin, token, body);
    if (body.action === "verify-email-otp-reset-secret") return await handleVerifyEmailOtpResetSecret(req, admin, token, body);
    return json(req, { ok: false, message: "Aksi tidak dikenal." }, 400);
  } catch (error) {
    console.error("[VAULT_SETUP_ERROR]", error instanceof Error ? error.message : "Unexpected error.");
    return json(req, { ok: false, message: "Gagal memproses Memory Vault." }, 500);
  }
});
