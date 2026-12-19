import { homeContent } from "@/content/homeContent";
import type { HeroConfig, Product } from "@/lib/api";
import { PRODUCTION_SITE_URL } from "@/lib/site";
import qrCardTemplateUrl from "@/assets/vault/qr-card-template.png";

export const BASE_URL_KEY = "fm_base_url";
export const WA_KEY = "fm_wa";
export const SIDEBAR_PREFERENCE_KEY = "fm_admin_sidebar_collapsed";

export const defaultHeroConfig: HeroConfig = {
  eyebrow: homeContent.hero.eyebrow,
  headline: homeContent.hero.headline,
  description: homeContent.hero.description,
  ctaText: homeContent.hero.ctaButton,
  ctaLink: "#chapters",
  bgImageUrl: homeContent.hero.bgImage,
};

export const TIER_OPTIONS = [
  { value: "classic", label: "A Chapter Classic" },
  { value: "signature", label: "A Chapter Signature" },
  { value: "masterpiece", label: "A Chapter Masterpiece" },
];

export const ORDER_STATUSES = [
  { value: "new", label: "Permintaan Baru" },
  { value: "waiting_dp", label: "Menunggu DP Manual" },
  { value: "dp_verified", label: "DP Diterima (50%)" },
  { value: "in_production", label: "Produksi Atelier" },
  { value: "completed", label: "Selesai / Terkirim" },
  { value: "cancelled", label: "Dibatalkan" },
] as const;

export function getOrderStatus(status?: string): (typeof ORDER_STATUSES)[number]["value"] {
  const normalized = (status || "").toLowerCase();
  if (normalized === "new") return "new";
  if (["waiting_dp"].includes(normalized)) return "waiting_dp";
  if (normalized === "dp_verified") return "dp_verified";
  if (["in_production", "in_progress"].includes(normalized)) return "in_production";
  if (["contacted", "paid", "completed"].includes(normalized)) return "completed";
  return ORDER_STATUSES.find((option) => option.value === normalized)?.value || "waiting_dp";
}

export function isDpReceivedStatus(status?: string): boolean {
  const normalized = (status || "").toLowerCase();
  return ["paid", "dp_verified", "in_production", "in_progress", "completed"].includes(normalized);
}

export type AdminTab = "dashboard" | "produk" | "pesanan" | "keuangan" | "pengaturan";

export interface FormState {
  id: string;
  tier: string;
  kategori: string;
  nama: string;
  harga: string;
  bunga: string;
  deskripsi: string;
  bahan: string;
  ukuran: string;
  namaPembeli: string;
  recipientWhatsapp: string;
  orderId: string;
  dari: string;
  pesan: string;
  fotoProduk: string;
  colorPhotos: Record<string, string>;
  galleryPhotos: string[];
  audioUrl: string;
  audioDurasi: number;
  videoUrl: string;
  fotoVault: string;
  isCatalog: boolean;
}

export const MAX_GALLERY_PHOTOS = 4;

export function generateCatalogProductId(): string {
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  const time = Date.now().toString(36).slice(-4).toUpperCase();
  return `CAT-${time}${rand}`;
}

export const EMPTY: FormState = {
  id: "",
  tier: "classic",
  kategori: "",
  nama: "",
  harga: "",
  bunga: "",
  deskripsi: "",
  bahan: "",
  ukuran: "",
  namaPembeli: "",
  recipientWhatsapp: "",
  orderId: "",
  dari: "",
  pesan: "",
  fotoProduk: "",
  colorPhotos: {},
  galleryPhotos: [],
  audioUrl: "",
  audioDurasi: 0,
  videoUrl: "",
  fotoVault: "",
  isCatalog: true,
};

export function productToForm(product: Product): FormState {
  return {
    id: product.id,
    tier: product.tier || "classic",
    kategori: product.kategori || product.bunga || "",
    nama: product.nama_produk,
    harga: product.harga,
    bunga: product.bunga,
    deskripsi: product.deskripsi,
    bahan: product.bahan,
    ukuran: product.ukuran,
    namaPembeli: product.nama_pembeli,
    recipientWhatsapp: product.recipient_whatsapp || "",
    orderId: product.order_id || "",
    dari: product.dari,
    pesan: product.pesan_personal,
    fotoProduk: product.foto_produk,
    colorPhotos: { ...(product.color_photos || {}) },
    galleryPhotos: product.gallery_photos || [],
    audioUrl: product.audio_url || "",
    audioDurasi: product.audio_durasi || 0,
    videoUrl: product.video_url || "",
    fotoVault: product.foto_vault || "",
    isCatalog: true,
  };
}

export function getLocalOriginUrl(): string {
  const { protocol, host } = window.location;
  const base = import.meta.env.BASE_URL?.replace(/\/$/, "") || "";
  const origin = `${protocol}//${host}`;
  return base ? `${origin}${base}` : origin;
}

export function getAutoBaseUrl(): string {
  return PRODUCTION_SITE_URL;
}

export function parsePrice(value: string): number {
  const digits = value.replace(/[^\d]/g, "");
  return digits ? Number(digits) : 0;
}

export function formatCurrency(value: number): string {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(value);
}

function loadTemplateImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Gagal memuat template kartu."));
    image.src = src;
  });
}

export async function buildQrStickerCanvas(qrCanvas: HTMLCanvasElement): Promise<HTMLCanvasElement> {
  const template = await loadTemplateImage(qrCardTemplateUrl);
  const output = document.createElement("canvas");
  output.width = 1200;
  output.height = 1200;
  const ctx = output.getContext("2d");
  if (!ctx) throw new Error("Canvas QR tidak tersedia.");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(template, 0, 0, 1200, 1200);
  ctx.drawImage(qrCanvas, 80, 80, 1040, 1040);
  return output;
}

export function triggerPngDownload(canvas: HTMLCanvasElement, filename: string): void {
  const link = document.createElement("a");
  link.download = filename;
  link.href = canvas.toDataURL("image/png");
  document.body.appendChild(link);
  link.click();
  link.remove();
}
