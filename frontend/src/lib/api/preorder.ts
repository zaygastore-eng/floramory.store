import { normalizeWhatsApp } from "@/lib/site";
import {
  FUNCTIONS_BASE,
  PREORDER_FUNCTION,
  SUPABASE_ANON_KEY,
  adminCall,
  adminRequest,
  isSupabaseConfigured,
  parseContentRangeTotal,
} from "./client";
import { toStringArray } from "./products";
import type {
  OrderStatusLookupResult,
  PreOrder,
  PreOrderGroupInput,
  PreOrderGroupSubmissionResult,
  PreOrderPage,
  PreOrderStatusCounts,
  PreOrderSubmitMeta,
} from "./types";

const PREORDER_PAGE_SIZE = 25;

export function normalizePreOrder(obj: Partial<PreOrder> & Record<string, unknown>): PreOrder {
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

export async function notifyDpConfirmed(orderId: string): Promise<void> {
  const data = await adminRequest("POST", "/functions/v1/notify-dp-confirmed", {
    body: { order_id: orderId },
  });
  if (data.ok !== true) {
    throw new Error(String(data.message || "Gagal mengirim notifikasi konfirmasi DP."));
  }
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

const PREORDER_SELECT =
  "id,order_number,group_id,group_number,group_item_index,group_item_count,group_total_amount,group_dp_amount,total_amount,dp_amount,nuansa,inisial,customer_name,customer_email,whatsapp,shipping_city,shipping_address,product_id,product_name,custom_request,recipient_name,sender_name,personal_message,recipient_whatsapp,foto_vault,vault_photos,vault_photobooth_theme,vault_photobooth_config,vault_letter_style,vault_moment,vault_moment_label,vault_opening_note,vault_skin,vault_hook_id,vault_secret_clue,audio_url,audio_durasi,vault_audio_message,video_url,video_addon,vault_submitted_at,vault_setup_token,vault_setup_expires_at,vault_locked_at,status,created_at";

export async function fetchPreOrders(offset = 0): Promise<PreOrderPage> {
  if (!isSupabaseConfigured()) {
    return { orders: [], hasMore: false, total: null };
  }

  const { status, data, headers } = await (async () => {
    let select = PREORDER_SELECT;
    let last = await adminCall("proxy", {
      method: "GET",
      path: "/rest/v1/preorder_orders",
      query: `select=${select}&order=created_at.desc,group_item_index.asc&limit=${PREORDER_PAGE_SIZE}&offset=${offset}`,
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
        query: `select=${select}&order=created_at.desc,group_item_index.asc&limit=${PREORDER_PAGE_SIZE}&offset=${offset}`,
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

  // Pastikan grup yang terpotong batas halaman (mis. 25 baris) tetap memuat
  // seluruh anggota grupnya agar jumlah karya & daftar link WA tidak terlewat.
  const loadedByGroup = new Map<string, { count: number; expected: number }>();
  for (const order of orders) {
    if (!order.group_id || (order.group_item_count || 0) <= 1) continue;
    const entry = loadedByGroup.get(order.group_id) || {
      count: 0,
      expected: order.group_item_count || 0,
    };
    entry.count += 1;
    entry.expected = Math.max(entry.expected, order.group_item_count || 0);
    loadedByGroup.set(order.group_id, entry);
  }
  const incompleteGroupIds = Array.from(loadedByGroup.entries())
    .filter(([, meta]) => meta.count < meta.expected)
    .map(([groupId]) => groupId);

  if (incompleteGroupIds.length > 0) {
    const existingIds = new Set(orders.map(o => o.id));
    const encodedIds = incompleteGroupIds.map(id => encodeURIComponent(id)).join(",");
    const siblingRes = await adminCall("proxy", {
      method: "GET",
      path: "/rest/v1/preorder_orders",
      query: `select=${PREORDER_SELECT}&group_id=in.(${encodedIds})&order=created_at.desc,group_item_index.asc`,
    });
    if (siblingRes.status < 400 && Array.isArray(siblingRes.data)) {
      for (const raw of siblingRes.data) {
        const normalized = normalizePreOrder(raw as Record<string, unknown>);
        if (normalized.id && !existingIds.has(normalized.id)) {
          existingIds.add(normalized.id);
          orders.push(normalized);
        }
      }
    }
  }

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
  const groupQuery =
    status === "cancelled"
      ? `group_id=eq.${encodeURIComponent(groupId)}`
      : `group_id=eq.${encodeURIComponent(groupId)}&status=neq.cancelled`;

  await adminRequest("PATCH", "/rest/v1/preorder_orders", {
    query: groupQuery,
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
