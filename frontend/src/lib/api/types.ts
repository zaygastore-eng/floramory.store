/** Shared TypeScript interfaces & types for A Chapter API modules. */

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
  vault_audio_message?: string;
  video_url: string;
  foto_vault: string;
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

export interface AdminSessionStatus {
  authenticated: boolean;
  isAdmin: boolean;
  reason?: "idle" | "none";
}

export type ProductImageField = "produk" | "qr" | `gallery-${string}` | `nuansa-${string}`;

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

export interface VaultOpenResult {
  ok: boolean;
  verified: boolean;
  product?: Product;
  token?: string;
  locked?: boolean;
  attemptsRemaining?: number;
  message?: string;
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

export interface UploadProgressInfo {
  percent: number;      // 0 - 100
  loadedBytes: number;  // bytes loaded
  totalBytes: number;   // total file size in bytes
}

export interface ProductCategoryItem {
  id: string;
  name: string;
}

export interface PreOrderSubmitMeta {
  honeypot?: string;
  fillMs?: number;
}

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
