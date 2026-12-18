import { normalizeWhatsApp } from "@/lib/site";

const SUPABASE_URL = String(import.meta.env.VITE_SUPABASE_URL || "").replace(/\/$/, "");
const SUPABASE_ANON_KEY = String(import.meta.env.VITE_SUPABASE_ANON_KEY || "");
const FALLBACK_WA_NUMBER = String(import.meta.env.VITE_WA_NUMBER || "62818575645");

const FUNCTIONS_BASE_URL = String(import.meta.env.VITE_SUPABASE_FUNCTIONS_URL || "")
  .replace(/\/$/, "");
const FUNCTIONS_BASE = FUNCTIONS_BASE_URL ||
  (typeof window !== "undefined" ? `${window.location.origin}/api` : `${SUPABASE_URL}/functions/v1`);
const PREORDER_FUNCTION = `${FUNCTIONS_BASE}/send-preorder`;
const ADMIN_FUNCTION = `${FUNCTIONS_BASE}/admin`;

/** Lightweight type for the public catalog grid — only the 6 columns fetched
 *  by `fetchCatalogProducts`. No detail/admin-only fields. */
export interface CatalogProduct {
  id: string;
  nama_produk: string;
  kategori?: string;
  tier: string;
  harga: string;
  deskripsi: string;
  foto_produk: string;
  gallery_photos?: string[];
  color_photos?: Record<string, string>;
  bunga?: string;
  hoverImageUrl?: string;
  editionTag?: string;
  isFallback?: boolean;
  is_catalog?: boolean;
}

export type CatalogCategory = "framed" | "stem";

/** Full product type used by detail views (Produk page, modal) and Admin panel. */
export interface Product extends CatalogProduct {
  bunga: string;
  bahan: string;
  ukuran: string;
  nama_pembeli: string;
  dari: string;
  pesan_personal: string;
  foto_qr: string;
  audio_url: string;
  audio_durasi: number; // in seconds
  /** Pesan/catatan pengantar yang tampil bersama pemutar audio. */
  vault_audio_message?: string;
  video_url: string;
  foto_vault: string;
  /** Foto galeri tambahan produk (tampil di halaman detail/folio). */
  gallery_photos?: string[];
  vault_photos?: string[];
  vault_photobooth_theme?: string;
  vault_photobooth_config?: Record<string, unknown>;
  vault_letter_style?: Record<string, unknown>;
  /** NULL = vault arsip lama; nilai lain = celebration mode. */
  vault_moment?: string | null;
  vault_moment_label?: string;
  vault_opening_note?: string;
  vault_skin?: string;
  vault_hook_id?: string;
  is_catalog: boolean;
  recipient_whatsapp?: string;
  order_id?: string | null;
  status?: string;
  deleted_at?: string | null;
}

export interface PreOrder {
  id?: string;
  order_number?: string;
  group_id?: string;
  group_number?: string;
  group_item_index?: number;
  group_item_count?: number;
  group_total_amount?: number;
  group_dp_amount?: number;
  total_amount?: number;
  dp_amount?: number;
  nuansa?: string;
  inisial?: string;
  customer_name: string;
  customer_email?: string;
  whatsapp: string;
  shipping_city?: string;
  shipping_address?: string;
  recipient_whatsapp?: string;
  product_id: string;
  product_name: string;
  custom_request: string;
  recipient_name: string;
  sender_name: string;
  personal_message: string;
  foto_vault?: string;
  vault_photos?: string[];
  vault_photobooth_theme?: string;
  vault_photobooth_config?: Record<string, unknown>;
  vault_letter_style?: Record<string, unknown>;
  vault_moment?: string | null;
  vault_moment_label?: string;
  vault_opening_note?: string;
  vault_skin?: string;
  vault_hook_id?: string;
  vault_secret_clue?: string;
  audio_url?: string;
  audio_durasi?: number;
  vault_audio_message?: string;
  video_url?: string;
  video_addon?: boolean;
  vault_submitted_at?: string;
  vault_setup_token?: string;
  vault_setup_expires_at?: string;
  vault_locked_at?: string;
  status?: string;
  created_at?: string;
}

export interface PreOrderItemInput {
  product_id: string;
  product_name?: string;
  qty: number;
  nuansa: string;
  inisial: string;
  video_addon?: boolean;
}

export interface PreOrderGroupInput {
  customer_name: string;
  customer_email: string;
  whatsapp: string;
  is_vip?: boolean;
  shipping_city?: string;
  shipping_address?: string;
  items: PreOrderItemInput[];
}

export interface PreOrderGroupSubmissionResult {
  success: boolean;
  groupId: string;
  groupNumber: string;
  orderIds: string[];
  orderNumbers: string[];
  orderId: string;
  orderNumber: string;
  totalAmount: number;
  dpAmount: number;
  itemCount: number;
  waStatus: "manual_redirect";
}

export interface HeroConfig {
  eyebrow: string;
  headline: string;
  description: string;
  ctaText: string;
  ctaLink: string;
  bgImageUrl?: string;
}

function isHeroConfig(value: unknown): value is HeroConfig {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const config = value as Record<string, unknown>;
  return (
    typeof config.eyebrow === "string" &&
    typeof config.headline === "string" &&
    typeof config.description === "string" &&
    typeof config.ctaText === "string" &&
    typeof config.ctaLink === "string" &&
    (config.bgImageUrl === undefined || typeof config.bgImageUrl === "string")
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

export async function fetchHeroConfig(): Promise<HeroConfig | null> {
  if (!isSupabaseConfigured()) return null;

  try {
    const query = new URLSearchParams({
      key: "eq.hero_config",
      select: "value",
      limit: "1",
    });
    const response = await fetch(`${SUPABASE_URL}/rest/v1/site_settings?${query}`, {
      headers: supabaseHeaders(),
    });
    if (!response.ok) return null;

    const rows: unknown = await response.json();
    if (!Array.isArray(rows) || !isRecord(rows[0]) || !isHeroConfig(rows[0].value)) return null;
    return rows[0].value;
  } catch {
    return null;
  }
}

export async function updateHeroConfig(config: HeroConfig): Promise<void> {
  await adminRequest("POST", "/rest/v1/site_settings", {
    query: "on_conflict=key",
    body: { key: "hero_config", value: config, updated_at: new Date().toISOString() },
    prefer: "resolution=merge-duplicates,return=minimal",
  });
}

let cachedCatalog: CatalogProduct[] | null = null;
let cachedProducts: Product[] | null = null;
let cacheTime = 0;
const CACHE_TTL = 60_000;
// Cache katalog kosong lebih singkat agar produk baru dari admin
// tetap cepat muncul, tapi tetap mencegah fetch berulang saat kosong.
const EMPTY_CACHE_TTL = 15_000;

// Katalog publik diambil bertahap (pagination): tiap request ke
// Supabase dibatasi 20 baris via limit/offset, bukan mengunduh
// seluruh tabel sekaligus. MAX_PAGES hanya penjaga agar loop
// tidak berjalan tak terbatas (20 x 50 = maks. 1000 produk).
const PUBLIC_PRODUCTS_PAGE_SIZE = 20;
const PUBLIC_PRODUCTS_MAX_PAGES = 50;

// Admin: halaman per request + kolom eksplisit (bukan select=*).
const MANAGED_PRODUCTS_PAGE_SIZE = 50;
const MANAGED_PRODUCTS_MAX_PAGES = 20; // 50 x 20 = maks 1000 produk
const PREORDER_PAGE_SIZE = 25;

function isSupabaseConfigured(): boolean {
  return Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
}

function supabaseHeaders(accessToken?: string): HeadersInit {
  return {
    apikey: SUPABASE_ANON_KEY,
    Authorization: `Bearer ${accessToken || SUPABASE_ANON_KEY}`,
    "Content-Type": "application/json",
  };
}

function readCookie(name: string): string {
  if (typeof document === "undefined") return "";
  const prefix = `${name}=`;
  for (const part of document.cookie.split(";")) {
    const chunk = part.trim();
    if (chunk.startsWith(prefix)) {
      return decodeURIComponent(chunk.slice(prefix.length));
    }
  }
  return "";
}

function adminCsrfToken(): string {
  const token = readCookie("fm_csrf");
  if (!token) throw new Error("Token keamanan tidak tersedia. Silakan muat ulang halaman.");
  return token;
}

async function adminCall(
  action: string,
  payload: Record<string, unknown> = {}
): Promise<{ status: number; data: Record<string, unknown>; headers: Headers }> {
  if (!isSupabaseConfigured()) {
    throw new Error("Supabase belum dikonfigurasi");
  }

  const res = await fetch(ADMIN_FUNCTION, {
    method: "POST",
    credentials: "include",
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      "Content-Type": "application/json",
      "X-CSRF-Token": action === "proxy" || action === "touch" ? adminCsrfToken() : "",
    },
    body: JSON.stringify({ action, ...payload }),
  });
  const data = await res.json().catch(() => ({}));
  // 401 dari proxy/touch berarti sesi sudah tidak berlaku (termasuk idle
  // timeout di server). Beri tahu Admin.tsx agar langsung kembali ke login,
  // tanpa menunggu request berikutnya.
  if (res.status === 401 && action !== "login" && action !== "logout") {
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("fm:admin-expired", {
          detail: { reason: data.reason === "idle" ? "idle" : "none" },
        })
      );
    }
  }
  return { status: res.status, data, headers: res.headers };
}

// --- Unggah foto produk ke Supabase Storage ---
// Foto dikompresi & di-resize di sisi browser dulu (WebP), sehingga
// ukuran yang masuk ke storage terbatas dan format sudah modern.
// File asli dibatasi maks. 5 MB — diperiksa lagi di edge function.
export const IMAGE_UPLOAD_LIMIT_BYTES = 5 * 1024 * 1024;
export const IMAGE_UPLOAD_MAX_DIMENSION = 1600;

// Validasi MIME whitelist saat upload — format lain (svg, heic, ikon
// aneh) ditolak karena tidak bisa dikompresi konsisten ke WebP.
export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
  "image/gif",
]);

function resizeImageToWebP(file: File, maxDim: number): Promise<Blob> {
  return createImageBitmap(file).then((bitmap) => {
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      bitmap.close();
      return Promise.reject(new Error("Canvas tidak didukung di browser ini."));
    }
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();

    return new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (blob) return resolve(blob);
          canvas.toBlob(
            (fallback) => {
              if (fallback) return resolve(fallback);
              reject(new Error("Gagal mengompresi gambar. Coba format JPG/PNG."));
            },
            "image/jpeg",
            0.85
          );
        },
        "image/webp",
        0.82
      );
    });
  });
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const raw = String(reader.result || "");
      resolve(raw.includes(",") ? raw.slice(raw.indexOf(",") + 1) : raw);
    };
    reader.onerror = () => reject(new Error("Gagal membaca file gambar."));
    reader.readAsDataURL(blob);
  });
}

export type ProductImageField = "produk" | "qr" | `gallery-${string}` | `nuansa-${string}`;

// Unggah lewat edge function admin (sesi cookie, tanpa mengekspos token
// user di browser). Mengembalikan URL public Supabase Storage yang akan
// otomatis di-optimasi CDN oleh productImageUrl().
export async function uploadProductImage(
  productId: string,
  field: ProductImageField,
  file: File
): Promise<string> {
  if (!isSupabaseConfigured()) {
    throw new Error("Supabase belum dikonfigurasi");
  }
  const id = productId.trim();
  if (!id) throw new Error("Isi ID produk terlebih dahulu sebelum unggah foto.");
  if (!ALLOWED_IMAGE_MIME_TYPES.has(file.type)) {
    throw new Error("Tipe file tidak didukung. Gunakan JPG/PNG/WebP/AVIF/GIF.");
  }
  if (file.size > IMAGE_UPLOAD_LIMIT_BYTES) {
    throw new Error("Ukuran gambar maks. 5 MB.");
  }

  const compressed = await resizeImageToWebP(file, IMAGE_UPLOAD_MAX_DIMENSION);
  const base64 = await blobToBase64(compressed);
  const safeId = encodeURIComponent(id);
  const path = `/storage/v1/object/product-images/${safeId}/${field}.webp`;

  const { status, data } = await adminCall("proxy", {
    method: "POST",
    path,
    body: base64,
    contentType: compressed.type || "image/webp",
    upsert: true,
  });

  if (status >= 400) {
    const msg =
      String(data.message || data.Message || data.error || "").trim() ||
      "Gagal mengunggah gambar. Periksa sesi admin.";
    throw new Error(msg);
  }
  return `${SUPABASE_URL}/storage/v1/object/public/product-images/${safeId}/${field}.webp`;
}

export function hasSupabaseConfig(): boolean {
  return isSupabaseConfigured();
}

export interface AdminSessionStatus {
  authenticated: boolean;
  isAdmin: boolean;
  reason?: "idle" | "none";
}

export async function statusAdminSession(): Promise<AdminSessionStatus> {
  if (!isSupabaseConfigured()) {
    return { authenticated: false, isAdmin: false };
  }
  try {
    const { data } = await adminCall("status");
    return {
      authenticated: data.authenticated === true,
      isAdmin: data.isAdmin === true,
      reason: data.reason === "idle" ? "idle" : "none",
    };
  } catch {
    return { authenticated: false, isAdmin: false };
  }
}

// Menyegarkan fm_seen di server. Hanya dipanggil saat tab admin terlihat
// dan window fokus; kalau gagal karena jaringan, jangan logout.
export async function touchAdminSession(): Promise<void> {
  if (!isSupabaseConfigured()) return;
  try {
    await adminCall("touch");
  } catch {
    // Diamkan: 401 sudah men-trigger event fm:admin-expired di adminCall.
  }
}

export async function signInAdmin(email: string, password: string): Promise<void> {
  if (!isSupabaseConfigured()) {
    throw new Error("Supabase belum dikonfigurasi");
  }

  const { status, data } = await adminCall("login", { email, password });
  if (status !== 200) {
    throw new Error(
      typeof data.message === "string" ? data.message : "Login Supabase gagal"
    );
  }
}

export async function signOutAdmin(): Promise<void> {
  if (!isSupabaseConfigured()) return;
  try {
    await adminCall("logout");
  } catch {
    return;
  }
}

async function adminRequest(
  method: string,
  path: string,
  opts: { query?: string; body?: unknown; prefer?: string } = {}
): Promise<any> {
  const queryIndex = path.indexOf("?");
  const cleanPath = (queryIndex >= 0 ? path.slice(0, queryIndex) : path).trim();
  const pathQuery = queryIndex >= 0 ? path.slice(queryIndex + 1).trim() : "";
  const optionQuery = (opts.query || "").replace(/^\?/, "").trim();
  const query = [pathQuery, optionQuery].filter(Boolean).join("&");
  const { status, data } = await adminCall("proxy", {
    method,
    path: cleanPath,
    query,
    body: opts.body !== undefined ? opts.body : null,
    prefer: opts.prefer || "",
  });

  if (status === 401) {
    throw new Error("Sesi admin sudah kadaluarsa. Silakan login kembali.");
  }
  if (status >= 400) {
    const fallback = status === 403 ? "Akses admin ditolak." : "Gagal memproses permintaan admin.";
    throw new Error(extractErrorMessage(data, fallback));
  }

  return data;
}

function extractErrorMessage(data: unknown, fallback: string): string {
  if (typeof data === "string" && data.trim()) return data.trim();
  if (data && typeof data === "object" && !Array.isArray(data)) {
    const details = data as Record<string, unknown>;
    const parts = [
      details.message,
      details.error,
      details.error_description,
      details.details,
      details.hint,
      details.code ? `[Code: ${details.code}]` : null,
    ].filter(Boolean);
    if (parts.length > 0) return parts.map(String).join(" — ");
  }
  return fallback;
}

export async function notifyDpConfirmed(orderId: string): Promise<void> {
  const data = await adminRequest("POST", "/functions/v1/notify-dp-confirmed", {
    body: { order_id: orderId },
  });
  if (data.ok !== true) {
    throw new Error(String(data.message || "Gagal mengirim notifikasi konfirmasi DP."));
  }
}

async function callVaultPin(payload: Record<string, string>): Promise<Record<string, unknown>> {
  if (!isSupabaseConfigured()) {
    throw new Error("Supabase belum dikonfigurasi");
  }
  const response = await fetch(`${FUNCTIONS_BASE}/vault-otp`, {
    method: "POST",
    headers: supabaseHeaders(),
    body: JSON.stringify(payload),
  });
  const data: unknown = await response.json().catch(() => ({}));
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { ok: false, message: "Respons server tidak valid." };
  }
  return data as Record<string, unknown>;
}

export type VaultAuthMode = "passphrase" | "none";

export interface VaultPreviewResult {
  product: Product;
  authMode: VaultAuthMode;
  secretClue?: string;
  hasRecoveryEmail?: boolean;
  maskedRecoveryEmail?: string;
  recoveryCooldownSeconds?: number;
  hasVault: boolean;
  unlocked: boolean;
  locked: boolean;
}

/**
 * Metadata brankas yang aman ditampilkan sebelum verifikasi Kata Unik.
 * Isi surat/media hanya ikut jika produk memang tidak terkunci.
 */
export async function fetchVaultPreview(productId: string): Promise<VaultPreviewResult | null> {
  const data = await callVaultPin({ action: "preview", product_id: productId });
  if (data.ok !== true || !isRecord(data.product)) return null;
  const rawMode = String(data.auth_mode || "");
  const authMode: VaultAuthMode = rawMode === "passphrase" ? "passphrase" : "none";
  return {
    product: normalizeProduct(data.product as Partial<Product>),
    authMode,
    ...(typeof data.secret_clue === "string" && data.secret_clue
      ? { secretClue: data.secret_clue }
      : {}),
    ...(data.has_recovery_email === true ? { hasRecoveryEmail: true } : {}),
    ...(typeof data.masked_recovery_email === "string" && data.masked_recovery_email
      ? { maskedRecoveryEmail: data.masked_recovery_email }
      : {}),
    ...(typeof data.recovery_cooldown_seconds === "number"
      ? { recoveryCooldownSeconds: data.recovery_cooldown_seconds }
      : {}),
    hasVault: data.has_vault === true,
    unlocked: data.unlocked === true,
    locked: data.locked === true,
  };
}

export async function requestVaultSecretResetOtp(productId: string): Promise<{
  ok: boolean;
  sent: boolean;
  maskedEmail?: string;
  cooldownSeconds?: number;
  noEmail?: boolean;
  locked?: boolean;
  message?: string;
}> {
  const data = await callVaultPin({ action: "request_secret_reset_otp", product_id: productId });
  return {
    ok: data.ok === true,
    sent: data.sent === true,
    ...(typeof data.masked_email === "string" ? { maskedEmail: data.masked_email } : {}),
    ...(typeof data.cooldown_seconds === "number" ? { cooldownSeconds: data.cooldown_seconds } : {}),
    ...(data.no_email === true ? { noEmail: true } : {}),
    ...(data.locked === true ? { locked: true } : {}),
    ...(typeof data.message === "string" ? { message: data.message } : {}),
  };
}

export async function confirmVaultSecretReset(
  productId: string,
  payload: { otp_code: string; secret_clue: string; secret_word: string }
): Promise<{
  ok: boolean;
  secretClue?: string;
  locked?: boolean;
  message?: string;
}> {
  const data = await callVaultPin({
    action: "confirm_secret_reset",
    product_id: productId,
    otp_code: payload.otp_code,
    secret_clue: payload.secret_clue,
    secret_word: payload.secret_word,
  });
  return {
    ok: data.ok === true,
    ...(typeof data.secret_clue === "string" ? { secretClue: data.secret_clue } : {}),
    ...(data.locked === true ? { locked: true } : {}),
    ...(typeof data.message === "string" ? { message: data.message } : {}),
  };
}

export interface VaultOpenResult {
  ok: boolean;
  verified: boolean;
  product?: Product;
  token?: string;
  locked?: boolean;
  attemptsRemaining?: number;
  message?: string;
}

/**
 * Buka isi brankas dengan PIN atau token sesi 30 menit. Isi vault
 * hanya dikirim server setelah PIN valid.
 */
export async function openVault(
  productId: string,
  options: { passphrase?: string; token?: string }
): Promise<VaultOpenResult> {
  const data = await callVaultPin({
    action: "open",
    product_id: productId,
    ...(options.passphrase ? { passphrase: options.passphrase } : {}),
    ...(options.token ? { token: options.token } : {}),
  });
  return {
    ok: data.ok === true,
    verified: data.verified === true,
    ...(isRecord(data.product) ? { product: normalizeProduct(data.product as Partial<Product>) } : {}),
    ...(typeof data.token === "string" ? { token: data.token } : {}),
    ...(data.locked === true ? { locked: true } : {}),
    ...(typeof data.attemptsRemaining === "number" ? { attemptsRemaining: data.attemptsRemaining } : {}),
    ...(typeof data.message === "string" ? { message: data.message } : {}),
  };
}

async function callVaultSetup(payload: Record<string, unknown>): Promise<{
  status: number;
  data: Record<string, unknown>;
}> {
  if (!isSupabaseConfigured()) {
    throw new Error("Supabase belum dikonfigurasi");
  }
  const response = await fetch(`${FUNCTIONS_BASE}/vault-setup`, {
    method: "POST",
    headers: supabaseHeaders(),
    body: JSON.stringify(payload),
  });
  const parsed: unknown = await response.json().catch(() => ({}));
  const data = parsed && typeof parsed === "object" && !Array.isArray(parsed)
    ? parsed as Record<string, unknown>
    : {};
  return { status: response.status, data };
}

export interface VaultGroupItem {
  id: string;
  order_number: string;
  product_name: string;
  nuansa: string;
  inisial: string;
  group_item_index: number;
  group_item_count: number;
  vault_locked: boolean;
  vault_submitted_at: string;
  vault_setup_token: string;
}

export async function fetchVaultSetup(orderId: string): Promise<{
  ok: boolean;
  order?: PreOrder;
  groupItems?: VaultGroupItem[];
  message?: string;
  vaultLocked?: boolean;
  vaultExpired?: boolean;
  dpRequired?: boolean;
  canEditVault?: boolean;
  hasSecretWord?: boolean;
  hasCustomerEmail?: boolean;
  maskedEmail?: string;
  emailOtpCooldown?: number;
  emailOtpLocked?: boolean;
}> {
  const { status, data } = await callVaultSetup({ action: "get", order_id: orderId });
  if (data.expired === true || data.vault_expired === true) {
    return {
      ok: false,
      vaultExpired: true,
      message: String(data.message || "Link konfigurasi sudah kedaluwarsa."),
    };
  }
  const rawOrder = data.order;
  if (status >= 400 || data.ok !== true || !rawOrder || typeof rawOrder !== "object" || Array.isArray(rawOrder)) {
    return {
      ok: false,
      message: String(data.message || "Link tidak valid atau pesanan tidak ditemukan."),
    };
  }
  const rawGroupItems = Array.isArray(data.group_items) ? data.group_items : [];
  const groupItems: VaultGroupItem[] = rawGroupItems
    .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === "object"))
    .map((entry, idx) => ({
      id: String(entry.id || "").trim(),
      order_number: String(entry.order_number || "").trim(),
      product_name: String(entry.product_name || "").trim(),
      nuansa: String(entry.nuansa || "").trim(),
      inisial: String(entry.inisial || "").trim(),
      group_item_index: Number(entry.group_item_index) || idx + 1,
      group_item_count: Number(entry.group_item_count) || rawGroupItems.length || 1,
      vault_locked: entry.vault_locked === true,
      vault_submitted_at: String(entry.vault_submitted_at || "").trim(),
      vault_setup_token: String(entry.vault_setup_token || entry.id || "").trim(),
    }))
    .filter(item => Boolean(item.id && item.vault_setup_token));

  return {
    ok: true,
    order: normalizePreOrder(rawOrder as Partial<PreOrder> & Record<string, unknown>),
    groupItems,
    vaultLocked: data.vault_locked === true,
    vaultExpired: data.vault_expired === true,
    dpRequired: data.dp_required === true,
    canEditVault: data.can_edit_vault === true,
    hasSecretWord: data.has_secret_word === true,
    hasCustomerEmail: data.has_customer_email === true,
    maskedEmail: typeof data.masked_email === "string" ? data.masked_email : "",
    emailOtpCooldown: typeof data.email_otp_cooldown === "number" ? data.email_otp_cooldown : 0,
    emailOtpLocked: data.email_otp_locked === true,
  };
}

export async function requestVaultSetupEmailOtp(
  orderId: string,
  purpose: "unlock_vault" | "reset_secret_word"
): Promise<{
  ok: boolean;
  sent: boolean;
  maskedEmail?: string;
  cooldownSeconds?: number;
  noEmail?: boolean;
  locked?: boolean;
  message: string;
}> {
  const { status, data } = await callVaultSetup({
    action: "request-email-otp",
    order_id: orderId,
    purpose,
  });
  return {
    ok: status < 400 && data.ok === true,
    sent: data.sent === true,
    ...(typeof data.masked_email === "string" ? { maskedEmail: data.masked_email } : {}),
    ...(typeof data.cooldown_seconds === "number" ? { cooldownSeconds: data.cooldown_seconds } : {}),
    ...(data.no_email === true ? { noEmail: true } : {}),
    ...(data.locked === true ? { locked: true } : {}),
    message: String(data.message || "Gagal mengirim kode OTP ke email."),
  };
}

export async function verifyVaultSetupEmailOtpUnlock(
  orderId: string,
  otpCode: string
): Promise<{
  ok: boolean;
  unlocked?: boolean;
  locked?: boolean;
  message: string;
}> {
  const { status, data } = await callVaultSetup({
    action: "verify-email-otp-unlock",
    order_id: orderId,
    otp_code: otpCode,
  });
  return {
    ok: status < 400 && data.ok === true,
    unlocked: data.unlocked === true,
    ...(data.locked === true ? { locked: true } : {}),
    message: String(data.message || "Gagal memverifikasi kode OTP."),
  };
}

export async function verifyVaultSetupEmailOtpResetSecret(
  orderId: string,
  payload: { otp_code: string; vault_secret_clue: string; vault_secret_word: string }
): Promise<{
  ok: boolean;
  secretClue?: string;
  locked?: boolean;
  message: string;
}> {
  const { status, data } = await callVaultSetup({
    action: "verify-email-otp-reset-secret",
    order_id: orderId,
    ...payload,
  });
  return {
    ok: status < 400 && data.ok === true,
    ...(typeof data.secret_clue === "string" ? { secretClue: data.secret_clue } : {}),
    ...(data.locked === true ? { locked: true } : {}),
    message: String(data.message || "Gagal mereset Kata Unik."),
  };
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      const separator = result.indexOf(",");
      if (separator < 0) {
        reject(new Error("Format file tidak valid."));
        return;
      }
      resolve(result.slice(separator + 1));
    };
    reader.onerror = () => reject(new Error("Gagal membaca file."));
    reader.readAsDataURL(file);
  });
}

export interface UploadProgressInfo {
  percent: number;      // 0 - 100
  loadedBytes: number;  // bytes loaded
  totalBytes: number;   // total file size in bytes
}

const DIRECT_UPLOAD_FALLBACK_LIMIT = 3.5 * 1024 * 1024; // Vercel body limit ~4.5 MB

function inferMediaMimeType(fileName: string, fileType: "photo" | "audio" | "video"): string {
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
  return "image/jpeg";
}

export async function uploadVaultMedia(
  orderId: string,
  fileType: "photo" | "audio" | "video",
  file: File,
  onProgress?: (info: UploadProgressInfo) => void,
  slot = 1
): Promise<string> {
  const safeSlot = Number.isInteger(slot) && slot >= 1 && slot <= 4 ? slot : 1;
  let directError: Error | null = null;
  const effectiveMimeType = file.type && file.type !== "application/octet-stream"
    ? file.type
    : inferMediaMimeType(file.name, fileType);

  // 1. Direct Binary Upload via Signed Upload URL.
  //    Bypass limit body Vercel 4.5 MB dan memberi progress event asli dari XHR.
  try {
    const { status, data } = await callVaultSetup({
      action: "get-upload-url",
      order_id: orderId,
      file_type: fileType,
      mime_type: effectiveMimeType,
      file_name: file.name,
      slot: safeSlot,
    });

    if (status >= 400 || data.ok !== true) {
      throw new Error(String(data.message || "Gagal menyiapkan izin unggah media."));
    }
    if (typeof data.signedUrl !== "string" || typeof data.publicUrl !== "string") {
      throw new Error("Server tidak mengembalikan tautan unggah media.");
    }

    let uploadUrl = data.signedUrl;
    if (uploadUrl.startsWith("/")) {
      uploadUrl = `${SUPABASE_URL}/storage/v1${uploadUrl}`;
    }

    await new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("PUT", uploadUrl, true);
      xhr.setRequestHeader("Content-Type", effectiveMimeType);
      xhr.setRequestHeader("x-upsert", "true");
      xhr.timeout = 10 * 60 * 1000;

      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && onProgress) {
          const percent = Math.min(100, Math.round((event.loaded / event.total) * 100));
          onProgress({
            percent,
            loadedBytes: event.loaded,
            totalBytes: event.total,
          });
        }
      };

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          if (onProgress) {
            onProgress({ percent: 100, loadedBytes: file.size, totalBytes: file.size });
          }
          resolve();
        } else {
          let detail = xhr.responseText;
          try {
            const parsed = JSON.parse(xhr.responseText);
            detail = parsed?.message || parsed?.error || detail;
          } catch {
            // Response bukan JSON — pakai teks mentah.
          }
          reject(new Error(`Gagal mengunggah berkas (${xhr.status})${detail ? `: ${detail}` : "."}`));
        }
      };

      xhr.onerror = () => reject(new Error("Koneksi jaringan terputus saat mengunggah media."));
      xhr.ontimeout = () => reject(new Error("Waktu unggah habis. Periksa koneksi internet lalu coba lagi."));

      xhr.send(file);
    });

    if (typeof data.filePath === "string" && data.filePath) {
      const signedRes = await callVaultSetup({
        action: "sign-read-url",
        order_id: orderId,
        file_path: data.filePath,
      });
      if (signedRes.status < 400 && typeof signedRes.data.signedUrl === "string") {
        return signedRes.data.signedUrl;
      }
    }
    return data.publicUrl;
  } catch (error) {
    directError = error instanceof Error ? error : new Error(String(error));
    console.warn("[DIRECT_UPLOAD_FAILED]", directError.message);
  }

  // 2. Fallback Base64 JSON hanya untuk berkas kecil. Berkas besar akan selalu
  //    ditolak Vercel (413), jadi lebih baik menampilkan pesan error yang jelas.
  if (file.size > DIRECT_UPLOAD_FALLBACK_LIMIT) {
    throw new Error(
      directError?.message ||
        "Gagal mengunggah media. Silakan periksa koneksi internet Anda lalu coba lagi."
    );
  }

  if (onProgress) onProgress({ percent: 30, loadedBytes: Math.round(file.size * 0.3), totalBytes: file.size });
  const { status, data } = await callVaultSetup({
    action: "upload",
    order_id: orderId,
    file_type: fileType,
    file_base64: await fileToBase64(file),
    mime_type: effectiveMimeType,
    slot: safeSlot,
  });
  if (status >= 400 || data.ok !== true || typeof data.publicUrl !== "string") {
    throw new Error(String(data.message || "Gagal mengunggah media."));
  }
  if (onProgress) onProgress({ percent: 100, loadedBytes: file.size, totalBytes: file.size });
  return data.publicUrl;
}

export async function saveVaultSetup(
  orderId: string,
  payload: {
    recipient_name?: string;
    sender_name?: string;
    vault_opening_note?: string;
    personal_message: string;
    foto_vault: string;
    vault_photos?: string[];
    vault_photobooth_theme?: string;
    vault_photobooth_config?: Record<string, unknown>;
    vault_letter_style?: Record<string, unknown>;
    vault_moment: string;
    vault_moment_label?: string;
    vault_skin?: string;
    vault_hook_id?: string;
    audio_url: string;
    audio_durasi?: number;
    vault_audio_message?: string;
    video_url: string;
    vault_secret_clue?: string;
    vault_secret_word?: string;
  }
): Promise<{
  ok: boolean;
  message: string;
  locked?: boolean;
  expired?: boolean;
  dpRequired?: boolean;
  authMode?: string;
  secretClue?: string;
}> {
  const { status, data } = await callVaultSetup({
    action: "save",
    order_id: orderId,
    ...payload,
  });
  return {
    ok: status < 400 && data.ok === true,
    message: String(data.message || "Gagal menyimpan Memory Vault."),
    ...(data.locked === true ? { locked: true } : {}),
    ...(data.expired === true ? { expired: true } : {}),
    ...(data.dp_required === true ? { dpRequired: true } : {}),
    ...(typeof data.auth_mode === "string" ? { authMode: data.auth_mode } : {}),
    ...(typeof data.secret_clue === "string" ? { secretClue: data.secret_clue } : {}),
  };
}

export interface ProductCategoryItem {
  id: string;
  name: string;
}

export const DEFAULT_PRODUCT_CATEGORIES: ProductCategoryItem[] = [
  { id: "keychain", name: "Keychain" },
  { id: "bag_charm", name: "Bag Charm" },
  { id: "gelang", name: "Gelang" },
];

export async function fetchProductCategories(): Promise<ProductCategoryItem[]> {
  if (!isSupabaseConfigured()) return DEFAULT_PRODUCT_CATEGORIES;

  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/app_settings?key=eq.product_categories&select=value&limit=1`,
      { headers: supabaseHeaders() }
    );
    if (!res.ok) return DEFAULT_PRODUCT_CATEGORIES;
    const data = await res.json();
    const rawValue = Array.isArray(data) ? data[0]?.value : "";
    if (!rawValue) return DEFAULT_PRODUCT_CATEGORIES;
    const parsed = typeof rawValue === "string" ? JSON.parse(rawValue) : rawValue;
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed
        .filter((item: any) => item && typeof item.name === "string" && item.name.trim())
        .map((item: any) => ({
          id: String(item.id || item.name).toLowerCase().replace(/[^a-z0-9]+/g, "-"),
          name: String(item.name).trim(),
        }));
    }
    return DEFAULT_PRODUCT_CATEGORIES;
  } catch {
    return DEFAULT_PRODUCT_CATEGORIES;
  }
}

export async function updateProductCategories(categories: ProductCategoryItem[]): Promise<void> {
  if (!isSupabaseConfigured()) return;

  const clean = categories.map(c => ({
    id: c.id.trim() || c.name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
    name: c.name.trim(),
  })).filter(c => c.name);

  await adminRequest("POST", "/rest/v1/app_settings", {
    query: "on_conflict=key",
    prefer: "resolution=merge-duplicates",
    body: {
      key: "product_categories",
      value: JSON.stringify(clean),
      updated_at: new Date().toISOString(),
    },
  });
}

export async function fetchWhatsAppNumber(): Promise<string> {
  if (!isSupabaseConfigured()) return FALLBACK_WA_NUMBER;

  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/app_settings?key=eq.wa_number&select=value&limit=1`,
      { headers: supabaseHeaders() }
    );
    if (!res.ok) return FALLBACK_WA_NUMBER;
    const data = await res.json();
    const value = Array.isArray(data) ? data[0]?.value : "";
    return String(value || FALLBACK_WA_NUMBER).trim();
  } catch {
    return FALLBACK_WA_NUMBER;
  }
}

export async function updateWhatsAppNumber(value: string): Promise<void> {
  if (!isSupabaseConfigured()) return;

  const clean = value.trim();
  await adminRequest("POST", "/rest/v1/app_settings", {
    query: "on_conflict=key",
    prefer: "resolution=merge-duplicates",
    body: {
      key: "wa_number",
      value: clean,
      updated_at: new Date().toISOString(),
    },
  });
}

function normalizeTierValue(tier: string): string {
  const normalized = String(tier || "classic").trim().toLowerCase();
  const tierMap: Record<string, string> = {
    lite: "classic",
    home: "masterpiece",
  };
  return tierMap[normalized] || normalized;
}

function tierToDbValue(tier: string): string {
  const normalized = normalizeTierValue(tier);
  const legacyMap: Record<string, string> = {
    classic: "lite",
    signature: "signature",
    masterpiece: "home",
  };
  return legacyMap[normalized] || normalized;
}

function toStringArray(value: unknown): string[] {
  let list: unknown[] = [];
  if (Array.isArray(value)) {
    list = value;
  } else if (typeof value === "string") {
    const raw = value.trim();
    if (!raw) return [];
    if (raw.startsWith("[") || raw.startsWith("\"")) {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) list = parsed;
        else if (typeof parsed === "string") list = [parsed];
      } catch {
        list = [raw];
      }
    } else if (raw.startsWith("{")) {
      // Literal array PostgreSQL: {"https://...","https://..."}
      const matches = raw.match(/"((?:[^"\\]|\\.)*)"/g) || [];
      list = matches.map((item) => item.slice(1, -1).replace(/\\"/g, "\""));
    } else {
      list = raw.split(/[\n,]+/);
    }
  }
  return list
    .map((item) => String(item || "").trim())
    .filter((item) => item.length > 0);
}

const NUANSA_URL_REGEX = /\/nuansa-(crimson-romance|bridgerton-blue|classic-ivory)(?:-[^/.]+)?\.webp/i;

function normalizeColorPhotos(
  rawColorPhotos: unknown,
  galleryPhotos: string[]
): { colorPhotos: Record<string, string>; cleanGallery: string[] } {
  const colorPhotos: Record<string, string> = {};
  if (rawColorPhotos && typeof rawColorPhotos === "object" && !Array.isArray(rawColorPhotos)) {
    for (const [key, val] of Object.entries(rawColorPhotos as Record<string, unknown>)) {
      const url = String(val || "").trim();
      if (key && url) colorPhotos[key] = url;
    }
  }

  const cleanGallery: string[] = [];
  for (const url of galleryPhotos) {
    const match = NUANSA_URL_REGEX.exec(url);
    if (match) {
      const nuansaKey = match[1].toLowerCase();
      if (!colorPhotos[nuansaKey]) {
        colorPhotos[nuansaKey] = url;
      }
      continue;
    }
    cleanGallery.push(url);
  }

  return { colorPhotos, cleanGallery };
}

function normalizeProduct(obj: Partial<Product>): Product {
  const record = obj as Record<string, unknown>;
  const parsedDurasi = Number(obj.audio_durasi ?? record.audio_durasi ?? 0);
  const rawGallery = toStringArray(obj.gallery_photos ?? record.gallery_photos);
  const { colorPhotos, cleanGallery } = normalizeColorPhotos(
    obj.color_photos ?? record.color_photos,
    rawGallery
  );
  return {
    id: String(obj.id || "").trim(),
    nama_produk: String(obj.nama_produk || "").trim(),
    kategori: String(obj.kategori ?? record.kategori ?? "").trim(),
    tier: normalizeTierValue(String(obj.tier || "classic")),
    harga: String(obj.harga || "").trim(),
    bunga: String(obj.bunga || "").trim(),
    deskripsi: String(obj.deskripsi || "").trim(),
    bahan: String(obj.bahan || "").trim(),
    ukuran: String(obj.ukuran || "").trim(),
    nama_pembeli: String(obj.nama_pembeli || "").trim(),
    dari: String(obj.dari || "").trim(),
    pesan_personal: String(obj.pesan_personal || "").trim(),
    foto_produk: String(obj.foto_produk || "").trim(),
    foto_qr: String(obj.foto_qr || record.foto_QR || "").trim(),
    audio_url: String(obj.audio_url || record.audio_url || "").trim(),
    audio_durasi: Number.isFinite(parsedDurasi) ? Math.max(0, Math.round(parsedDurasi)) : 0,
    vault_audio_message: String(obj.vault_audio_message || record.vault_audio_message || "").trim(),
    video_url: String(obj.video_url || record.video_url || "").trim(),
    foto_vault: String(obj.foto_vault || record.foto_vault || "").trim(),
    gallery_photos: cleanGallery,
    color_photos: colorPhotos,
    vault_photos: toStringArray(obj.vault_photos ?? record.vault_photos),
    vault_photobooth_theme: String(obj.vault_photobooth_theme || record.vault_photobooth_theme || "").trim(),
    vault_photobooth_config:
      obj.vault_photobooth_config && typeof obj.vault_photobooth_config === "object" && !Array.isArray(obj.vault_photobooth_config)
        ? (obj.vault_photobooth_config as Record<string, unknown>)
        : record.vault_photobooth_config && typeof record.vault_photobooth_config === "object" && !Array.isArray(record.vault_photobooth_config)
          ? (record.vault_photobooth_config as Record<string, unknown>)
          : {},
    vault_letter_style:
      obj.vault_letter_style && typeof obj.vault_letter_style === "object" && !Array.isArray(obj.vault_letter_style)
        ? (obj.vault_letter_style as Record<string, unknown>)
        : record.vault_letter_style && typeof record.vault_letter_style === "object" && !Array.isArray(record.vault_letter_style)
          ? (record.vault_letter_style as Record<string, unknown>)
          : {},
    vault_moment: String(obj.vault_moment ?? record.vault_moment ?? "").trim() || null,
    vault_moment_label: String(obj.vault_moment_label ?? record.vault_moment_label ?? "").trim(),
    vault_opening_note: String(obj.vault_opening_note ?? record.vault_opening_note ?? "").trim(),
    vault_skin: String(obj.vault_skin ?? record.vault_skin ?? "").trim(),
    vault_hook_id: String(obj.vault_hook_id ?? record.vault_hook_id ?? "").trim(),
    is_catalog: Boolean(obj.is_catalog ?? record.is_catalog ?? false),
    recipient_whatsapp: String(obj.recipient_whatsapp || record.recipient_whatsapp || "").trim(),
    order_id: String(obj.order_id || record.order_id || "").trim() || null,
    status: String(obj.status || "active").trim(),
    deleted_at: obj.deleted_at ? String(obj.deleted_at) : null,
  };
}

function isMissingGalleryColumn(errorText: string): boolean {
  return /gallery_photos/i.test(errorText) && /(does not exist|schema cache|column)/i.test(errorText);
}

function isMissingColorPhotosColumn(errorText: string): boolean {
  return /color_photos/i.test(errorText) && /(does not exist|schema cache|column)/i.test(errorText);
}

function productPayload(
  product: Product,
  status = product.status || "active",
  useLegacyTier = false,
  options?: { omitColorPhotos?: boolean; omitGalleryPhotos?: boolean }
) {
  const payload: Record<string, unknown> = {
    id: product.id.trim(),
    nama_produk: product.nama_produk.trim(),
    tier: useLegacyTier ? tierToDbValue(product.tier) : normalizeTierValue(product.tier),
    harga: product.harga.trim(),
    bunga: product.bunga.trim(),
    deskripsi: product.deskripsi.trim(),
    bahan: product.bahan.trim(),
    ukuran: product.ukuran.trim(),
    nama_pembeli: product.nama_pembeli.trim(),
    dari: product.dari.trim(),
    pesan_personal: product.pesan_personal.trim(),
    foto_produk: product.foto_produk.trim(),
    foto_qr: product.foto_qr.trim(),
    audio_url: (product.audio_url || "").trim(),
    audio_durasi: Number(product.audio_durasi) || 0,
    video_url: (product.video_url || "").trim(),
    foto_vault: (product.foto_vault || "").trim(),
    is_catalog: Boolean(product.is_catalog),
    recipient_whatsapp: normalizeWhatsApp(product.recipient_whatsapp || ""),
    order_id: product.order_id || null,
    status,
  };

  if (product.kategori !== undefined) {
    payload.kategori = product.kategori.trim();
  }

  const cleanColorPhotos: Record<string, string> = {};
  if (product.color_photos) {
    for (const [key, val] of Object.entries(product.color_photos)) {
      const url = String(val || "").trim();
      if (key && url) cleanColorPhotos[key] = url;
    }
  }

  if (!options?.omitColorPhotos && product.color_photos !== undefined) {
    payload.color_photos = cleanColorPhotos;
  }

  // Hanya kirim saat field tersedia agar update produk lama tidak
  // mengosongkan galeri yang sudah tersimpan.
  if (!options?.omitGalleryPhotos) {
    if (options?.omitColorPhotos) {
      // Fallback sebelum migrasi `color_photos` dijalankan: simpan URL varian warna
      // (yang punya pola `/nuansa-<id>...webp`) ke `gallery_photos` (maks 4 item).
      const colorUrls = Object.values(cleanColorPhotos);
      const galleryUrls = Array.isArray(product.gallery_photos)
        ? toStringArray(product.gallery_photos)
        : [];
      payload.gallery_photos = Array.from(new Set([...colorUrls, ...galleryUrls])).slice(0, 4);
    } else if (Array.isArray(product.gallery_photos)) {
      payload.gallery_photos = toStringArray(product.gallery_photos);
    }
  }

  return payload;
}

function normalizePreOrder(obj: Partial<PreOrder> & Record<string, unknown>): PreOrder {
  return {
    id: String(obj.id || "").trim(),
    order_number: String(obj.order_number || "").trim(),
    group_id: String(obj.group_id || "").trim(),
    group_number: String(obj.group_number || "").trim(),
    group_item_index: Number(obj.group_item_index) || 0,
    group_item_count: Number(obj.group_item_count) || 0,
    group_total_amount: Number(obj.group_total_amount) || 0,
    group_dp_amount: Number(obj.group_dp_amount) || 0,
    total_amount: Number(obj.total_amount) || 0,
    dp_amount: Number(obj.dp_amount) || 0,
    nuansa: String(obj.nuansa || "").trim(),
    inisial: String(obj.inisial || "").trim(),
    customer_name: String(obj.customer_name || "").trim(),
    customer_email: String(obj.customer_email || "").trim().toLowerCase(),
    whatsapp: String(obj.whatsapp || "").trim(),
    shipping_city: String(obj.shipping_city || "").trim(),
    shipping_address: String(obj.shipping_address || "").trim(),
    recipient_whatsapp: String(obj.recipient_whatsapp || "").trim(),
    product_id: String(obj.product_id || "").trim(),
    product_name: String(obj.product_name || "").trim(),
    custom_request: String(obj.custom_request || "").trim(),
    recipient_name: String(obj.recipient_name || "").trim(),
    sender_name: String(obj.sender_name || "").trim(),
    personal_message: String(obj.personal_message || "").trim(),
    foto_vault: String(obj.foto_vault || "").trim(),
    vault_photos: toStringArray(obj.vault_photos),
    vault_photobooth_theme: String(obj.vault_photobooth_theme || "").trim(),
    vault_photobooth_config:
      obj.vault_photobooth_config && typeof obj.vault_photobooth_config === "object" && !Array.isArray(obj.vault_photobooth_config)
        ? (obj.vault_photobooth_config as Record<string, unknown>)
        : {},
    vault_letter_style:
      obj.vault_letter_style && typeof obj.vault_letter_style === "object" && !Array.isArray(obj.vault_letter_style)
        ? (obj.vault_letter_style as Record<string, unknown>)
        : {},
    vault_moment: String(obj.vault_moment ?? "").trim() || null,
    vault_moment_label: String(obj.vault_moment_label || "").trim(),
    vault_opening_note: String(obj.vault_opening_note || "").trim(),
    vault_skin: String(obj.vault_skin || "").trim(),
    vault_hook_id: String(obj.vault_hook_id || "").trim(),
    vault_secret_clue: String(obj.vault_secret_clue || "").trim(),
    audio_url: String(obj.audio_url || "").trim(),
    audio_durasi: Number(obj.audio_durasi) || 0,
    vault_audio_message: String(obj.vault_audio_message || "").trim(),
    video_url: String(obj.video_url || "").trim(),
    video_addon: obj.video_addon === true,
    vault_submitted_at: String(obj.vault_submitted_at || "").trim(),
    vault_setup_token: String(obj.vault_setup_token || "").trim(),
    vault_setup_expires_at: String(obj.vault_setup_expires_at || "").trim(),
    vault_locked_at: String(obj.vault_locked_at || "").trim(),
    status: String(obj.status || "new").trim(),
    created_at: String(obj.created_at || "").trim(),
  };
}

// Lightweight normalizer for catalog cards — only the public columns.
function normalizeCatalogProduct(obj: Record<string, unknown>): CatalogProduct {
  const rawGallery = toStringArray(obj.gallery_photos);
  const { colorPhotos, cleanGallery } = normalizeColorPhotos(obj.color_photos, rawGallery);
  return {
    id: String(obj.id || "").trim(),
    nama_produk: String(obj.nama_produk || "").trim(),
    kategori: String(obj.kategori ?? "").trim(),
    tier: normalizeTierValue(String(obj.tier || "classic")),
    harga: String(obj.harga || "").trim(),
    deskripsi: String(obj.deskripsi || "").trim(),
    foto_produk: String(obj.foto_produk || "").trim(),
    gallery_photos: cleanGallery,
    color_photos: colorPhotos,
    bunga: String(obj.bunga || "").trim(),
    is_catalog: Boolean(obj.is_catalog ?? true),
  };
}

// Public catalog query — only the columns needed for the card grid.
// Heavy detail fields (pesan_personal, foto_qr, nama_pembeli, etc.) are
// excluded here and only fetched on demand via fetchProductById.
const CATALOG_SELECT_VARIANTS = [
  "id,nama_produk,tier,harga,bunga,kategori,deskripsi,foto_produk,gallery_photos,color_photos,is_catalog",
  "id,nama_produk,tier,harga,bunga,kategori,deskripsi,foto_produk,gallery_photos,is_catalog",
  "id,nama_produk,tier,harga,bunga,kategori,deskripsi,foto_produk,is_catalog",
];

async function fetchCatalogFromSupabase(_category?: CatalogCategory): Promise<CatalogProduct[] | null> {
  if (!isSupabaseConfigured()) return null;

  const all: CatalogProduct[] = [];
  let selectIndex = 0;
  try {
    for (let page = 0; page < PUBLIC_PRODUCTS_MAX_PAGES; page++) {
      const offset = page * PUBLIC_PRODUCTS_PAGE_SIZE;
      let res: Response | null = null;
      while (selectIndex < CATALOG_SELECT_VARIANTS.length) {
        const query = new URLSearchParams({
          select: CATALOG_SELECT_VARIANTS[selectIndex],
          status: "eq.active",
          is_catalog: "eq.true",
          order: "created_at.desc",
          limit: String(PUBLIC_PRODUCTS_PAGE_SIZE),
          offset: String(offset),
        });
        res = await fetch(
          `${SUPABASE_URL}/rest/v1/products?${query}`,
          { headers: supabaseHeaders() }
        );
        if (res.ok) break;
        selectIndex += 1;
      }
      if (!res || !res.ok) return null;
      const data = await res.json();
      if (!Array.isArray(data)) return null;
      const rows = data
        .map(normalizeCatalogProduct)
        .filter((p) => p.id && p.nama_produk);
      all.push(...rows);
      if (rows.length < PUBLIC_PRODUCTS_PAGE_SIZE) break;
    }
    return all;
  } catch (error) {
    if (import.meta.env.PROD) {
      console.error(error);
    }
    return null;
  }
}

/** Fetch public catalog products, optionally filtered by their storefront category. */
export async function fetchCatalogProducts(category?: CatalogCategory): Promise<CatalogProduct[]> {
  if (category) {
    const categoryRows = await fetchCatalogFromSupabase(category);
    return categoryRows ?? [];
  }

  const cached = cachedCatalog;
  const ttl = cached && cached.length === 0 ? EMPTY_CACHE_TTL : CACHE_TTL;
  if (cached && Date.now() - cacheTime < ttl) {
    return cached;
  }

  const rows = await fetchCatalogFromSupabase();
  // Hanya produk riil dari Supabase. Tidak ada lagi fallback dummy:
  // jika katalog kosong, halaman menampilkan empty state.
  const resolvedRows = rows ?? cachedCatalog ?? [];
  cachedCatalog = resolvedRows;
  cacheTime = Date.now();
  return resolvedRows;
}

// Kolom eksplisit (bukan select=*). created_at/updated_at terakhir
// tidak diambil: tidak dipakai UI admin.
const MANAGED_PRODUCTS_SELECT =
  "id,nama_produk,kategori,tier,harga,bunga,deskripsi,bahan,ukuran,nama_pembeli,dari,pesan_personal,foto_produk,foto_qr,gallery_photos,color_photos,audio_url,audio_durasi,video_url,foto_vault,vault_photos,vault_photobooth_theme,vault_photobooth_config,vault_letter_style,vault_moment,vault_moment_label,vault_opening_note,vault_skin,vault_hook_id,is_catalog,recipient_whatsapp,order_id,status,deleted_at";

function invalidateProductCaches() {
  cachedCatalog = null;
  cachedProducts = null;
}

export async function fetchManagedProducts(): Promise<Product[]> {
  if (!isSupabaseConfigured()) {
    const catalog = await fetchCatalogProducts();
    return catalog.map(p => normalizeProduct(p));
  }

  const all: Product[] = [];
  for (let page = 0; page < MANAGED_PRODUCTS_MAX_PAGES; page++) {
    const offset = page * MANAGED_PRODUCTS_PAGE_SIZE;
    const queryFor = (select: string) =>
      `select=${select}&order=created_at.desc&limit=${MANAGED_PRODUCTS_PAGE_SIZE}&offset=${offset}`;
    let data: unknown;
    let select = MANAGED_PRODUCTS_SELECT;
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        data = await adminRequest("GET", "/rest/v1/products", {
          query: queryFor(select),
        });
        break;
      } catch (error) {
        // Fallback sebelum migrasi baru diterapkan: buang hanya kolom
        // yang belum ada, lalu coba lagi. Jangan sampai panel Admin
        // kosong hanya karena satu kolom opsional belum dimigrasikan.
        const message = error instanceof Error ? error.message : "";
        const match = message.match(/column\s+(?:[\w"]+\.)?([a-z_]+)\s+does not exist/i);
        const missing = match?.[1] || (/gallery_photos/i.test(message) ? "gallery_photos" : "");
        if (!missing || !select.split(",").includes(missing)) throw error;
        select = select.split(",").filter(col => col !== missing).join(",");
      }
    }
    if (data === undefined) {
      throw new Error("Gagal memuat daftar produk");
    }
    if (!Array.isArray(data)) {
      throw new Error("Gagal memuat daftar produk");
    }
    const rows = data
      .map(normalizeProduct)
      .filter((p: Product) => p.id && p.nama_produk);
    all.push(...rows);
    if (rows.length < MANAGED_PRODUCTS_PAGE_SIZE) break;
  }
  return all;
}

export async function fetchProductById(id: string): Promise<Product | null> {
  if (!id || id.length > 120 || !isSupabaseConfigured()) return null;
  const normalizedId = id.trim().toUpperCase();

    const baseSelect =
    "id,nama_produk,kategori,tier,harga,bunga,deskripsi,bahan,ukuran,foto_produk,foto_qr";
  const urlFor = (select: string) =>
    `${SUPABASE_URL}/rest/v1/products?id=eq.${encodeURIComponent(normalizedId)}&status=eq.active&select=${select},is_catalog,status&limit=1`;

  try {
    // Kolom aman untuk publik. Isi Memory Vault (surat, foto, audio,
    // video, nama penerima, nomor WA penerima) tidak lagi dapat dibaca
    // lewat PostgREST — gunakan fetchVaultPreview/openVault.
    let res = await fetch(urlFor(`${baseSelect},gallery_photos,color_photos`), { headers: supabaseHeaders() });
    if (!res.ok) {
      res = await fetch(urlFor(`${baseSelect},gallery_photos`), { headers: supabaseHeaders() });
    }
    // Sebelum migrasi `gallery_photos` / `color_photos` dijalankan, fallback ke kolom lama
    // agar halaman detail tetap tampil.
    if (!res.ok) {
      res = await fetch(urlFor(baseSelect), { headers: supabaseHeaders() });
    }
    if (!res.ok) return null;
    const data = await res.json();
    const row = Array.isArray(data) ? data[0] : data;
    if (!row) return null;
    const normalized = normalizeProduct(row);
    return normalized.id ? normalized : null;
  } catch {
    return null;
  }
}

export const fetchProductDetailById = fetchProductById;

const supabase = {
  storage: {
    from: (bucket: string) => ({
      getPublicUrl: (path: string) => ({
        data: {
          publicUrl: SUPABASE_URL
            ? `${SUPABASE_URL}/storage/v1/object/public/${bucket}/${path.replace(/^\/+/, "")}`
            : path,
        },
      }),
    }),
  },
};

export const getVaultAudioUrl = (filePath: string): string => {
  if (!filePath) return "";
  if (filePath.startsWith("http")) return filePath;
  const { data } = supabase.storage.from("vault-media").getPublicUrl(filePath);
  return data.publicUrl;
};

export async function createProduct(product: Product): Promise<Product> {
  if (!isSupabaseConfigured()) {
    throw new Error("Simpan produk hanya tersedia saat Supabase aktif");
  }

  let useLegacyTier = false;
  let omitColorPhotos = false;
  let omitGalleryPhotos = false;

  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const data = await adminRequest("POST", "/rest/v1/products", {
        prefer: "return=representation",
        body: productPayload(product, "active", useLegacyTier, { omitColorPhotos, omitGalleryPhotos }),
      });
      invalidateProductCaches();
      return normalizeProduct(Array.isArray(data) ? data[0] : data);
    } catch (error) {
      const errorText = error instanceof Error ? error.message : "";
      if (!useLegacyTier && isTierConstraintError(errorText)) {
        useLegacyTier = true;
        continue;
      }
      if (!omitColorPhotos && isMissingColorPhotosColumn(errorText)) {
        omitColorPhotos = true;
        continue;
      }
      if (!omitGalleryPhotos && isMissingGalleryColumn(errorText)) {
        omitGalleryPhotos = true;
        continue;
      }
      throw error;
    }
  }
  throw new Error("Gagal menyimpan produk");
}

export async function updateProduct(id: string, product: Product): Promise<Product> {
  if (!isSupabaseConfigured()) {
    throw new Error("Update produk hanya tersedia saat Supabase aktif");
  }

  let useLegacyTier = false;
  let omitColorPhotos = false;
  let omitGalleryPhotos = false;

  for (let attempt = 0; attempt < 4; attempt++) {
    const body = {
      ...productPayload(product, product.status || "active", useLegacyTier, {
        omitColorPhotos,
        omitGalleryPhotos,
      }),
      id,
      updated_at: new Date().toISOString(),
    };
    try {
      const data = await adminRequest("PATCH", "/rest/v1/products", {
        query: `id=eq.${encodeURIComponent(id)}`,
        prefer: "return=representation",
        body,
      });
      invalidateProductCaches();
      return normalizeProduct(Array.isArray(data) ? data[0] : data);
    } catch (error) {
      const errorText = error instanceof Error ? error.message : "";
      if (!useLegacyTier && isTierConstraintError(errorText)) {
        useLegacyTier = true;
        continue;
      }
      if (!omitColorPhotos && isMissingColorPhotosColumn(errorText)) {
        omitColorPhotos = true;
        continue;
      }
      if (!omitGalleryPhotos && isMissingGalleryColumn(errorText)) {
        omitGalleryPhotos = true;
        continue;
      }
      throw error;
    }
  }
  throw new Error("Gagal memperbarui produk");
}

function extractStoragePath(url: string): string | null {
  const publicObjectPrefix = "/storage/v1/object/public/product-images/";
  try {
    const pathname = new URL(url).pathname;
    if (!pathname.startsWith(publicObjectPrefix)) return null;
    const objectPath = decodeURIComponent(pathname.slice(publicObjectPrefix.length));
    const segments = objectPath.split("/");
    if (!objectPath || segments.some(segment => !segment || segment === "." || segment === "..")) {
      return null;
    }
    return objectPath;
  } catch {
    return null;
  }
}

export async function archiveProduct(id: string): Promise<void> {
  if (!isSupabaseConfigured()) {
    throw new Error("Arsip produk hanya tersedia saat Supabase aktif");
  }

  await adminRequest("PATCH", "/rest/v1/products", {
    query: `id=eq.${encodeURIComponent(id)}`,
    body: { deleted_at: new Date().toISOString() },
  });
  invalidateProductCaches();
}

export async function restoreProduct(id: string): Promise<void> {
  if (!isSupabaseConfigured()) {
    throw new Error("Pulihkan produk hanya tersedia saat Supabase aktif");
  }

  await adminRequest("PATCH", "/rest/v1/products", {
    query: `id=eq.${encodeURIComponent(id)}`,
    body: { deleted_at: null },
  });
  invalidateProductCaches();
}

export async function deleteProduct(
  id: string,
  storageUrls: (string | undefined)[] = []
): Promise<void> {
  if (!isSupabaseConfigured()) {
    throw new Error("Hapus produk hanya tersedia saat Supabase aktif");
  }

  await adminRequest("DELETE", "/rest/v1/products", {
    query: `id=eq.${encodeURIComponent(id)}`,
  });
  invalidateProductCaches();

  const storagePaths = [...new Set(
    storageUrls
      .filter((url): url is string => Boolean(url))
      .map(extractStoragePath)
      .filter((path): path is string => path !== null)
  )];
  const cleanupResults = await Promise.allSettled(storagePaths.map(async objectPath => {
    const encodedPath = objectPath.split("/").map(encodeURIComponent).join("/");
    const { status, data } = await adminCall("proxy", {
      method: "DELETE",
      path: `/storage/v1/object/product-images/${encodedPath}`,
    });
    if (status >= 400) {
      throw new Error(extractErrorMessage(data, "Gagal menghapus objek Storage."));
    }
  }));
  cleanupResults.forEach((result, index) => {
    if (result.status === "rejected") {
      console.warn(
        `[PRODUCT_STORAGE_CLEANUP_ERROR] Could not delete product image ${storagePaths[index]}:`,
        result.reason
      );
    }
  });
}

export interface PreOrderSubmitMeta {
  honeypot?: string;
  fillMs?: number;
}

export async function createGroupPreOrder(
  group: PreOrderGroupInput,
  meta: PreOrderSubmitMeta = {}
): Promise<PreOrderGroupSubmissionResult> {
  if (!isSupabaseConfigured()) {
    throw new Error("Supabase belum dikonfigurasi untuk menerima pre-order");
  }

  const res = await fetch(PREORDER_FUNCTION, {
    method: "POST",
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      customer_name: group.customer_name.trim(),
      customer_email: group.customer_email.trim().toLowerCase(),
      whatsapp: normalizeWhatsApp(group.whatsapp),
      is_vip: Boolean(group.is_vip),
      shipping_city: (group.shipping_city || "").trim(),
      shipping_address: (group.shipping_address || "").trim(),
      items: group.items.map(item => ({
        product_id: item.product_id.trim(),
        product_name: (item.product_name || "").trim(),
        qty: Math.max(1, Math.floor(Number(item.qty) || 1)),
        nuansa: item.nuansa,
        inisial: item.inisial.trim(),
        video_addon: item.video_addon === true,
      })),
      website: meta.honeypot || "",
      fill_ms: Number.isFinite(meta.fillMs) ? meta.fillMs : 0,
    }),
  });

  const data = await res.json().catch(() => ({}));

  if (res.status === 429) {
    throw new Error(data.message || "Terlalu banyak permintaan. Silakan coba lagi nanti.");
  }

  if (!res.ok) {
    const firstError =
      Array.isArray(data.errors) && data.errors.length > 0
        ? data.errors[0]?.message
        : undefined;
    throw new Error(firstError || data.message || "Gagal mengirim pre-order");
  }

  return {
    success: data.success === true,
    groupId: String(data.groupId || ""),
    groupNumber: String(data.groupNumber || ""),
    orderIds: Array.isArray(data.orderIds) ? data.orderIds.map(String) : [],
    orderNumbers: Array.isArray(data.orderNumbers) ? data.orderNumbers.map(String) : [],
    orderId: String(data.orderId || data.id || ""),
    orderNumber: String(data.orderNumber || ""),
    totalAmount: Number(data.totalAmount || 0),
    dpAmount: Number(data.dpAmount || 0),
    itemCount: Number(data.itemCount || 0),
    waStatus: "manual_redirect",
  };
}

function isTierConstraintError(message: string): boolean {
  const lower = String(message || "").toLowerCase();
  return /products_tier_check|check.*tier|tier.*check|invalid.*tier|constraint.*tier/.test(lower);
}

// Kolom eksplisit (bukan select=*). updated_at tidak dipakai UI.
const PREORDER_SELECT =
  "id,order_number,group_id,group_number,group_item_index,group_item_count,group_total_amount,group_dp_amount,total_amount,dp_amount,nuansa,inisial,customer_name,customer_email,whatsapp,shipping_city,shipping_address,product_id,product_name,custom_request,recipient_name,sender_name,personal_message,recipient_whatsapp,foto_vault,vault_photos,vault_photobooth_theme,vault_photobooth_config,vault_letter_style,vault_moment,vault_moment_label,vault_opening_note,vault_skin,vault_hook_id,vault_secret_clue,audio_url,audio_durasi,vault_audio_message,video_url,video_addon,vault_submitted_at,vault_setup_token,vault_setup_expires_at,vault_locked_at,status,created_at";

export interface PreOrderPage {
  orders: PreOrder[];
  hasMore: boolean;
  total: number | null;
}

export interface PreOrderStatusCounts {
  new: number;
  waiting_dp: number;
  dp_verified: number;
  completed: number;
  cancelled: number;
}

function parseContentRangeTotal(value: string | null): number | null {
  if (!value) return null;
  const match = /^(?:\d+-\d+|\*)\/(\d+|\*)$/.exec(value.trim());
  if (!match) return null;
  const total = match[1];
  return total === "*" ? null : Number(total);
}

export async function fetchPreOrders(offset = 0): Promise<PreOrderPage> {
  if (!isSupabaseConfigured()) {
    return { orders: [], hasMore: false, total: null };
  }

  const { status, data, headers } = await (async () => {
    // Sebelum migrasi celebration diterapkan, buang kolom yang belum ada
    // agar panel Admin tetap bisa dibuka. Kolom tersebut hanya metadata.
    let select = PREORDER_SELECT;
    let last = await adminCall("proxy", {
      method: "GET",
      path: "/rest/v1/preorder_orders",
      query: `select=${select}&order=created_at.desc&limit=${PREORDER_PAGE_SIZE}&offset=${offset}`,
      prefer: "count=exact",
    });
    for (let attempt = 0; attempt < 5 && last.status >= 400; attempt++) {
      const message = String(
        (last.data as Record<string, unknown> | null)?.message ||
          (last.data as Record<string, unknown> | null)?.details ||
          ""
      );
      const match = message.match(/column\s+(?:[\w"]+\.)?([a-z_]+)\s+does not exist/i);
      const missing = match?.[1] || "";
      if (!missing || !select.split(",").includes(missing)) break;
      select = select.split(",").filter(col => col !== missing).join(",");
      last = await adminCall("proxy", {
        method: "GET",
        path: "/rest/v1/preorder_orders",
        query: `select=${select}&order=created_at.desc&limit=${PREORDER_PAGE_SIZE}&offset=${offset}`,
        prefer: "count=exact",
      });
    }
    return last;
  })();

  if (status === 401) {
    throw new Error("Sesi admin sudah kadaluarsa. Silakan login kembali.");
  }
  if (status === 403) {
    throw new Error(
      typeof data.message === "string" ? data.message : "Akses admin ditolak."
    );
  }
  if (status >= 400) {
    const msg = String(data.message || data.details || data.hint || "");
    throw new Error(msg || "Gagal memuat pre-order.");
  }

  const orders = (Array.isArray(data) ? data : []).map(normalizePreOrder);
  const total = parseContentRangeTotal(headers.get("content-range"));
  const hasMore =
    total === null ? orders.length === PREORDER_PAGE_SIZE : offset + orders.length < total;

  return { orders, hasMore, total };
}

export async function fetchPreOrderStatusCounts(): Promise<PreOrderStatusCounts> {
  if (!isSupabaseConfigured()) {
    return { new: 0, waiting_dp: 0, dp_verified: 0, completed: 0, cancelled: 0 };
  }

  const statusFilters: Record<keyof PreOrderStatusCounts, string> = {
    new: "new",
    waiting_dp: "waiting_dp",
    dp_verified: "dp_verified,in_production,in_progress",
    completed: "completed,paid",
    cancelled: "cancelled",
  };
  const statusKeys = ["new", "waiting_dp", "dp_verified", "completed", "cancelled"] as const;
  const counts = await Promise.all(
    statusKeys.map(async statusKey => {
      const { status, data, headers } = await adminCall("proxy", {
        method: "GET",
        path: "/rest/v1/preorder_orders",
        query: `select=id&status=in.(${statusFilters[statusKey]})&limit=1&order=created_at.desc`,
        prefer: "count=exact",
      });
      if (status >= 400) {
        const message = typeof data.message === "string" ? data.message : "Gagal memuat jumlah pre-order.";
        throw new Error(message);
      }
      const total = parseContentRangeTotal(headers.get("content-range"));
      if (total === null) throw new Error("Jumlah pre-order tidak tersedia dari Supabase.");
      return [statusKey, total] as const;
    })
  );
  const result: PreOrderStatusCounts = {
    new: 0,
    waiting_dp: 0,
    dp_verified: 0,
    completed: 0,
    cancelled: 0,
  };
  for (const [statusKey, count] of counts) result[statusKey] = count;
  return result;
}

export async function updatePreOrderStatus(id: string, status: string): Promise<void> {
  if (!isSupabaseConfigured()) {
    throw new Error("Supabase belum dikonfigurasi");
  }

  const now = new Date().toISOString();
  await adminRequest("PATCH", "/rest/v1/preorder_orders", {
    query: `id=eq.${encodeURIComponent(id)}`,
    body: {
      status,
      updated_at: now,
      ...(status === "dp_verified" ? { dp_verified_at: now } : {}),
    },
  });
}

export async function updatePreOrderGroupStatus(groupId: string, status: string): Promise<void> {
  if (!isSupabaseConfigured()) {
    throw new Error("Supabase belum dikonfigurasi");
  }
  if (!groupId) {
    throw new Error("Grup pre-order tidak ditemukan");
  }

  const now = new Date().toISOString();

  // Cascade ke semua karya dalam grup agar gate DP vault ikut terbuka.
  await adminRequest("PATCH", "/rest/v1/preorder_orders", {
    query: `group_id=eq.${encodeURIComponent(groupId)}`,
    body: {
      status,
      updated_at: now,
      ...(status === "dp_verified" ? { dp_verified_at: now } : {}),
    },
  });

  await adminRequest("PATCH", "/rest/v1/preorder_groups", {
    query: `id=eq.${encodeURIComponent(groupId)}`,
    body: {
      status,
      updated_at: now,
      ...(status === "dp_verified" ? { dp_verified_at: now } : {}),
    },
  });
}

export async function updatePreOrderEmail(
  id: string,
  email: string,
  groupId?: string
): Promise<void> {
  if (!isSupabaseConfigured()) {
    throw new Error("Supabase belum dikonfigurasi");
  }
  const cleanEmail = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail) || cleanEmail.length > 160) {
    throw new Error("Format alamat email tidak valid.");
  }

  const now = new Date().toISOString();
  if (groupId) {
    await adminRequest("PATCH", "/rest/v1/preorder_orders", {
      query: `group_id=eq.${encodeURIComponent(groupId)}`,
      body: { customer_email: cleanEmail, updated_at: now },
    });
    await adminRequest("PATCH", "/rest/v1/preorder_groups", {
      query: `id=eq.${encodeURIComponent(groupId)}`,
      body: { customer_email: cleanEmail, updated_at: now },
    });
    return;
  }

  await adminRequest("PATCH", "/rest/v1/preorder_orders", {
    query: `id=eq.${encodeURIComponent(id)}`,
    body: { customer_email: cleanEmail, updated_at: now },
  });
}

export function tierLabel(tier: string): string {
  const labels: Record<string, string> = {
    classic: "A Chapter Classic",
    signature: "A Chapter Signature",
    masterpiece: "A Chapter Masterpiece",
  };
  return labels[normalizeTierValue(tier)] || "A Chapter";
}

export interface OrderStatusItem {
  order_number: string;
  product_name: string;
  nuansa: string;
  inisial: string;
  status: string;
  dp_verified_at: string | null;
  vault_locked: boolean;
  vault_setup_url: string | null;
}

export interface OrderStatusLookupResult {
  ok: boolean;
  message?: string;
  summary?: {
    group_number: string;
    customer_name: string;
    status: string;
    total_amount: number;
    dp_amount: number;
    created_at: string | null;
    dp_verified_at: string | null;
    item_count: number;
  };
  items?: OrderStatusItem[];
}

export async function lookupOrderStatus(
  orderNumber: string,
  phoneLast4: string
): Promise<OrderStatusLookupResult> {
  if (!isSupabaseConfigured()) {
    return { ok: false, message: "Layanan pelacakan belum tersedia saat ini." };
  }

  const res = await fetch(`${FUNCTIONS_BASE}/order-status`, {
    method: "POST",
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      order_number: orderNumber,
      phone_last4: phoneLast4,
    }),
  });

  const data = await res.json().catch(() => ({}));
  return {
    ok: res.ok && data.ok === true,
    message: typeof data.message === "string" ? data.message : undefined,
    summary: data.summary,
    items: Array.isArray(data.items) ? data.items : undefined,
  };
}
