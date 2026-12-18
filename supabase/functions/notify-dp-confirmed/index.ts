import { createClient } from "jsr:@supabase/supabase-js@2";
import {
  customerDpConfirmedEmail,
  emailLayout,
  escapeHtml,
  isValidEmail,
  normalizeEmail,
  sendAdminEmail,
  sendCustomerEmail,
} from "../_shared/email.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") || "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

async function isAdminToken(token: string): Promise<boolean> {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return false;
  try {
    const client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const { data: userData, error: userError } = await client.auth.getUser(token);
    if (userError || !userData.user) return false;
    const { data, error } = await client.rpc("is_admin");
    return !error && data === true;
  } catch {
    return false;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ message: "Method tidak diizinkan." }, 405);

  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SERVICE_ROLE_KEY) {
    return json({ message: "Server belum dikonfigurasi dengan benar." }, 500);
  }

  let payload: unknown;
  try {
    payload = await req.json();
  } catch {
    return json({ message: "Format data tidak valid." }, 400);
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return json({ message: "Format data tidak valid." }, 400);
  }

  const authorization = req.headers.get("authorization") || "";
  const token = authorization.replace(/^Bearer\s+/i, "");
  const isServiceRole = token === SERVICE_ROLE_KEY;
  if (!isServiceRole && !(await isAdminToken(token))) {
    return json({ message: "Akses admin ditolak." }, 403);
  }

  const orderId = String((payload as Record<string, unknown>).order_id || "").trim();
  if (!orderId) return json({ message: "ID pesanan wajib diisi." }, 400);

  try {
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: order, error } = await admin
      .from("preorder_orders")
      .select("id, group_id, group_number, group_item_index, group_item_count, status, order_number, customer_name, customer_email, whatsapp, product_name, nuansa, inisial, vault_setup_token")
      .eq("id", orderId)
      .maybeSingle();
    if (error) {
      console.error("[DP_NOTIFICATION_ERROR] Could not load order:", error.message);
      return json({ message: "Gagal memuat pesanan." }, 500);
    }
    if (!order) return json({ message: "Pesanan tidak ditemukan." }, 404);

    // Update status to dp_verified hanya jika masih di tahap new / waiting_dp
    // Jika pesanan bagian dari grup, buka seluruh karya dalam grup tersebut.
    const currentStatus = String(order.status || "").toLowerCase();
    if (currentStatus === "new" || currentStatus === "waiting_dp") {
      const nowIso = new Date().toISOString();
      const updateQuery = order.group_id
        ? admin
            .from("preorder_orders")
            .update({ status: "dp_verified", dp_verified_at: nowIso })
            .eq("group_id", order.group_id)
            .in("status", ["new", "waiting_dp"])
        : admin
            .from("preorder_orders")
            .update({ status: "dp_verified", dp_verified_at: nowIso })
            .eq("id", orderId)
            .in("status", ["new", "waiting_dp"]);
      const { error: statusError } = await updateQuery;
      if (statusError) {
        console.error("[DP_NOTIFICATION_ERROR] Could not update status:", statusError.message);
        return json({ message: "Gagal memperbarui status pesanan." }, 500);
      }
      if (order.group_id) {
        await admin
          .from("preorder_groups")
          .update({ status: "dp_verified", dp_verified_at: nowIso })
          .eq("id", order.group_id)
          .in("status", ["new", "waiting_dp"]);
      }
    }

    // Muat seluruh karya dalam grup agar WA & email mencakup semua link QR Vault.
    let groupRows: Record<string, unknown>[] = [order as Record<string, unknown>];
    if (order.group_id) {
      const { data: siblings } = await admin
        .from("preorder_orders")
        .select("id, order_number, product_name, nuansa, inisial, group_item_index, vault_setup_token, status")
        .eq("group_id", order.group_id)
        .neq("status", "cancelled")
        .order("group_item_index", { ascending: true })
        .order("created_at", { ascending: true });
      if (Array.isArray(siblings) && siblings.length > 0) {
        groupRows = siblings as Record<string, unknown>[];
      }
    }

    const customerName = order.customer_name || "Pemesan";
    const orderNum =
      (groupRows.length > 1 ? String(order.group_number || "").trim() : "") ||
      order.order_number ||
      order.id.slice(0, 8).toUpperCase();
    const vaultItems = groupRows.map((row, idx) => {
      const rowId = String(row.id || "");
      const tokenStr = String(row.vault_setup_token || rowId).trim();
      const itemUrl = `https://www.achapter.my.id/vault-setup?token=${encodeURIComponent(tokenStr)}`;
      const label = String(row.product_name || "Karya A Chapter").trim();
      const extra = [
        row.nuansa ? String(row.nuansa) : "",
        row.inisial ? `Inisial ${String(row.inisial)}` : "",
      ].filter(Boolean).join(" · ");
      return {
        index: Number(row.group_item_index) || idx + 1,
        orderNumber: String(row.order_number || rowId.slice(0, 8).toUpperCase()),
        label: extra ? `${label} (${extra})` : label,
        vaultUrl: itemUrl,
      };
    });
    const vaultUrl = vaultItems[0]?.vaultUrl || `https://www.achapter.my.id/vault-setup?token=${encodeURIComponent(String(order.vault_setup_token || order.id).trim())}`;

    const waText = vaultItems.length > 1
      ? `Terima kasih Kak ${customerName}, pembayaran DP 50% manual untuk pesanan #${orderNum} (${vaultItems.length} karya) telah kami terima.\n\nSetiap karya mendapatkan 1 QR Memory Vault terpisah. Silakan lengkapi foto, rekaman suara, dan surat rahasia untuk masing-masing karya melalui tautan berikut:\n\n${vaultItems
          .map((item) => `Karya ${item.index} — ${item.label}\n🔗 ${item.vaultUrl}`)
          .join("\n\n")}\n\nKarya akan mulai dicasting setelah memori selesai Anda susun.`
      : `Terima kasih Kak ${customerName}, pembayaran DP 50% manual untuk pesanan #${orderNum} telah kami terima.\n\nBunga pilihan Anda saat ini sedang memasuki tahap dehidrasi laboratorium.\nSilakan lengkapi rekaman suara, foto polaroid, dan surat rahasia melalui link privat atelier berikut:\n🔗 ${vaultUrl}\n\nKarya akan mulai dicasting setelah memori selesai Anda susun.`;

    let digits = String(order.whatsapp || "").replace(/\D/g, "");
    if (digits.startsWith("0")) digits = `62${digits.slice(1)}`;
    else if (digits.startsWith("8") && !digits.startsWith("62")) digits = `62${digits}`;
    const waUrl = digits ? `https://wa.me/${digits}?text=${encodeURIComponent(waText)}` : "";

    const emailVaultLinks = vaultItems
      .map(
        (item) =>
          `Karya ${item.index} (${escapeHtml(item.label)}): <a href="${escapeHtml(item.vaultUrl)}">Buka konsol</a>`
      )
      .join("<br />");

    // Kirim notifikasi email ke atelier + email tautan Memory Vault ke pelanggan bila terdaftar.
    const customerEmail = normalizeEmail((order as Record<string, unknown>).customer_email);
    await Promise.all([
      sendAdminEmail(
        `DP manual terverifikasi #${orderNum} — ${vaultItems.length > 1 ? `${vaultItems.length} karya` : String(order.product_name || "").trim()}`,
        emailLayout("Pembayaran DP manual terverifikasi", [
          ["Nomor", escapeHtml(orderNum)],
          ["Pelanggan", escapeHtml(customerName)],
          ["Email", escapeHtml(customerEmail || "-")],
          ["WhatsApp", digits ? `<a href="https://wa.me/${escapeHtml(digits)}">${escapeHtml(digits)}</a>` : "-"],
          ["Jumlah Karya", escapeHtml(`${vaultItems.length} karya (${vaultItems.length} QR terpisah)`)],
          ["Konsol vault", emailVaultLinks],
        ], "Status berubah ke dp_verified. Tautan Vault juga dikirim otomatis ke email pelanggan bila terdaftar.")
      ),
      isValidEmail(customerEmail)
        ? sendCustomerEmail(
            customerEmail,
            `DP Terverifikasi — Link Memory Vault Anda (#${orderNum})`,
            customerDpConfirmedEmail({
              customerName,
              orderNumber: orderNum,
              vaultItems: vaultItems.map((item) => ({
                index: item.index,
                label: item.label,
                vaultUrl: item.vaultUrl,
              })),
            })
          )
        : Promise.resolve({ ok: false }),
    ]);

    console.log(
      "[DP_CONFIRMED] Order " +
        order.id +
        " confirmed (" +
        vaultItems.length +
        " item(s)). Direct WhatsApp link ready for manual dispatch."
    );
    return json({
      ok: true,
      waStatus: "manual_ready",
      message: "Status DP manual berhasil dikonfirmasi. Gunakan tombol Kirim Link WA di Admin untuk menghubungi pemesan.",
      orderNumber: orderNum,
      itemCount: vaultItems.length,
      vaultUrl,
      vaultUrls: vaultItems.map((item) => item.vaultUrl),
      waMessage: waText,
      waUrl,
    });
  } catch (error) {
    console.error("[DP_NOTIFICATION_ERROR]", error instanceof Error ? error.message : "Unexpected error.");
    return json({ message: "Gagal memproses notifikasi pembayaran." }, 500);
  }
});
