// ============================================================
// A Chapter — Shared email helper (Resend)
// ============================================================
// Notifikasi email untuk atelier. Jika RESEND_API_KEY atau alamat
// tujuan belum diatur, helper ini menjadi no-op sehingga alur
// pemesanan/vault tetap berjalan seperti biasa.
//
// Secret yang dibutuhkan (Supabase Dashboard -> Edge Functions ->
// Secrets, atau `supabase secrets set`):
//   RESEND_API_KEY            re_xxx
//   EMAIL_FROM                "A Chapter <notify@achapter.my.id>"
//   ADMIN_NOTIFICATION_EMAILS "atelier@achapter.my.id,owner@..."
// ============================================================

const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") || "";
const EMAIL_FROM = Deno.env.get("EMAIL_FROM") || "A Chapter <notify@achapter.my.id>";
const ADMIN_EMAILS = (Deno.env.get("ADMIN_NOTIFICATION_EMAILS") || Deno.env.get("ADMIN_EMAIL") || "")
  .split(",")
  .map((value) => value.trim())
  .filter((value) => value.includes("@"));

export function isEmailConfigured(): boolean {
  return Boolean(RESEND_API_KEY && ADMIN_EMAILS.length > 0);
}

export function isCustomerEmailConfigured(): boolean {
  return Boolean(RESEND_API_KEY);
}

export function normalizeEmail(value: unknown): string {
  return String(value || "").trim().toLowerCase().slice(0, 160);
}

export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value) && value.length <= 160;
}

export function maskEmail(rawEmail: unknown): string {
  const email = normalizeEmail(rawEmail);
  const atIndex = email.indexOf("@");
  if (atIndex <= 0) return "";
  const local = email.slice(0, atIndex);
  const domain = email.slice(atIndex + 1);
  if (!domain) return "";
  const visible = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${visible}***@${domain}`;
}

export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export async function sendCustomerEmail(
  to: string,
  subject: string,
  html: string,
  options: { replyTo?: string } = {}
): Promise<{ ok: boolean; error?: string }> {
  const recipient = normalizeEmail(to);
  if (!isValidEmail(recipient)) {
    return { ok: false, error: "Alamat email tujuan tidak valid." };
  }
  if (!isCustomerEmailConfigured()) {
    console.error("[CUSTOMER_EMAIL_ERROR] RESEND_API_KEY is not configured.");
    return { ok: false, error: "Layanan email OTP belum dikonfigurasi di server." };
  }

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: EMAIL_FROM,
        to: [recipient],
        subject,
        html,
        ...(options.replyTo ? { reply_to: options.replyTo } : {}),
      }),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      console.error("[CUSTOMER_EMAIL_ERROR] Resend rejected:", response.status, detail.slice(0, 300));
      return {
        ok: false,
        error: "Gagal mengirim kode OTP ke email. Pastikan domain email aktif atau coba sesaat lagi.",
      };
    }
    return { ok: true };
  } catch (error) {
    console.error(
      "[CUSTOMER_EMAIL_ERROR]",
      error instanceof Error ? error.message : "Unexpected error."
    );
    return { ok: false, error: "Tidak dapat terhubung ke layanan email. Silakan coba lagi." };
  }
}

export function otpEmailLayout(params: {
  code: string;
  purposeTitle: string;
  purposeDescription: string;
  orderRef?: string;
  expiresMinutes: number;
}): string {
  const safeCode = escapeHtml(params.code);
  const spacedCode = safeCode.replace(/(\d{3})(\d{3})/, "$1 $2");
  return `<!doctype html><html><body style="margin:0;background:#FBF8F3;font-family:Georgia,'Times New Roman',serif;color:#2c2721">
  <div style="max-width:540px;margin:0 auto;padding:32px 24px">
    <p style="letter-spacing:.22em;font-size:11px;color:#C5A880;margin:0 0 8px">A CHAPTER · MEMORY VAULT SECURITY</p>
    <h1 style="font-size:24px;font-weight:500;margin:0 0 12px;color:#531B21">${escapeHtml(params.purposeTitle)}</h1>
    <p style="font-size:14px;line-height:1.65;color:#4a4038;margin:0 0 20px">${escapeHtml(params.purposeDescription)}</p>
    ${params.orderRef ? `<p style="font-size:12px;color:#7a7166;margin:0 0 14px">Pesanan: <strong>#${escapeHtml(params.orderRef)}</strong></p>` : ""}
    <div style="background:#FFFFFF;border:1px solid #E5DDD0;border-radius:14px;padding:24px;text-align:center;margin:0 0 20px">
      <p style="margin:0 0 8px;font-size:11px;letter-spacing:.18em;color:#8c7d70;text-transform:uppercase">KODE VERIFIKASI OTP</p>
      <p style="margin:0;font-size:34px;font-weight:700;letter-spacing:.26em;color:#531B21;font-family:'Courier New',monospace">${spacedCode}</p>
      <p style="margin:12px 0 0;font-size:12px;color:#7a7166">Berlaku selama ${params.expiresMinutes} menit dan hanya dapat digunakan satu kali.</p>
    </div>
    <p style="font-size:12px;line-height:1.6;color:#7a7166;margin:0">Demi privasi Memory Vault Anda, <strong>jangan bagikan kode ini</strong> kepada siapa pun. Jika Anda tidak meminta kode ini, cukup abaikan email ini.</p>
    <p style="margin:26px 0 0;font-size:11px;color:#a59c8f">Email otomatis dari A Chapter Botanical Atelier.</p>
  </div></body></html>`;
}

export function customerOrderConfirmationEmail(params: {
  customerName: string;
  groupNumber: string;
  itemLines: string[];
  totalAmount: number;
  dpAmount: number;
  trackingUrl: string;
}): string {
  const itemsHtml = params.itemLines
    .map((line) => `<li style="margin:0 0 6px;color:#2c2721;font-size:14px">${escapeHtml(line)}</li>`)
    .join("");
  return `<!doctype html><html><body style="margin:0;background:#FBF8F3;font-family:Georgia,'Times New Roman',serif;color:#2c2721">
  <div style="max-width:560px;margin:0 auto;padding:32px 24px">
    <p style="letter-spacing:.22em;font-size:11px;color:#C5A880;margin:0 0 8px">A CHAPTER · PRE-ORDER CONFIRMATION</p>
    <h1 style="font-size:24px;font-weight:500;margin:0 0 12px;color:#531B21">Pre-Order Anda Tercatat</h1>
    <p style="font-size:14px;line-height:1.65;color:#4a4038;margin:0 0 18px">Halo <strong>${escapeHtml(params.customerName)}</strong>, terima kasih telah memesan karya botani abadi A Chapter. Nomor pesanan Anda adalah <strong>#${escapeHtml(params.groupNumber)}</strong>.</p>
    <div style="background:#FFFFFF;border:1px solid #E5DDD0;border-radius:14px;padding:18px 20px;margin:0 0 18px">
      <p style="margin:0 0 8px;font-size:11px;letter-spacing:.16em;color:#8c7d70;text-transform:uppercase">RINCIAN KARYA</p>
      <ul style="margin:0 0 14px;padding-left:18px">${itemsHtml}</ul>
      <p style="margin:0;font-size:14px;color:#2c2721">Total estimasi: <strong>Rp ${params.totalAmount.toLocaleString("id-ID")}</strong> · DP 50%: <strong>Rp ${params.dpAmount.toLocaleString("id-ID")}</strong></p>
    </div>
    <p style="font-size:13px;line-height:1.6;color:#5e5248;margin:0 0 18px">Simpan email ini. Alamat email Anda terdaftar sebagai email keamanan untuk kode OTP bila suatu saat ingin mengubah isi Memory Vault atau mereset Kata Unik.</p>
    <a href="${escapeHtml(params.trackingUrl)}" style="display:inline-block;background:#531B21;color:#FBF8F3;text-decoration:none;padding:12px 22px;border-radius:999px;font-size:13px;font-family:sans-serif;font-weight:600">Cek Status Pesanan →</a>
    <p style="margin:26px 0 0;font-size:11px;color:#a59c8f">Email otomatis dari A Chapter Botanical Atelier.</p>
  </div></body></html>`;
}

export function customerDpConfirmedEmail(params: {
  customerName: string;
  orderNumber: string;
  vaultItems: Array<{ index: number; label: string; vaultUrl: string }>;
}): string {
  const buttonsHtml = params.vaultItems
    .map(
      (item) =>
        `<div style="background:#FFFFFF;border:1px solid #E5DDD0;border-radius:12px;padding:14px 16px;margin:0 0 10px">
          <p style="margin:0 0 8px;font-size:14px;color:#2c2721"><strong>Karya ${item.index}</strong> — ${escapeHtml(item.label)}</p>
          <a href="${escapeHtml(item.vaultUrl)}" style="display:inline-block;background:#531B21;color:#FBF8F3;text-decoration:none;padding:10px 18px;border-radius:999px;font-size:12px;font-family:sans-serif;font-weight:600">Buka Konsol Memory Vault →</a>
        </div>`
    )
    .join("");
  return `<!doctype html><html><body style="margin:0;background:#FBF8F3;font-family:Georgia,'Times New Roman',serif;color:#2c2721">
  <div style="max-width:560px;margin:0 auto;padding:32px 24px">
    <p style="letter-spacing:.22em;font-size:11px;color:#C5A880;margin:0 0 8px">A CHAPTER · MEMORY VAULT READY</p>
    <h1 style="font-size:24px;font-weight:500;margin:0 0 12px;color:#531B21">DP 50% Terverifikasi — Konsol Vault Terbuka</h1>
    <p style="font-size:14px;line-height:1.65;color:#4a4038;margin:0 0 18px">Halo <strong>${escapeHtml(params.customerName)}</strong>, pembayaran DP 50% untuk pesanan <strong>#${escapeHtml(params.orderNumber)}</strong> sudah kami konfirmasi. Silakan susun foto photobooth, surat, audio, dan Kata Unik Memory Vault Anda melalui tautan privat berikut:</p>
    ${buttonsHtml}
    <p style="font-size:12px;line-height:1.6;color:#7a7166;margin:16px 0 0">Jaga kerahasiaan tautan di atas. Setelah dikunci, Anda tetap dapat mengubah isi Memory Vault (sebelum pesanan selesai) atau mereset Kata Unik melalui kode OTP yang dikirim ke email ini.</p>
    <p style="margin:26px 0 0;font-size:11px;color:#a59c8f">Email otomatis dari A Chapter Botanical Atelier.</p>
  </div></body></html>`;
}

export async function sendAdminEmail(
  subject: string,
  html: string,
  options: { replyTo?: string } = {}
): Promise<boolean> {
  if (!isEmailConfigured()) return false;

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: EMAIL_FROM,
        to: ADMIN_EMAILS,
        subject,
        html,
        ...(options.replyTo ? { reply_to: options.replyTo } : {}),
      }),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      console.error("[EMAIL_ERROR] Resend rejected the message:", response.status, detail.slice(0, 300));
      return false;
    }
    return true;
  } catch (error) {
    console.error(
      "[EMAIL_ERROR]",
      error instanceof Error ? error.message : "Unexpected error."
    );
    return false;
  }
}

export function emailLayout(title: string, rows: string[][], footer = ""): string {
  const cells = rows
    .map(
      ([label, value]) =>
        `<tr><td style="padding:6px 12px 6px 0;color:#7a7166;font-size:13px;vertical-align:top">${escapeHtml(label)}</td>` +
        `<td style="padding:6px 0;color:#2c2721;font-size:14px">${value}</td></tr>`
    )
    .join("");

  return `<!doctype html><html><body style="margin:0;background:#FBF8F3;font-family:Georgia,'Times New Roman',serif;color:#2c2721">
  <div style="max-width:560px;margin:0 auto;padding:32px 24px">
    <p style="letter-spacing:.22em;font-size:11px;color:#C5A880;margin:0 0 8px">A CHAPTER · ATELIER NOTIFICATION</p>
    <h1 style="font-size:24px;font-weight:500;margin:0 0 20px;color:#531B21">${escapeHtml(title)}</h1>
    <table style="width:100%;border-collapse:collapse">${cells}</table>
    ${footer ? `<p style="margin:24px 0 0;font-size:13px;line-height:1.6;color:#7a7166">${footer}</p>` : ""}
    <p style="margin:28px 0 0;font-size:11px;color:#a59c8f">Email otomatis dari sistem A Chapter.</p>
  </div></body></html>`;
}
