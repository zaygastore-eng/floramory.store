import {
  FUNCTIONS_BASE,
  SUPABASE_URL,
  isRecord,
  isSupabaseConfigured,
  supabaseHeaders,
} from "./client";
import { normalizePreOrder } from "./preorder";
import { normalizeProduct } from "./products";
import type {
  PreOrder,
  Product,
  UploadProgressInfo,
  VaultAuthMode,
  VaultGroupItem,
  VaultOpenResult,
  VaultPreviewResult,
} from "./types";

async function callVaultOtp(payload: Record<string, string>): Promise<Record<string, unknown>> {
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

/**
 * Metadata brankas yang aman ditampilkan sebelum verifikasi Kata Unik.
 * Isi surat/media hanya ikut jika produk memang tidak terkunci.
 */
export async function fetchVaultPreview(productId: string): Promise<VaultPreviewResult | null> {
  const data = await callVaultOtp({ action: "preview", product_id: productId });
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
  const data = await callVaultOtp({ action: "request_secret_reset_otp", product_id: productId });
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
  const data = await callVaultOtp({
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

export async function openVault(
  productId: string,
  options: { passphrase?: string; token?: string }
): Promise<VaultOpenResult> {
  const data = await callVaultOtp({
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

const DIRECT_UPLOAD_FALLBACK_LIMIT = 3.5 * 1024 * 1024;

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
            // Response bukan JSON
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
