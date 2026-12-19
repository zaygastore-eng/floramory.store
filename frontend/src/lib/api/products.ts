import { normalizeWhatsApp } from "@/lib/site";
import {
  SUPABASE_URL,
  adminCall,
  adminRequest,
  extractErrorMessage,
  isSupabaseConfigured,
  supabaseHeaders,
} from "./client";
import type { CatalogCategory, CatalogProduct, Product, ProductImageField } from "./types";

let cachedCatalog: CatalogProduct[] | null = null;
let cacheTime = 0;
const CACHE_TTL = 60_000;
const EMPTY_CACHE_TTL = 15_000;

const PUBLIC_PRODUCTS_PAGE_SIZE = 20;
const PUBLIC_PRODUCTS_MAX_PAGES = 50;
const MANAGED_PRODUCTS_PAGE_SIZE = 50;
const MANAGED_PRODUCTS_MAX_PAGES = 20;

const IMAGE_UPLOAD_LIMIT_BYTES = 5 * 1024 * 1024;
const IMAGE_UPLOAD_MAX_DIMENSION = 1600;

const ALLOWED_IMAGE_MIME_TYPES = new Set([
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

export function tierLabel(tier: string): string {
  const labels: Record<string, string> = {
    classic: "A Chapter Classic",
    signature: "A Chapter Signature",
    masterpiece: "A Chapter Masterpiece",
  };
  return labels[normalizeTierValue(tier)] || "A Chapter";
}

export function toStringArray(value: unknown): string[] {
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

export function normalizeProduct(obj: Partial<Product>): Product {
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

function isTierConstraintError(message: string): boolean {
  const lower = String(message || "").toLowerCase();
  return /products_tier_check|check.*tier|tier.*check|invalid.*tier|constraint.*tier/.test(lower);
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

  if (!options?.omitGalleryPhotos) {
    if (options?.omitColorPhotos) {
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
  const resolvedRows = rows ?? cachedCatalog ?? [];
  cachedCatalog = resolvedRows;
  cacheTime = Date.now();
  return resolvedRows;
}

const MANAGED_PRODUCTS_SELECT =
  "id,nama_produk,kategori,tier,harga,bunga,deskripsi,bahan,ukuran,nama_pembeli,dari,pesan_personal,foto_produk,foto_qr,gallery_photos,color_photos,audio_url,audio_durasi,video_url,foto_vault,vault_photos,vault_photobooth_theme,vault_photobooth_config,vault_letter_style,vault_moment,vault_moment_label,vault_opening_note,vault_skin,vault_hook_id,is_catalog,recipient_whatsapp,order_id,status,deleted_at";

function invalidateProductCaches() {
  cachedCatalog = null;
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
        const message = error instanceof Error ? error.message : "";
        const match = message.match(/column\s+(?:[\w"]+\.)?([a-z_]+)\s+does not exist/i);
        const missing = match?.[1] || (/gallery_photos/i.test(message) ? "gallery_photos" : "");
        if (!missing || !select.split(",").includes(missing)) throw error;
        select = select.split(",").filter(col => col !== missing).join(",");
      }
    }
    if (data === undefined || !Array.isArray(data)) {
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

async function fetchProductById(id: string): Promise<Product | null> {
  if (!id || id.length > 120 || !isSupabaseConfigured()) return null;
  const normalizedId = id.trim().toUpperCase();

  const baseSelect =
    "id,nama_produk,kategori,tier,harga,bunga,deskripsi,bahan,ukuran,foto_produk,foto_qr";
  const urlFor = (select: string) =>
    `${SUPABASE_URL}/rest/v1/products?id=eq.${encodeURIComponent(normalizedId)}&status=eq.active&select=${select},is_catalog,status&limit=1`;

  try {
    let res = await fetch(urlFor(`${baseSelect},gallery_photos,color_photos`), { headers: supabaseHeaders() });
    if (!res.ok) {
      res = await fetch(urlFor(`${baseSelect},gallery_photos`), { headers: supabaseHeaders() });
    }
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

export const getVaultAudioUrl = (filePath: string): string => {
  if (!filePath) return "";
  if (filePath.startsWith("http")) return filePath;
  return SUPABASE_URL
    ? `${SUPABASE_URL}/storage/v1/object/public/vault-media/${filePath.replace(/^\/+/, "")}`
    : filePath;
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
