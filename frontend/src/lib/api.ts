/**
 * Barrel re-export for A Chapter API modules.
 * Setiap domain kini dipisah di folder `./api/` agar mudah dirawat:
 *   - types.ts    : interface & type bersama
 *   - client.ts   : konfigurasi Supabase, cookie/CSRF, proxy admin
 *   - settings.ts : hero config, kategori produk, nomor WhatsApp
 *   - products.ts : katalog, CRUD produk, upload gambar
 *   - preorder.ts : pre-order grup, status, email, tracking pesanan
 *   - vault.ts    : Memory Vault setup, OTP email, Kata Unik, upload media
 */
export * from "./api/types";
export {
  hasSupabaseConfig,
  signInAdmin,
  signOutAdmin,
  statusAdminSession,
  touchAdminSession,
} from "./api/client";
export * from "./api/settings";
export {
  archiveProduct,
  createProduct,
  deleteProduct,
  fetchCatalogProducts,
  fetchManagedProducts,
  fetchProductDetailById,
  getVaultAudioUrl,
  restoreProduct,
  tierLabel,
  updateProduct,
  uploadProductImage,
} from "./api/products";
export {
  createGroupPreOrder,
  fetchPreOrderStatusCounts,
  fetchPreOrders,
  lookupOrderStatus,
  notifyDpConfirmed,
  updatePreOrderEmail,
  updatePreOrderGroupStatus,
  updatePreOrderStatus,
} from "./api/preorder";
export * from "./api/vault";
