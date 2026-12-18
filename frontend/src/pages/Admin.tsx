import { useEffect, useMemo, useRef, useState, useCallback, type ComponentType } from "react";
import "./admin.css";
import { QRCodeCanvas as QRCode } from "qrcode.react";
import {
  Box,
  ClipboardList,
  ChevronRight,
  DollarSign,
  Download,
  LayoutDashboard,
  LogOut,
  Mail,
  Menu,
  MoreVertical,
  PanelLeftClose,
  PanelLeftOpen,
  Phone,
  RefreshCw,
  Settings,
  TrendingUp,
  Wallet,
} from "lucide-react";
import {
  archiveProduct,
  createProduct,
  deleteProduct,
  fetchManagedProducts,
  fetchPreOrders,
  fetchPreOrderStatusCounts,
  fetchHeroConfig,
  fetchProductCategories,
  fetchWhatsAppNumber,
  hasSupabaseConfig,
  notifyDpConfirmed,
  restoreProduct,
  signInAdmin,
  signOutAdmin,
  statusAdminSession,
  touchAdminSession,
  updatePreOrderStatus,
  updatePreOrderGroupStatus,
  updatePreOrderEmail,
  updateHeroConfig,
  updateProductCategories,
  updateWhatsAppNumber,
  updateProduct,
  uploadProductImage,
  type PreOrder,
  type Product,
  type ProductCategoryItem,
  type PreOrderStatusCounts,
  type HeroConfig,
} from "@/lib/api";
import BrandLogo from "@/components/BrandLogo";
import { isSupabaseStorageUrl, productImageUrl, validateImageUrl } from "@/lib/images";
import { formatHarga, normalizeWhatsApp, PRODUCTION_SITE_URL } from "@/lib/site";
import { homeContent } from "@/content/homeContent";
import { getVaultHook, getVaultMoment, getVaultSkin, vaultMomentLabel } from "@/lib/vaultDesign";
import { FIXED_NUANSA_WARNA_OPTIONS, type FixedNuansaId } from "@/lib/reservation";
import qrCardTemplateUrl from "@/assets/vault/qr-card-template.png";

const BASE_URL_KEY = "fm_base_url";
const WA_KEY = "fm_wa";
const SIDEBAR_PREFERENCE_KEY = "fm_admin_sidebar_collapsed";

const defaultHeroConfig: HeroConfig = {
  eyebrow: homeContent.hero.eyebrow,
  headline: homeContent.hero.headline,
  description: homeContent.hero.description,
  ctaText: homeContent.hero.ctaButton,
  ctaLink: "#chapters",
  bgImageUrl: homeContent.hero.bgImage,
};

const TIER_OPTIONS = [
  { value: "classic", label: "A Chapter Classic" },
  { value: "signature", label: "A Chapter Signature" },
  { value: "masterpiece", label: "A Chapter Masterpiece" },
];

const ORDER_STATUSES = [
  { value: "new", label: "Permintaan Baru" },
  { value: "waiting_dp", label: "Menunggu DP Manual" },
  { value: "dp_verified", label: "DP Diterima (50%)" },
  { value: "in_production", label: "Produksi Atelier" },
  { value: "completed", label: "Selesai / Terkirim" },
  { value: "cancelled", label: "Dibatalkan" },
] as const;

function getOrderStatus(status?: string): typeof ORDER_STATUSES[number]["value"] {
  const normalized = (status || "").toLowerCase();
  if (normalized === "new") return "new";
  if (["waiting_dp"].includes(normalized)) return "waiting_dp";
  if (normalized === "dp_verified") return "dp_verified";
  if (["in_production", "in_progress"].includes(normalized)) return "in_production";
  if (["contacted", "paid", "completed"].includes(normalized)) return "completed";
  return ORDER_STATUSES.find(option => option.value === normalized)?.value || "waiting_dp";
}

function isDpReceivedStatus(status?: string): boolean {
  const normalized = (status || "").toLowerCase();
  return ["paid", "dp_verified", "in_production", "in_progress", "completed"].includes(normalized);
}

type AdminTab = "dashboard" | "produk" | "pesanan" | "keuangan" | "pengaturan";

interface FormState {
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

const MAX_GALLERY_PHOTOS = 4;

function generateCatalogProductId(): string {
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  const time = Date.now().toString(36).slice(-4).toUpperCase();
  return `CAT-${time}${rand}`;
}

const EMPTY: FormState = {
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

function productToForm(product: Product): FormState {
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

function getLocalOriginUrl(): string {
  const { protocol, host } = window.location;
  const base = import.meta.env.BASE_URL?.replace(/\/$/, "") || "";
  const origin = `${protocol}//${host}`;
  return base ? `${origin}${base}` : origin;
}

function getAutoBaseUrl(): string {
  return PRODUCTION_SITE_URL;
}

function parsePrice(value: string): number {
  const digits = value.replace(/[^\d]/g, "");
  return digits ? Number(digits) : 0;
}

function formatCurrency(value: number): string {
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

async function buildQrStickerCanvas(qrCanvas: HTMLCanvasElement): Promise<HTMLCanvasElement> {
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

function triggerPngDownload(canvas: HTMLCanvasElement, filename: string): void {
  const link = document.createElement("a");
  link.download = filename;
  link.href = canvas.toDataURL("image/png");
  document.body.appendChild(link);
  link.click();
  link.remove();
}

function LoginGate({ onLogin, notice }: { onLogin: () => void; notice?: string }) {
  const supabaseReady = hasSupabaseConfig();
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [error, setError] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [loading, setLoading] = useState(false);
  const [shake, setShake] = useState(false);
  const [show, setShow] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      await signInAdmin(email.trim(), pw);
      onLogin();
    } catch (err) {
      setError(true);
      setErrorMsg(err instanceof Error ? err.message : "Login Supabase gagal");
      setShake(true);
      setTimeout(() => setShake(false), 600);
    } finally {
      setLoading(false);
    }
  };

  if (!supabaseReady) {
    return (
      <div className="login-screen admin-login-screen">
        <div className="login-card">
          <div className="login-logo" aria-label="A Chapter">
            <BrandLogo className="brand-logo-img login-logo-img" />
          </div>
          <div className="login-subtitle">Admin Panel</div>
          <div className="login-icon">Admin</div>
          <p style={{ textAlign: "center", marginTop: 16, lineHeight: 1.6 }}>
            Supabase belum dikonfigurasi.
            <br />
            Isi <code>VITE_SUPABASE_URL</code> dan{" "}
            <code>VITE_SUPABASE_ANON_KEY</code> lalu buat akun admin di Supabase
            Authentication untuk masuk.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="login-screen admin-login-screen">
      <div className={`login-card${shake ? " shake" : ""}`}>
        <div className="login-logo" aria-label="A Chapter">
          <BrandLogo className="brand-logo-img login-logo-img" />
        </div>
        <div className="login-subtitle">Admin Panel</div>
        <div className="login-icon">Admin</div>
        {notice && (
          <div
            role="status"
            style={{
              margin: "0 0 14px",
              padding: "10px 12px",
              borderRadius: 10,
              background: "rgba(197, 168, 128, 0.14)",
              border: "1px solid rgba(197, 168, 128, 0.45)",
              color: "#531B21",
              fontSize: 13,
              lineHeight: 1.55,
              textAlign: "center",
            }}
          >
            {notice}
          </div>
        )}
        <form onSubmit={submit} style={{ width: "100%" }}>
          <div className="login-input-wrap" style={{ marginBottom: 10 }}>
            <input
              className={`login-input${error ? " login-input-error" : ""}`}
              type="email"
              placeholder="Email admin Supabase"
              value={email}
              onChange={e => { setEmail(e.target.value); setError(false); }}
              autoFocus
            />
          </div>
          <div className="login-input-wrap">
            <input
              className={`login-input${error ? " login-input-error" : ""}`}
              type={show ? "text" : "password"}
              placeholder="Password Supabase"
              value={pw}
              onChange={e => { setPw(e.target.value); setError(false); }}
            />
            <button type="button" className="login-eye" onClick={() => setShow(s => !s)}>
              {show ? "Hide" : "Show"}
            </button>
          </div>
          {error && <div className="login-error">{errorMsg}</div>}
          <button type="submit" className="login-btn" disabled={loading}>
            {loading ? "Masuk..." : "Masuk"}
          </button>
        </form>
        <p className="login-hint">
          Gunakan akun admin yang dibuat di Supabase Authentication.
        </p>
      </div>
    </div>
  );
}

export default function Admin() {
  const [authed, setAuthed] = useState(false);
  const [sessionNotice, setSessionNotice] = useState("");
  const [activeTab, setActiveTab] = useState<AdminTab>("dashboard");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    if (window.innerWidth < 768) return true;
    return localStorage.getItem(SIDEBAR_PREFERENCE_KEY) === "true";
  });
  const [productFormOpen, setProductFormOpen] = useState(false);
  const [baseUrl, setBaseUrl] = useState("");
  const [waNum, setWaNum] = useState("");
  const [categories, setCategories] = useState<ProductCategoryItem[]>([]);
  const [newCatName, setNewCatName] = useState("");
  const [savingCategories, setSavingCategories] = useState(false);
  const [configSaved, setConfigSaved] = useState(false);
  const [heroConfig, setHeroConfig] = useState<HeroConfig>(defaultHeroConfig);
  const [savingHeroConfig, setSavingHeroConfig] = useState(false);
  const [uploadingHeroImage, setUploadingHeroImage] = useState(false);
  const [form, setForm] = useState<FormState>(() => ({ ...EMPTY, id: generateCatalogProductId() }));
  const [inlineCatOpen, setInlineCatOpen] = useState(false);
  const [inlineCatName, setInlineCatName] = useState("");
  const [orderQrDownloadQueue, setOrderQrDownloadQueue] = useState<
    { url: string; id: string; filename: string }[]
  >([]);
  const activeOrderQrTarget = orderQrDownloadQueue[0] || null;
  const orderQrQueueLenRef = useRef(0);
  orderQrQueueLenRef.current = orderQrDownloadQueue.length;
  const [savingProduct, setSavingProduct] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadingColorId, setUploadingColorId] = useState<string>("");
  const [uploadingGallery, setUploadingGallery] = useState(false);
  const [managedProducts, setManagedProducts] = useState<Product[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(false);
  const [preOrders, setPreOrders] = useState<PreOrder[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [preOrderOffset, setPreOrderOffset] = useState(0);
  const [hasMorePreOrders, setHasMorePreOrders] = useState(false);
  const [operationalCounts, setOperationalCounts] = useState<PreOrderStatusCounts>({
    new: 0,
    waiting_dp: 0,
    dp_verified: 0,
    completed: 0,
    cancelled: 0,
  });
  const [orderSearch, setOrderSearch] = useState("");
  const [orderFilterStatus, setOrderFilterStatus] = useState<"all" | typeof ORDER_STATUSES[number]["value"]>("all");
  const [editingEmailOrderId, setEditingEmailOrderId] = useState("");
  const [editingEmailValue, setEditingEmailValue] = useState("");
  const [savingEmailOrderId, setSavingEmailOrderId] = useState("");
  const [financialSearch, setFinancialSearch] = useState("");
  const [financialPeriod, setFinancialPeriod] = useState<"all" | "month" | "30days">("all");
  const [editingId, setEditingId] = useState("");
  const [productSearch, setProductSearch] = useState("");
  const [toastMsg, setToastMsg] = useState("");
  const [toastVisible, setToastVisible] = useState(false);
  const [toastLevel, setToastLevel] = useState<"info" | "success" | "alert">("info");
  const [realtimeConnected, setRealtimeConnected] = useState(false);
  const orderQrRef = useRef<HTMLDivElement>(null);
  const produkUploadRef = useRef<HTMLInputElement>(null);
  const colorUploadRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const galleryUploadRef = useRef<HTMLInputElement>(null);
  const heroUploadRef = useRef<HTMLInputElement>(null);
  const wasMobileViewport = useRef(window.innerWidth < 768);

  useEffect(() => {
    const handleResize = () => {
      const isMobileViewport = window.innerWidth < 768;
      if (isMobileViewport === wasMobileViewport.current) return;
      wasMobileViewport.current = isMobileViewport;
      if (isMobileViewport) {
        setSidebarCollapsed(true);
      } else {
        setSidebarCollapsed(localStorage.getItem(SIDEBAR_PREFERENCE_KEY) === "true");
      }
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const toggleSidebar = useCallback(() => {
    const nextCollapsed = !sidebarCollapsed;
    setSidebarCollapsed(nextCollapsed);
    if (window.innerWidth >= 768) {
      localStorage.setItem(SIDEBAR_PREFERENCE_KEY, String(nextCollapsed));
    }
  }, [sidebarCollapsed]);

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "b") {
        event.preventDefault();
        toggleSidebar();
      }
    };
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, [toggleSidebar]);

  useEffect(() => {
    let meta = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    if (!meta) {
      meta = document.createElement("meta");
      meta.name = "robots";
      document.head.appendChild(meta);
    }
    meta.setAttribute("content", "noindex, nofollow");

    return () => {
      meta?.setAttribute("content", "index, follow");
    };
  }, []);

  useEffect(() => {
    const prev = document.title;
    document.title = "Admin — A Chapter";
    return () => {
      document.title = prev;
    };
  }, []);

  useEffect(() => {
    if (!hasSupabaseConfig()) return;
    let active = true;
    statusAdminSession().then((status) => {
      if (!active) return;
      if (status.authenticated && status.isAdmin) {
        setSessionNotice("");
        setAuthed(true);
        return;
      }
      if (status.reason === "idle") {
        setSessionNotice(
          "Sesi berakhir karena panel admin tidak aktif lebih dari 60 menit. Silakan login kembali."
        );
      }
      void signOutAdmin();
    });
    return () => {
      active = false;
    };
  }, []);

  // Sesi berakhir di server (idle timeout / refresh token mati): langsung
  // kembalikan UI ke halaman login tanpa menunggu request berikutnya.
  useEffect(() => {
    const onExpired = (event: Event) => {
      const reason = (event as CustomEvent<{ reason?: string }>).detail?.reason;
      setSessionNotice(
        reason === "idle"
          ? "Sesi berakhir karena panel admin tidak aktif lebih dari 60 menit. Silakan login kembali."
          : "Sesi admin berakhir. Silakan login kembali."
      );
      setAuthed(false);
    };
    window.addEventListener("fm:admin-expired", onExpired);
    return () => window.removeEventListener("fm:admin-expired", onExpired);
  }, []);

  // Heartbeat idle timeout: hanya berjalan saat tab terlihat DAN window fokus.
  // Pindah tab/minimize/aplikasi lain menghentikannya, sehingga setelah
  // 60 menit panel ditinggalkan sesi ditolak server. Selama panel benar-benar
  // dilihat, sesi tidak pernah mendekati kedaluwarsa.
  useEffect(() => {
    if (!authed) return;
    let timer: number | undefined;

    const isActive = () =>
      document.visibilityState === "visible" && document.hasFocus();
    const beat = () => {
      if (isActive()) void touchAdminSession();
    };
    const start = () => {
      if (timer !== undefined) return;
      beat();
      timer = window.setInterval(beat, 60_000);
    };
    const stop = () => {
      if (timer === undefined) return;
      window.clearInterval(timer);
      timer = undefined;
    };
    const sync = () => {
      if (isActive()) start();
      else stop();
    };

    sync();
    document.addEventListener("visibilitychange", sync);
    document.addEventListener("pointerdown", sync);
    document.addEventListener("keydown", sync);
    window.addEventListener("focus", sync);
    window.addEventListener("blur", stop);
    window.addEventListener("pagehide", stop);

    return () => {
      stop();
      document.removeEventListener("visibilitychange", sync);
      document.removeEventListener("pointerdown", sync);
      document.removeEventListener("keydown", sync);
      window.removeEventListener("focus", sync);
      window.removeEventListener("blur", stop);
      window.removeEventListener("pagehide", stop);
    };
  }, [authed]);

  useEffect(() => {
    if (!authed) return;
    const saved = localStorage.getItem(BASE_URL_KEY)?.trim();
    // Default strictly to PRODUCTION_SITE_URL if unconfigured, localhost, or legacy floramory domain
    const isLocalhost = saved ? /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(saved) : false;
    const isLegacyDomain = saved ? saved.includes("floramory.store") : false;
    const initialUrl = saved && !isLocalhost && !isLegacyDomain ? saved : PRODUCTION_SITE_URL;
    setBaseUrl(initialUrl);
    if (!saved || isLocalhost || isLegacyDomain) localStorage.setItem(BASE_URL_KEY, initialUrl);
    setWaNum(localStorage.getItem(WA_KEY) || "");
    fetchWhatsAppNumber().then((value) => {
      if (value) {
        setWaNum(value);
        localStorage.setItem(WA_KEY, value);
      }
    });
    fetchProductCategories().then((cats) => {
      setCategories(cats);
    });
  }, [authed]);

  useEffect(() => {
    if (!authed) return;
    let active = true;
    void fetchHeroConfig().then(config => {
      if (active && config) setHeroConfig(config);
    });
    return () => {
      active = false;
    };
  }, [authed]);

  const showToast = useCallback((msg: string, level: "info" | "success" | "alert" = "info") => {
    setToastMsg(msg);
    setToastLevel(level);
    setToastVisible(true);
    setTimeout(() => setToastVisible(false), level === "alert" ? 5000 : 2500);
  }, []);

  useEffect(() => {
    if (!activeOrderQrTarget) return;
    let cancelled = false;
    let nextTimer: number | null = null;
    void (async () => {
      try {
        // Beri 1 frame agar QRCodeCanvas selesai merender URL target aktif.
        await new Promise<void>(resolve => window.requestAnimationFrame(() => resolve()));
        if (cancelled) return;
        const canvas = orderQrRef.current?.querySelector("canvas");
        if (!canvas) throw new Error("Canvas QR tidak tersedia.");
        const sticker = await buildQrStickerCanvas(canvas);
        if (cancelled) return;
        triggerPngDownload(sticker, activeOrderQrTarget.filename);
        if (orderQrQueueLenRef.current <= 1) {
          showToast(`Stiker QR (${activeOrderQrTarget.filename}) berhasil diunduh.`, "success");
        }
      } catch (error) {
        if (!cancelled) {
          showToast(error instanceof Error ? error.message : "Gagal membuat stiker QR.", "alert");
        }
      } finally {
        if (!cancelled) {
          nextTimer = window.setTimeout(() => {
            if (!cancelled) {
              setOrderQrDownloadQueue(prev => prev.slice(1));
            }
          }, 220);
        }
      }
    })();
    return () => {
      cancelled = true;
      if (nextTimer !== null) window.clearTimeout(nextTimer);
    };
  }, [activeOrderQrTarget, showToast]);

  const loadProducts = async () => {
    setLoadingProducts(true);
    try {
      setManagedProducts(await fetchManagedProducts());
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Gagal memuat produk");
    } finally {
      setLoadingProducts(false);
    }
  };

  const loadPreOrders = async (silent = false) => {
    if (!silent) setLoadingOrders(true);
    try {
      const [page, counts] = await Promise.all([fetchPreOrders(0), fetchPreOrderStatusCounts()]);
      setPreOrders(page.orders);
      setPreOrderOffset(page.orders.length);
      setHasMorePreOrders(page.hasMore);
      setOperationalCounts(counts);
    } catch (error) {
      if (!silent) showToast(error instanceof Error ? error.message : "Gagal memuat pre-order");
    } finally {
      if (!silent) setLoadingOrders(false);
    }
  };

  const loadAllPreOrders = async () => {
    setLoadingOrders(true);
    try {
      const orders: PreOrder[] = [];
      let offset = 0;
      let hasMore = true;
      while (hasMore) {
        const page = await fetchPreOrders(offset);
        if (page.orders.length === 0 && page.hasMore) {
          throw new Error("Gagal memuat seluruh data pre-order untuk laporan.");
        }
        orders.push(...page.orders);
        offset += page.orders.length;
        hasMore = page.hasMore;
      }
      const counts = await fetchPreOrderStatusCounts();
      setPreOrders(orders);
      setPreOrderOffset(orders.length);
      setHasMorePreOrders(false);
      setOperationalCounts(counts);
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Gagal memuat data laporan keuangan");
    } finally {
      setLoadingOrders(false);
    }
  };

  const loadMorePreOrders = async () => {
    setLoadingOrders(true);
    try {
      const page = await fetchPreOrders(preOrderOffset);
      setPreOrders(prev => [...prev, ...page.orders]);
      setPreOrderOffset(preOrderOffset + page.orders.length);
      setHasMorePreOrders(page.hasMore);
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Gagal memuat pre-order lainnya");
    } finally {
      setLoadingOrders(false);
    }
  };

  const reloadAll = async () => {
    await Promise.all([loadProducts(), loadPreOrders()]);
  };

  useEffect(() => {
    if (authed) void reloadAll();
  }, [authed]);

  // Auto-sync: polling berkala (30s) & sinkronisasi saat tab kembali aktif
  const prevNewCountRef = useRef<number>(operationalCounts.new ?? 0);
  const activeTabRef = useRef<AdminTab>(activeTab);
  const preOrderOffsetRef = useRef<number>(preOrderOffset);
  useEffect(() => {
    prevNewCountRef.current = operationalCounts.new ?? 0;
  }, [operationalCounts.new]);
  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);
  useEffect(() => {
    preOrderOffsetRef.current = preOrderOffset;
  }, [preOrderOffset]);

  useEffect(() => {
    if (!authed) return;
    setRealtimeConnected(true);

    const syncOrders = async () => {
      try {
        const counts = await fetchPreOrderStatusCounts();
        const currentNew = counts.new ?? 0;
        const hasNewOrder = currentNew > prevNewCountRef.current;
        if (hasNewOrder) {
          showToast("🛎️ Ada pre-order baru masuk!", "alert");
        }
        prevNewCountRef.current = currentNew;
        setOperationalCounts(counts);
        // Jangan menimpa data keuangan lengkap atau daftar pesanan yang sudah dipaginasi.
        if (activeTabRef.current === "keuangan") {
          await loadAllPreOrders();
        } else if (preOrderOffsetRef.current <= 50) {
          await loadPreOrders(true);
        }
        if (hasNewOrder) {
          void fetchManagedProducts()
            .then(items => setManagedProducts(items))
            .catch(() => undefined);
        }
      } catch {
        // Abaikan error background polling
      }
    };

    const interval = setInterval(() => {
      if (document.visibilityState === "visible") {
        void syncOrders();
      }
    }, 30000);

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void syncOrders();
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      setRealtimeConnected(false);
    };
  }, [authed, showToast]);

  const saveConfig = async () => {
    const clean = (baseUrl || PRODUCTION_SITE_URL).trim().replace(/\/+$/, "");
    localStorage.setItem(BASE_URL_KEY, clean);
    localStorage.setItem(WA_KEY, waNum.trim());
    try {
      await updateWhatsAppNumber(normalizeWhatsApp(waNum) || waNum);
      setConfigSaved(true);
      setTimeout(() => setConfigSaved(false), 2000);
      showToast("Konfigurasi tersimpan");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Pengaturan tersimpan lokal, tetapi gagal sinkron ke database");
    }
  };

  const useAutoUrl = () => {
    const auto = getAutoBaseUrl();
    setBaseUrl(auto);
    localStorage.setItem(BASE_URL_KEY, auto);
    showToast(`Base URL diset ke domain produksi (${auto})`);
  };

  const useLocalUrl = () => {
    const local = getLocalOriginUrl();
    setBaseUrl(local);
    localStorage.setItem(BASE_URL_KEY, local);
    showToast(`Base URL diset ke host lokal (${local})`, "alert");
  };

  const productFromForm = (): Product => {
    const existing = editingId ? managedProducts.find(p => p.id === editingId) : null;
    const cat = form.kategori.trim();
    const productId = (form.id.trim() || generateCatalogProductId()).toUpperCase();
    return {
      id: productId,
      nama_produk: form.nama.trim(),
      tier: form.tier || existing?.tier || "classic",
      kategori: cat,
      harga: form.harga.trim(),
      bunga: cat || form.bunga || existing?.bunga || "",
      deskripsi: form.deskripsi.trim(),
      bahan: form.bahan || existing?.bahan || "",
      ukuran: form.ukuran || existing?.ukuran || "",
      nama_pembeli: "",
      recipient_whatsapp: "",
      order_id: null,
      dari: "",
      pesan_personal: "",
      foto_produk: form.fotoProduk.trim(),
      color_photos: form.colorPhotos,
      gallery_photos: form.galleryPhotos,
      foto_qr: "",
      audio_url: "",
      audio_durasi: 0,
      video_url: "",
      foto_vault: "",
      is_catalog: true,
    };
  };

  const handleAddInlineCategory = async () => {
    const name = inlineCatName.trim();
    if (!name || savingCategories) return;
    const existing = categories.find(c => c.name.toLowerCase() === name.toLowerCase());
    if (existing) {
      setForm(f => ({ ...f, kategori: existing.name }));
      setInlineCatOpen(false);
      setInlineCatName("");
      showToast(`Kategori "${existing.name}" dipilih`);
      return;
    }
    const newCat: ProductCategoryItem = {
      id: name.toLowerCase().replace(/[^a-z0-9]+/g, "-") || `cat-${Date.now()}`,
      name,
    };
    const updated = [...categories, newCat];
    setCategories(updated);
    setForm(f => ({ ...f, kategori: newCat.name }));
    setInlineCatName("");
    setInlineCatOpen(false);
    setSavingCategories(true);
    try {
      await updateProductCategories(updated);
      showToast(`Kategori "${name}" ditambahkan`, "success");
    } catch {
      showToast("Gagal menyimpan kategori ke database", "alert");
    } finally {
      setSavingCategories(false);
    }
  };

  const saveProduct = async () => {
    if (!form.nama.trim() || !form.harga.trim()) {
      showToast("Lengkapi judul produk dan harga terlebih dahulu");
      return;
    }

    // Validasi URL foto produk manual (opsional namun harus http/https kala diisi).
    const fotoProdukError = validateImageUrl(form.fotoProduk);
    if (fotoProdukError) {
      showToast(fotoProdukError);
      return;
    }

    setSavingProduct(true);
    try {
      const payload = productFromForm();
      if (editingId) await updateProduct(editingId, payload);
      else await createProduct(payload);

      await loadProducts();
      showToast(editingId ? "Produk katalog diperbarui" : "Produk ditambahkan ke katalog", "success");
      if (!editingId) {
        resetForm();
      }
      setProductFormOpen(false);
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Gagal menyimpan produk", "alert");
    } finally {
      setSavingProduct(false);
    }
  };

  const resetForm = () => {
    setForm({ ...EMPTY, id: generateCatalogProductId() });
    setEditingId("");
    setInlineCatOpen(false);
    setInlineCatName("");
  };

  // Unggah foto produk: dikompresi & di-resize ke WebP di browser (maks 5 MB),
  // lalu dikirim lewat sesi admin (cookie) ke Supabase Storage.
  // URL Storage yang dihasilkan otomatis di-optimasi CDN saat ditampilkan.
  const ensureFormProductId = (): string => {
    const existing = form.id.trim();
    if (existing) return existing;
    const generated = generateCatalogProductId();
    setForm(f => ({ ...f, id: generated }));
    return generated;
  };

  const handleImageUpload = async (file: File) => {
    if (uploadingImage) return;
    const productId = ensureFormProductId();

    setUploadingImage(true);
    try {
      const url = await uploadProductImage(productId, "produk", file);
      setForm(f => ({ ...f, fotoProduk: url }));
      showToast("Foto produk terunggah (WebP, otomatis dioptimasi)");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Gagal mengunggah foto");
    } finally {
      setUploadingImage(false);
    }
  };

  const handleColorPhotoUpload = async (nuansaId: FixedNuansaId, file: File) => {
    if (uploadingColorId) return;
    const productId = ensureFormProductId();

    setUploadingColorId(nuansaId);
    try {
      const slot = `nuansa-${nuansaId}-${Date.now()}` as const;
      const url = await uploadProductImage(productId, slot, file);
      setForm(f => ({
        ...f,
        colorPhotos: { ...f.colorPhotos, [nuansaId]: url },
      }));
      showToast("Foto nuansa warna terunggah", "success");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Gagal mengunggah foto warna", "alert");
    } finally {
      setUploadingColorId("");
    }
  };

  const removeColorPhoto = (nuansaId: FixedNuansaId) => {
    setForm(f => {
      const next = { ...f.colorPhotos };
      delete next[nuansaId];
      return { ...f, colorPhotos: next };
    });
  };

  const handleGalleryUpload = async (files: FileList) => {
    if (uploadingGallery) return;
    const productId = ensureFormProductId();

    const slotsLeft = MAX_GALLERY_PHOTOS - form.galleryPhotos.length;
    if (slotsLeft <= 0) {
      showToast(`Galeri sudah penuh (maks. ${MAX_GALLERY_PHOTOS} foto).`, "alert");
      return;
    }

    const selected = Array.from(files).slice(0, slotsLeft);
    if (selected.length === 0) return;

    setUploadingGallery(true);
    try {
      const urls: string[] = [];
      for (let i = 0; i < selected.length; i++) {
        const slot = `gallery-${Date.now()}-${i}` as const;
        const url = await uploadProductImage(productId, slot, selected[i]);
        urls.push(url);
      }
      setForm(f => ({
        ...f,
        galleryPhotos: [...f.galleryPhotos, ...urls].slice(0, MAX_GALLERY_PHOTOS),
      }));
      showToast(`${urls.length} foto galeri terunggah (WebP, otomatis dioptimasi)`, "success");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Gagal mengunggah foto galeri", "alert");
    } finally {
      setUploadingGallery(false);
    }
  };

  const removeGalleryPhoto = (url: string) => {
    setForm(f => ({ ...f, galleryPhotos: f.galleryPhotos.filter(item => item !== url) }));
  };

  const handleHeroImageUpload = async (file: File) => {
    if (uploadingHeroImage) return;
    setUploadingHeroImage(true);
    try {
      const url = await uploadProductImage("site-settings-hero", "produk", file);
      setHeroConfig(current => ({ ...current, bgImageUrl: url }));
      showToast("Foto banner berhasil diunggah.", "success");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Gagal mengunggah foto banner.", "alert");
    } finally {
      setUploadingHeroImage(false);
    }
  };

  const saveHeroConfig = async () => {
    setSavingHeroConfig(true);
    try {
      await updateHeroConfig({
        ...heroConfig,
        bgImageUrl: heroConfig.bgImageUrl || "",
      });
      showToast("Hero banner berhasil diperbarui!", "success");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Gagal menyimpan hero banner.", "alert");
    } finally {
      setSavingHeroConfig(false);
    }
  };

  const editProduct = (product: Product) => {
    setForm(productToForm(product));
    setEditingId(product.id);
    setInlineCatOpen(false);
    setInlineCatName("");
    setProductFormOpen(true);
    setActiveTab("produk");
    showToast(`Mode edit: ${product.nama_produk || product.id}`);
  };

  const handleArchiveProduct = async (product: Product) => {
    const ok = window.confirm(`Arsipkan produk ${product.id}? Produk disembunyikan dari katalog, tetapi datanya tetap tersimpan dan bisa dipulihkan.`);
    if (!ok) return;

    try {
      await archiveProduct(product.id);
      setManagedProducts(products => products.map(item =>
        item.id === product.id ? { ...item, deleted_at: new Date().toISOString() } : item
      ));
      if (editingId === product.id) resetForm();
      await loadProducts();
      showToast("Produk diarsipkan. Data tetap aman dan bisa dipulihkan.", "success");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Gagal mengarsipkan produk");
    }
  };

  const handleRestoreProduct = async (product: Product) => {
    try {
      await restoreProduct(product.id);
      setManagedProducts(products => products.map(item =>
        item.id === product.id ? { ...item, deleted_at: null } : item
      ));
      await loadProducts();
      showToast("Produk berhasil dipulihkan.", "success");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Gagal memulihkan produk");
    }
  };

  const handleDeleteProduct = async (product: Product) => {
    const ok = window.confirm(`Hapus permanen produk ${product.id}? Tindakan ini tidak bisa dibatalkan. Gunakan "Arsipkan" jika hanya ingin menyembunyikannya.`);
    if (!ok) return;

    try {
      await deleteProduct(product.id, [
        product.foto_produk,
        product.foto_qr,
        product.foto_vault,
        ...(product.gallery_photos || []),
        ...Object.values(product.color_photos || {}),
      ]);
      setManagedProducts(products => products.filter(item => item.id !== product.id));
      if (editingId === product.id) resetForm();
      await loadProducts();
      showToast("Produk berhasil dihapus secara permanen", "success");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Gagal menghapus produk");
    }
  };

  const setOrderStatus = async (order: PreOrder, status: string) => {
    if (!order.id) return;
    const previousStatus = getOrderStatus(order.status);
    const nextStatus = getOrderStatus(status);
    try {
      // Satu grup = satu pre-order. Semua perubahan status grup harus
      // meng-cascade ke seluruh karya, bukan hanya item yang dipilih.
      if (order.group_id) {
        await updatePreOrderGroupStatus(order.group_id, status);
        setPreOrders(orders =>
          orders.map(item =>
            item.group_id === order.group_id ? { ...item, status } : item
          )
        );
        const counts = await fetchPreOrderStatusCounts();
        setOperationalCounts(counts);

        if (nextStatus === "dp_verified") {
          void notifyDpConfirmed(order.id).catch(error => {
            console.warn("[DP_NOTIFICATION_AUDIT_ERROR]", error);
          });
          const itemCount =
            order.group_item_count ||
            preOrders.filter(item => item.group_id === order.group_id).length;
          showToast(
            `DP grup ${order.group_number || order.group_id} dikonfirmasi untuk ${itemCount} karya.`,
            "success"
          );
          return;
        }

        const groupStatusLabel =
          ORDER_STATUSES.find(option => option.value === nextStatus)?.label || nextStatus;
        showToast(`Status grup diperbarui: ${groupStatusLabel}`, "success");
        return;
      }

      await updatePreOrderStatus(order.id, status);
      setPreOrders(orders => orders.map(item => item.id === order.id ? { ...item, status } : item));
      if (previousStatus !== nextStatus) {
        const prevBucket: keyof PreOrderStatusCounts =
          previousStatus === "in_production" ? "dp_verified" : previousStatus;
        const nextBucket: keyof PreOrderStatusCounts =
          nextStatus === "in_production" ? "dp_verified" : nextStatus;
        if (prevBucket !== nextBucket) {
          setOperationalCounts(counts => {
            const updated = { ...counts };
            updated[prevBucket] = Math.max(0, counts[prevBucket] - 1);
            updated[nextBucket] = counts[nextBucket] + 1;
            return updated;
          });
        }
        if (nextStatus === "dp_verified") {
          void notifyDpConfirmed(order.id).catch(error => {
            console.warn("[DP_NOTIFICATION_AUDIT_ERROR]", error);
          });
          showToast("DP manual dikonfirmasi. Gunakan tombol 'Kirim Link WA' untuk mengirim tautan Vault ke pemesan.", "success");
          return;
        }
      }
      const statusLabel = ORDER_STATUSES.find(option => option.value === status)?.label || status;
      showToast(`Status pesanan diperbarui: ${statusLabel}`, "success");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Gagal mengubah status pre-order");
    }
  };

  const logout = async () => {
    await signOutAdmin();
    setSessionNotice("");
    setAuthed(false);
  };

  const buildQrPrintCanvas = (
    canvas: HTMLCanvasElement,
    serial: string
  ): HTMLCanvasElement | null => {
    // High-resolution canvas for physical printing (acrylic tags, sticker paper, gift cards)
    // Canvas dimensions: 1200 x 1500 px (well above 1024x1024 minimum requirement)
    const printCanvas = document.createElement("canvas");
    printCanvas.width = 1200;
    printCanvas.height = 1500;
    const ctx = printCanvas.getContext("2d");
    if (!ctx) return null;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    // 1. Luxury botanical card background
    ctx.fillStyle = "#fafbff";
    if (ctx.roundRect) {
      ctx.roundRect(0, 0, 1200, 1500, 48);
      ctx.fill();
    } else {
      ctx.fillRect(0, 0, 1200, 1500);
    }

    // Subtle aesthetic outer border
    ctx.strokeStyle = "rgba(105, 112, 153, 0.25)";
    ctx.lineWidth = 4;
    if (ctx.roundRect) {
      ctx.roundRect(0, 0, 1200, 1500, 48);
      ctx.stroke();
    } else {
      ctx.strokeRect(0, 0, 1200, 1500);
    }

    // 2. Draw 1024x1024 QR Code at 1:1 pixel mapping with quiet zone
    ctx.drawImage(canvas, 88, 80, 1024, 1024);

    // 3. Micro-QR Frame & Branding Integration
    ctx.fillStyle = "#111111";
    ctx.font = "bold 64px 'Cormorant Garamond', Georgia, serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("A Chapter", 600, 1170);

    ctx.fillStyle = "#4f557d";
    ctx.font = "500 36px 'DM Sans', -apple-system, sans-serif";
    ctx.fillText("Smart Eco-Preserved Artware · Memory Vault", 600, 1230);

    ctx.fillStyle = "#697099";
    ctx.font = "bold 32px 'SF Mono', Menlo, Consolas, monospace";
    ctx.fillText("#" + serial, 600, 1290);

    ctx.fillStyle = "#4a4a4a";
    ctx.font = "26px 'DM Sans', -apple-system, sans-serif";
    ctx.fillText("Scan untuk membuka Memory Vault", 600, 1350);

    return printCanvas;
  };

  const downloadQrCanvas = (canvas: HTMLCanvasElement, serial: string) => {
    const printCanvas = buildQrPrintCanvas(canvas, serial);
    if (!printCanvas) {
      showToast("Gagal membuat canvas cetak resolusi tinggi");
      return;
    }
    const link = document.createElement("a");
    link.download = `achapter-qr-${serial || "new"}.png`;
    link.href = printCanvas.toDataURL("image/png");
    link.click();
    showToast("QR Code resolusi cetak (1200×1500) berhasil didownload", "success");
  };

  const orderQrId = (order: PreOrder) => {
    const suffix = String(order.id || "").replace(/[^a-zA-Z0-9]/g, "").slice(0, 8).toUpperCase();
    return suffix ? `ORD-${suffix}` : "";
  };

  const getOrderQrDetails = (order: PreOrder) => {
    if (!order.id) return null;
    const base = (localStorage.getItem(BASE_URL_KEY) || baseUrl || PRODUCTION_SITE_URL).trim().replace(/\/+$/, "");
    const linkedProduct = managedProducts.find(product => product.order_id === order.id);
    const id = linkedProduct?.id || orderQrId(order);
    return {
      id,
      url: `${base}/produk?id=${encodeURIComponent(id)}`,
      ready: Boolean(linkedProduct || order.vault_submitted_at),
    };
  };

  const buildOrderAssetFilename = (prefix: "QR", order: PreOrder, fallbackId: string) => {
    const refCode = (order.order_number || fallbackId || "order").replace(/[^a-zA-Z0-9_-]/g, "");
    const itemTag = (order.group_item_count || 1) > 1 ? `-Karya-${order.group_item_index || 1}` : "";
    return `${prefix}-${refCode}${itemTag}.png`;
  };

  const startOrderQrDownload = (order: PreOrder) => {
    const details = getOrderQrDetails(order);
    if (!details) {
      showToast("ID pesanan tidak tersedia, QR tidak dapat dibuat.", "alert");
      return;
    }
    if (!details.ready) {
      showToast("Simpan konten Memory Vault sebelum mengunduh QR.", "alert");
      return;
    }
    if (/^https?:\/\/(localhost|127\.0\.0\.1)(?::\d+)?\//i.test(details.url)) {
      showToast("URL lokal terdeteksi. Jangan cetak QR untuk produk fisik.", "alert");
      return;
    }
    const filename = buildOrderAssetFilename("QR", order, details.id);
    setOrderQrDownloadQueue(prev => [...prev, { url: details.url, id: details.id, filename }]);
  };

  const startGroupQrDownload = (groupOrders: PreOrder[]) => {
    const targets: { url: string; id: string; filename: string }[] = [];
    for (const item of groupOrders) {
      const details = getOrderQrDetails(item);
      if (!details || !details.ready) continue;
      if (/^https?:\/\/(localhost|127\.0\.0\.1)(?::\d+)?\//i.test(details.url)) {
        showToast("URL lokal terdeteksi. Jangan cetak QR untuk produk fisik.", "alert");
        return;
      }
      targets.push({
        url: details.url,
        id: details.id,
        filename: buildOrderAssetFilename("QR", item, details.id),
      });
    }
    if (targets.length === 0) {
      showToast("Belum ada QR yang siap diunduh untuk grup ini.", "alert");
      return;
    }
    setOrderQrDownloadQueue(prev => [...prev, ...targets]);
    showToast(`Mengunduh ${targets.length} stiker QR secara berurutan…`, "success");
  };

  const saveOrderEmail = async (order: PreOrder) => {
    if (!order.id) return;
    const cleanEmail = editingEmailValue.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      showToast("Format alamat email tidak valid.", "alert");
      return;
    }
    setSavingEmailOrderId(order.id);
    try {
      await updatePreOrderEmail(order.id, cleanEmail, order.group_id);
      setPreOrders(orders =>
        orders.map(item =>
          order.group_id
            ? item.group_id === order.group_id
              ? { ...item, customer_email: cleanEmail }
              : item
            : item.id === order.id
              ? { ...item, customer_email: cleanEmail }
              : item
        )
      );
      setEditingEmailOrderId("");
      setEditingEmailValue("");
      showToast("Email pemulihan OTP pelanggan berhasil disimpan.", "success");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Gagal menyimpan email pelanggan.", "alert");
    } finally {
      setSavingEmailOrderId("");
    }
  };

  const exportPreOrders = () => {
    const columns = [
      "id",
      "customer_name",
      "customer_email",
      "whatsapp",
      "shipping_city",
      "shipping_address",
      "product_name",
      "status",
      "created_at",
      "custom_request",
    ] as const;
    const escapeCsv = (value: string | number | undefined) => {
      const text = String(value ?? "");
      const safeText = /^[\t\r ]*[=+\-@]/.test(text) ? `'${text}` : text;
      return `"${safeText.replace(/"/g, '""')}"`;
    };
    const csv = [
      columns.join(","),
      ...preOrders.map(order => columns.map(column => escapeCsv(order[column])).join(",")),
    ].join("\r\n");
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const now = new Date();
    const date = [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, "0"),
      String(now.getDate()).padStart(2, "0"),
    ].join("-");
    link.href = url;
    link.download = `achapter-orders-${date}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const exportFinancialReport = () => {
    const columns = ["Tanggal", "Nama Pelanggan", "Produk", "Nilai Penuh", "Nilai DP", "Sisa", "Status DP Manual"];
    const escapeCsv = (value: string | number) => {
      const text = String(value);
      const safeText = /^[\t\r ]*[=+\-@]/.test(text) ? `'${text}` : text;
      return `"${safeText.replace(/"/g, '""')}"`;
    };
    const rows = filteredFinancialTransactions.map(({ order, product, amount, receivedAmount, remainingBalance, isFullySettled }) => [
      order.created_at ? new Date(order.created_at).toLocaleDateString("id-ID", {
        day: "numeric",
        month: "short",
        year: "numeric",
      }) : "",
      order.customer_name || "Tanpa nama",
      product?.nama_produk || order.product_name || order.product_id || "Produk tidak ditemukan",
      amount,
      receivedAmount,
      remainingBalance,
      isFullySettled ? "Lunas (100%)" : "DP Diterima (50%)",
    ]);
    const csv = [
      columns.map(escapeCsv).join(","),
      ...rows.map(row => row.map(escapeCsv).join(",")),
    ].join("\r\n");
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `achapter-laporan-keuangan-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const activeProducts = useMemo(
    () => managedProducts.filter(p => (p.status || "active") === "active" && !p.deleted_at),
    [managedProducts]
  );
  const catalogProducts = useMemo(
    () =>
      managedProducts
        .filter(p => p.is_catalog === true)
        .sort((a, b) => {
          const aActive = (a.status || "active") === "active" && !a.deleted_at ? 0 : 1;
          const bActive = (b.status || "active") === "active" && !b.deleted_at ? 0 : 1;
          return aActive - bActive;
        }),
    [managedProducts]
  );
  const search = productSearch.trim().toLowerCase();
  const filteredProducts = catalogProducts.filter(p =>
    !search ||
    p.id.toLowerCase().includes(search) ||
    p.nama_produk.toLowerCase().includes(search) ||
    p.tier.toLowerCase().includes(search) ||
    (Boolean(p.kategori) && (p.kategori || "").toLowerCase().includes(search))
  );
  const recentProducts = activeProducts.slice(0, 5);
  const tierCounts = TIER_OPTIONS.map(option => ({
    ...option,
    count: activeProducts.filter(product => product.tier === option.value).length,
  }));
  const financialTransactions = useMemo(() => preOrders
    .filter(order => isDpReceivedStatus(order.status))
    .map(order => {
      const product = managedProducts.find(item => item.id === order.product_id)
        || managedProducts.find(item => item.nama_produk.toLowerCase() === order.product_name.toLowerCase());
      const amount = product ? parsePrice(product.harga) : 0;
      const normalizedStatus = (order.status || "").toLowerCase();
      const isFullySettled = ["paid", "completed"].includes(normalizedStatus);
      const receivedAmount = isFullySettled ? amount : amount * 0.5;
      return {
        order,
        product,
        amount,
        receivedAmount,
        remainingBalance: amount - receivedAmount,
        isFullySettled,
      };
    }), [managedProducts, preOrders]);
  const totalOmzet = financialTransactions.reduce((sum, transaction) => sum + transaction.amount, 0);
  const totalCashIn = financialTransactions.reduce((sum, transaction) => sum + transaction.receivedAmount, 0);
  const totalRemaining = totalOmzet - totalCashIn;
  const averageTransaction = financialTransactions.length ? totalOmzet / financialTransactions.length : 0;
  const normalizedFinancialSearch = financialSearch.trim().toLowerCase();
  const now = new Date();
  const financialPeriodStart = financialPeriod === "month"
    ? new Date(now.getFullYear(), now.getMonth(), 1)
    : financialPeriod === "30days"
      ? new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)
      : null;
  const filteredFinancialTransactions = financialTransactions.filter(({ order, product }) => {
    const matchesSearch = !normalizedFinancialSearch || [
      order.customer_name,
      order.whatsapp,
      product?.nama_produk,
      order.product_name,
      order.product_id,
    ].some(value => (value || "").toLowerCase().includes(normalizedFinancialSearch));
    if (!matchesSearch) return false;
    if (!financialPeriodStart) return true;
    const createdAt = order.created_at ? new Date(order.created_at) : null;
    return createdAt !== null && !Number.isNaN(createdAt.getTime()) && createdAt >= financialPeriodStart && createdAt <= now;
  });
  const normalizedOrderSearch = orderSearch.trim().toLowerCase();
  const searchedOrders = preOrders.filter(order => {
    if (!normalizedOrderSearch) return true;
    return [
      order.customer_name,
      order.whatsapp,
      order.product_name,
      order.recipient_name,
    ].some(value => (value || "").toLowerCase().includes(normalizedOrderSearch));
  });
  const filteredOrders = searchedOrders.filter(order =>
    orderFilterStatus === "all" || getOrderStatus(order.status) === orderFilterStatus
  );
  const orderStatusCounts = ORDER_STATUSES.reduce<Record<string, number>>((counts, status) => {
    counts[status.value] = searchedOrders.filter(order => getOrderStatus(order.status) === status.value).length;
    return counts;
  }, {});
  const tabs: { id: AdminTab; label: string; icon: ComponentType<{ size?: number }> }[] = [
    { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
    { id: "produk", label: "Produk", icon: Box },
    { id: "pesanan", label: "Pesanan", icon: ClipboardList },
    { id: "keuangan", label: "Keuangan", icon: TrendingUp },
    { id: "pengaturan", label: "Pengaturan", icon: Settings },
  ];

  if (!authed) return (
    <LoginGate
      notice={sessionNotice}
      onLogin={() => {
        setSessionNotice("");
        setAuthed(true);
      }}
    />
  );

  const renderProductForm = () => (
    <>
      <button className="admin-outline-btn admin-back-to-products" onClick={() => setProductFormOpen(false)}>
        ← Kembali ke Daftar Produk
      </button>
      <div className="admin-panel-card admin-product-form-card">
        <div className="admin-panel-head">
          <div>
            <h2>Informasi Produk Katalog</h2>
            <p>{editingId ? `Perbarui detail produk ${form.nama || form.id}.` : "Lengkapi judul, harga, kategori, dan deskripsi produk katalog."}</p>
          </div>
          {editingId && <span className="admin-pill">Edit #{editingId}</span>}
        </div>

        <div className="admin-form-group">
          <label className="admin-form-label" htmlFor="catalog-title">
            Judul Produk <span className="required-star">*</span>
          </label>
          <input
            id="catalog-title"
            className="admin-form-input"
            type="text"
            placeholder="Contoh: Keychain Mawar Rosa Eternal"
            value={form.nama}
            onChange={e => setForm(f => ({ ...f, nama: e.target.value }))}
          />
        </div>

        <div className="admin-form-row">
          <div className="admin-form-group">
            <label className="admin-form-label" htmlFor="catalog-price">
              Harga <span className="required-star">*</span>
            </label>
            <input
              id="catalog-price"
              className="admin-form-input"
              type="text"
              placeholder="Contoh: Rp55.000"
              value={form.harga}
              onChange={e => setForm(f => ({ ...f, harga: e.target.value }))}
            />
          </div>

          <div className="admin-form-group">
            <label className="admin-form-label" htmlFor="catalog-category">Kategori Produk</label>
            <div className="admin-category-select-row">
              <select
                id="catalog-category"
                className="admin-form-select"
                value={form.kategori}
                onChange={e => setForm(f => ({ ...f, kategori: e.target.value, bunga: e.target.value }))}
              >
                <option value="">— Pilih Kategori —</option>
                {categories.map(c => (
                  <option key={c.id} value={c.name}>{c.name}</option>
                ))}
                {form.kategori && !categories.some(c => c.name.toLowerCase() === form.kategori.toLowerCase()) && (
                  <option value={form.kategori}>{form.kategori}</option>
                )}
              </select>
              <button
                type="button"
                className="admin-outline-btn"
                onClick={() => setInlineCatOpen(prev => !prev)}
              >
                {inlineCatOpen ? "Tutup" : "+ Tambah Kategori"}
              </button>
            </div>
            {inlineCatOpen && (
              <div className="admin-inline-category-box">
                <input
                  className="admin-form-input"
                  type="text"
                  placeholder="Nama kategori baru (mis. Kalung)"
                  value={inlineCatName}
                  onChange={e => setInlineCatName(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void handleAddInlineCategory();
                    }
                  }}
                />
                <button
                  type="button"
                  className="btn-save-config"
                  disabled={savingCategories || !inlineCatName.trim()}
                  onClick={() => void handleAddInlineCategory()}
                >
                  {savingCategories ? "Menyimpan..." : "Simpan"}
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="admin-form-group">
          <label className="admin-form-label" htmlFor="catalog-description">Deskripsi Produk</label>
          <textarea
            id="catalog-description"
            className="admin-form-textarea"
            placeholder="Ceritakan singkat tentang produk ini..."
            value={form.deskripsi}
            onChange={e => setForm(f => ({ ...f, deskripsi: e.target.value }))}
          />
        </div>
      </div>

      <div className="admin-panel-card admin-product-form-card">
        <div className="admin-panel-head">
          <div>
            <h2>Foto Produk &amp; Nuansa Warna</h2>
            <p>Unggah foto utama serta foto per nuansa warna agar tampilan produk berubah saat pembeli memilih warna.</p>
          </div>
        </div>

        <div className="admin-form-group">
          <label className="admin-form-label">Foto Utama Produk</label>
          <div className="admin-upload-row">
            <input
              className="admin-form-input"
              type="text"
              placeholder="URL atau unggah otomatis"
              value={form.fotoProduk}
              onChange={e => setForm(f => ({ ...f, fotoProduk: e.target.value }))}
            />
            <button
              type="button"
              className="admin-upload-btn"
              disabled={uploadingImage}
              onClick={() => produkUploadRef.current?.click()}
            >
              {uploadingImage ? "Mengunggah..." : "Unggah Foto"}
            </button>
            <input
              ref={produkUploadRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/avif,image/gif"
              className="admin-upload-input"
              onChange={e => {
                const file = e.target.files?.[0];
                if (file) void handleImageUpload(file);
                e.target.value = "";
              }}
            />
          </div>
          {form.fotoProduk.startsWith("http") && (
            <img className="admin-upload-preview" src={productImageUrl(form.fotoProduk, "thumb")} alt="Pratinjau foto produk" />
          )}
          {(() => {
            const err = form.fotoProduk.trim() ? validateImageUrl(form.fotoProduk) : null;
            if (err) return <p className="form-hint form-hint-error">{err}</p>;
            if (form.fotoProduk.trim() && !isSupabaseStorageUrl(form.fotoProduk)) {
              return (
                <p className="form-hint form-hint-warn">
                  URL eksternal tidak dioptimasi CDN. Sambungkan ke storage dengan "Unggah Foto".
                </p>
              );
            }
            return null;
          })()}
          <p className="form-hint">Maks. 5 MB · otomatis dikompresi ke WebP · tampil juga saat pembeli memilih nuansa Custom.</p>
        </div>

        <div className="admin-form-group">
          <label className="admin-form-label">Foto per Nuansa Warna (Opsional)</label>
          <div className="admin-color-variants-grid">
            {FIXED_NUANSA_WARNA_OPTIONS.map(option => {
              const photoUrl = form.colorPhotos[option.id] || "";
              const isUploadingThis = uploadingColorId === option.id;
              return (
                <div className="admin-color-variant-card" key={option.id}>
                  <div className="admin-color-variant-head">
                    <span
                      className="admin-color-variant-dot"
                      style={{ background: option.swatch }}
                      aria-hidden="true"
                    />
                    <div>
                      <strong>{option.label}</strong>
                      <span>{option.detail}</span>
                    </div>
                  </div>

                  {photoUrl ? (
                    <div className="admin-color-variant-preview">
                      <img src={productImageUrl(photoUrl, "thumb")} alt={`Foto ${option.label}`} />
                      <button
                        type="button"
                        className="admin-gallery-remove"
                        onClick={() => removeColorPhoto(option.id)}
                        aria-label={`Hapus foto ${option.label}`}
                        title="Hapus foto warna"
                      >
                        ✕
                      </button>
                    </div>
                  ) : (
                    <div className="admin-color-variant-empty">Belum ada foto</div>
                  )}

                  <button
                    type="button"
                    className="admin-outline-btn admin-color-variant-upload"
                    disabled={Boolean(uploadingColorId)}
                    onClick={() => colorUploadRefs.current[option.id]?.click()}
                  >
                    {isUploadingThis ? "Mengunggah..." : photoUrl ? "Ganti Foto" : "Unggah Foto"}
                  </button>
                  <input
                    ref={el => { colorUploadRefs.current[option.id] = el; }}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/avif,image/gif"
                    className="admin-upload-input"
                    onChange={e => {
                      const file = e.target.files?.[0];
                      if (file) void handleColorPhotoUpload(option.id, file);
                      e.target.value = "";
                    }}
                  />
                </div>
              );
            })}
          </div>
          <p className="form-hint">
            Saat pengunjung mengklik warna di halaman produk, foto produk otomatis berpindah ke foto warna yang sesuai.
          </p>
        </div>

        <div className="admin-form-group">
          <label className="admin-form-label">Galeri Foto Tambahan (Opsional)</label>
          <div className="admin-upload-row">
            <button
              type="button"
              className="admin-upload-btn"
              disabled={uploadingGallery || form.galleryPhotos.length >= MAX_GALLERY_PHOTOS}
              onClick={() => galleryUploadRef.current?.click()}
            >
              {uploadingGallery ? "Mengunggah..." : "Tambah Foto Galeri"}
            </button>
            <input
              ref={galleryUploadRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/avif,image/gif"
              multiple
              className="admin-upload-input"
              onChange={e => {
                if (e.target.files?.length) void handleGalleryUpload(e.target.files);
                e.target.value = "";
              }}
            />
          </div>
          {form.galleryPhotos.length > 0 ? (
            <div className="admin-gallery-grid">
              {form.galleryPhotos.map(url => (
                <div className="admin-gallery-item" key={url}>
                  <img src={productImageUrl(url, "thumb")} alt="Foto galeri produk" />
                  <button
                    type="button"
                    className="admin-gallery-remove"
                    onClick={() => removeGalleryPhoto(url)}
                    aria-label="Hapus foto galeri"
                    title="Hapus foto"
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="form-hint">Belum ada foto galeri tambahan.</p>
          )}
          <p className="form-hint">
            Maks. {MAX_GALLERY_PHOTOS} foto tambahan · otomatis dikompresi ke WebP.
          </p>
        </div>
      </div>

      <div className="admin-panel-card admin-product-form-card">
        <div className="admin-form-actions">
          <button type="button" className="btn-generate" onClick={saveProduct} disabled={savingProduct}>
            {savingProduct ? "Menyimpan..." : editingId ? "Update Katalog" : "Simpan ke Katalog"}
          </button>
          <button type="button" className="btn-reset" onClick={resetForm}>Bersihkan</button>
        </div>
      </div>
    </>
  );

  const renderProductList = () => (
    <div className="admin-panel-card">
      <div className="admin-panel-head">
        <div>
          <h2>Etalase Toko</h2>
          <p>{catalogProducts.length} produk ditampilkan di etalase toko.</p>
        </div>
        <div className="admin-panel-head-actions">
          <button className="admin-primary-btn" onClick={() => {
            resetForm();
            setProductFormOpen(true);
          }}>
            + Tambah Produk Katalog
          </button>
        </div>
      </div>

      <input
        className="admin-form-input admin-product-search"
        type="search"
        placeholder="Cari produk etalase (ID, nama, kategori, tier)..."
        value={productSearch}
        onChange={e => setProductSearch(e.target.value)}
      />
      <div className="admin-list">
        {loadingProducts ? (
          <div className="manage-empty">Memuat data...</div>
        ) : filteredProducts.length === 0 ? (
          <div className="manage-empty">Belum ada produk etalase toko.</div>
        ) : filteredProducts.map(product => {
          const base = (localStorage.getItem(BASE_URL_KEY) || baseUrl || PRODUCTION_SITE_URL).trim().replace(/\/+$/, "");
          const productUrl = `${base}/produk?id=${encodeURIComponent(product.id)}`;
          return (
            <div className={`admin-list-item admin-product-row${editingId === product.id ? " active" : ""}`} key={product.id}>
              <div className="admin-list-main">
                <strong>{product.nama_produk || product.id}</strong>
                <span className="admin-product-id">#{product.id}</span>
              </div>
              <span className={`admin-product-status${product.deleted_at || product.status === "archived" ? " is-archived" : " is-active"}`}>
                {product.deleted_at ? "Dihapus" : product.status === "archived" ? "Terarsip" : "Aktif"}
              </span>
              <span className={`admin-tier-badge tier-${product.tier.toLowerCase()}`}>
                {TIER_OPTIONS.find(option => option.value === product.tier.toLowerCase())?.label || product.tier}
              </span>
              <span className="admin-product-price">{formatHarga(product.harga) || "Tanpa harga"}</span>
              <div className="admin-list-actions">
                <button type="button" onClick={() => editProduct(product)}>Edit</button>
                <a href={productUrl} target="_blank" rel="noopener noreferrer">Cek</a>
                <details className="admin-product-more">
                  <summary aria-label={`Aksi lainnya untuk ${product.nama_produk || product.id}`} title="Aksi lainnya">
                    <MoreVertical size={16} aria-hidden="true" />
                  </summary>
                  <div className="admin-product-more-menu">
                    {product.deleted_at ? (
                      <button type="button" onClick={event => {
                        void handleRestoreProduct(product);
                        event.currentTarget.closest("details")?.removeAttribute("open");
                      }}>Pulihkan</button>
                    ) : (
                      <>
                        <button type="button" onClick={event => {
                          void handleArchiveProduct(product);
                          event.currentTarget.closest("details")?.removeAttribute("open");
                        }}>Arsipkan</button>
                        <button type="button" className="danger" onClick={event => {
                          void handleDeleteProduct(product);
                          event.currentTarget.closest("details")?.removeAttribute("open");
                        }}>Hapus permanen</button>
                      </>
                    )}
                  </div>
                </details>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );

  const vaultBadgeFor = (order: PreOrder) => {
    const submitted = Boolean(order.vault_submitted_at);
    const photoCount =
      (Array.isArray(order.vault_photos) ? order.vault_photos.length : 0) ||
      (order.foto_vault ? 1 : 0);
    const parts: string[] = [];
    if (photoCount > 0) parts.push(`${photoCount} foto`);
    if (order.personal_message) parts.push("surat");
    if (order.audio_url) {
      parts.push(order.audio_url.includes("spotify") ? "Spotify" : "audio");
    }
    if (order.vault_audio_message) parts.push("catatan audio");
    if (order.video_url) parts.push("video");
    const submittedLabel = order.vault_submitted_at
      ? new Date(order.vault_submitted_at).toLocaleDateString("id-ID", {
          day: "2-digit",
          month: "short",
          year: "numeric",
        })
      : "";
    return { submitted, parts, submittedLabel };
  };

  // Vault baru selalu punya momen perayaan; vault lama yang dibuat sebelum
  // migrasi tidak punya `vault_moment` dan tampil sebagai arsip memoar.
  const celebrationMetaFor = (order: PreOrder) => {
    const moment = getVaultMoment(order.vault_moment);
    if (!moment) return null;
    const label = vaultMomentLabel(order.vault_moment_label);
    return {
      moment: moment.id === "custom" && label ? label : moment.name,
      skin: getVaultSkin(order.vault_skin).name,
      hook: getVaultHook(order.vault_hook_id).name,
    };
  };

  const renderPreOrders = () => (
    <div className="admin-panel-card">
      <div className="admin-panel-head">
        <div>
          <p>{orderStatusCounts.new ?? operationalCounts.new ?? 0} permintaan baru menunggu konfirmasi.</p>
        </div>
        <div className="admin-panel-head-actions">
          <button className="admin-outline-btn" onClick={exportPreOrders}>
            <Download size={16} /> Export CSV
          </button>
        </div>
      </div>
      <div className="admin-order-filters">
        <input
          className="admin-form-input"
          type="search"
          placeholder="Cari nama, WhatsApp, produk, atau penerima"
          value={orderSearch}
          onChange={event => setOrderSearch(event.target.value)}
          aria-label="Cari pre-order"
        />
        <div className="admin-order-filter-tabs" role="group" aria-label="Filter status pre-order">
          <button
            type="button"
            className={`admin-order-filter${orderFilterStatus === "all" ? " active" : ""}`}
            onClick={() => setOrderFilterStatus("all")}
            aria-pressed={orderFilterStatus === "all"}
          >
            Semua <span>{searchedOrders.length}</span>
          </button>
          {ORDER_STATUSES.map(status => (
            <button
              type="button"
              key={status.value}
              className={`admin-order-filter status-${status.value}${orderFilterStatus === status.value ? " active" : ""}`}
              onClick={() => setOrderFilterStatus(status.value)}
              aria-pressed={orderFilterStatus === status.value}
            >
              {status.label} <span>{orderStatusCounts[status.value] || 0}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="admin-list">
        {loadingOrders ? (
          <div className="manage-empty">Memuat pre-order...</div>
        ) : preOrders.length === 0 ? (
          <div className="manage-empty">Belum ada pre-order.</div>
        ) : filteredOrders.length === 0 ? (
          <div className="manage-empty">Tidak ada pre-order yang cocok dengan pencarian atau filter ini.</div>
        ) : (() => {
          // Petakan seluruh karya dalam grup yang sama agar aksi multi-karya
          // (Kirim Semua Link WA, Salin Semua Link, Unduh Semua QR) tersedia dalam 1 klik.
          const groupMembersMap = new Map<string, PreOrder[]>();
          for (const item of preOrders) {
            if (!item.group_id) continue;
            const list = groupMembersMap.get(item.group_id) || [];
            list.push(item);
            groupMembersMap.set(item.group_id, list);
          }
          groupMembersMap.forEach((list, key) => {
            list.sort((a, b) => (a.group_item_index || 0) - (b.group_item_index || 0));
            groupMembersMap.set(key, list);
          });
          const renderedGroupHeaders = new Set<string>();

          return filteredOrders.map(order => {
          const currentStatus = getOrderStatus(order.status);
          const customerName = order.customer_name || "Kak";
          const activeBaseUrl = (localStorage.getItem(BASE_URL_KEY) || baseUrl || PRODUCTION_SITE_URL)
            .trim()
            .replace(/\/+$/, "");
          const setupToken = order.vault_setup_token || order.id || "";
          const vaultUrl = `${activeBaseUrl}/vault-setup?token=${encodeURIComponent(setupToken)}`;
          const orderQrDetails = getOrderQrDetails(order);
          const canPrintQr = Boolean(
            order.id &&
            orderQrDetails?.ready &&
            !/^https?:\/\/(localhost|127\.0\.0\.1)(?::\d+)?\//i.test(orderQrDetails.url)
          );

          const groupMembers = order.group_id ? (groupMembersMap.get(order.group_id) || [order]) : [order];
          const isMultiGroup = Boolean(order.group_id && groupMembers.length > 1);
          const showGroupHeader = isMultiGroup && order.group_id && !renderedGroupHeaders.has(order.group_id);
          if (showGroupHeader && order.group_id) renderedGroupHeaders.add(order.group_id);

          const readyGroupQrCount = isMultiGroup
            ? groupMembers.filter(member => {
                const d = getOrderQrDetails(member);
                return Boolean(member.id && d?.ready && !/^https?:\/\/(localhost|127\.0\.0\.1)(?::\d+)?\//i.test(d.url));
              }).length
            : 0;
          const submittedGroupCount = isMultiGroup
            ? groupMembers.filter(member => Boolean(member.vault_submitted_at)).length
            : 0;

          const buildGroupWaMessage = () => {
            const lines = groupMembers.map((member, idx) => {
              const memberToken = member.vault_setup_token || member.id || "";
              const memberUrl = `${activeBaseUrl}/vault-setup?token=${encodeURIComponent(memberToken)}`;
              const detail = [member.nuansa, member.inisial ? `Inisial ${member.inisial}` : ""].filter(Boolean).join(" · ");
              const title = detail
                ? `${member.product_name || "Karya A Chapter"} (${detail})`
                : member.product_name || "Karya A Chapter";
              return `Karya ${member.group_item_index || idx + 1} — ${title}\n${memberUrl}`;
            });
            return `Halo ${customerName}, DP manual untuk pesanan ${order.group_number || order.order_number || order.id} (${groupMembers.length} karya) sudah dikonfirmasi.\n\nSetiap karya mendapatkan 1 QR Memory Vault terpisah. Berikut link rahasia Memory Vault untuk masing-masing karya:\n\n${lines.join("\n\n")}`;
          };

          const singleWaText = isMultiGroup
            ? `Halo ${customerName}, DP manual untuk pesanan ${order.group_number || order.order_number || order.id} (Karya ${order.group_item_index || 1} dari ${order.group_item_count || groupMembers.length} — ${order.product_name || "Karya A Chapter"}) sudah dikonfirmasi. Berikut link rahasia Memory Vault A Chapter: ${vaultUrl}`
            : `Halo ${customerName}, DP manual untuk pesanan ${order.order_number || order.id} sudah dikonfirmasi. Berikut link rahasia Memory Vault A Chapter: ${vaultUrl}`;

          return (
            <div key={order.id || `${order.whatsapp}-${order.created_at}`}>
              {showGroupHeader && (
                <div
                  className="admin-order-group-bar"
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "0.75rem",
                    padding: "0.75rem 1rem",
                    marginBottom: "0.35rem",
                    borderRadius: "12px",
                    border: "1px solid rgba(107, 31, 42, 0.24)",
                    background: "rgba(107, 31, 42, 0.05)",
                  }}
                >
                  <div style={{ display: "flex", flexDirection: "column", gap: "0.18rem" }}>
                    <strong style={{ fontSize: "0.86rem", color: "#4a1019" }}>
                      Grup {order.group_number || order.group_id?.slice(0, 8)} · {customerName} ({groupMembers.length} Karya = {groupMembers.length} QR Terpisah)
                    </strong>
                    <span style={{ fontSize: "0.76rem", color: "#5e4a4e" }}>
                      {submittedGroupCount}/{groupMembers.length} Memory Vault terisi · {readyGroupQrCount}/{groupMembers.length} QR siap diunduh
                    </span>
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "0.45rem" }}>
                    <button
                      type="button"
                      className="admin-outline-btn"
                      onClick={() => void (async () => {
                        try {
                          await navigator.clipboard.writeText(buildGroupWaMessage());
                          showToast(`Semua ${groupMembers.length} link Vault grup berhasil disalin.`, "success");
                        } catch {
                          showToast("Gagal menyalin link Vault grup.", "alert");
                        }
                      })()}
                    >
                      Salin Semua Link ({groupMembers.length})
                    </button>
                    <a
                      className="admin-outline-btn"
                      href={`https://wa.me/${normalizeWhatsApp(order.whatsapp)}?text=${encodeURIComponent(buildGroupWaMessage())}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Kirim Semua Link WA ({groupMembers.length} Karya)
                    </a>
                    <button
                      type="button"
                      className="admin-order-sync-btn"
                      disabled={readyGroupQrCount === 0}
                      onClick={() => startGroupQrDownload(groupMembers)}
                    >
                      <Download size={14} aria-hidden="true" /> Unduh Semua QR ({readyGroupQrCount})
                    </button>
                  </div>
                </div>
              )}
            <div className="admin-list-item admin-order-row">
              <div className="admin-order-main">
                <div className="admin-order-primary">
                  <div className="admin-order-heading">
                    <strong>{order.customer_name || "Tanpa nama"}</strong>
                    <span className="admin-order-date">
                      {order.created_at ? new Date(order.created_at).toLocaleDateString("id-ID", {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      }) : ""}
                    </span>
                  </div>
                  <span className="admin-order-meta admin-order-phone">
                    <Phone size={13} aria-hidden="true" />
                    {order.whatsapp ? (
                      <a href={`https://wa.me/${normalizeWhatsApp(order.whatsapp)}`} target="_blank" rel="noopener noreferrer">
                        {order.whatsapp}
                      </a>
                    ) : "Tidak tersedia"}
                  </span>
                  <span className="admin-order-meta admin-order-email" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.35rem" }}>
                    <Mail size={13} aria-hidden="true" />
                    {editingEmailOrderId === order.id ? (
                      <span style={{ display: "inline-flex", flexWrap: "wrap", alignItems: "center", gap: "0.3rem" }}>
                        <input
                          type="email"
                          className="admin-form-input"
                          style={{ padding: "0.22rem 0.45rem", fontSize: "0.78rem", minWidth: "185px" }}
                          value={editingEmailValue}
                          onChange={event => setEditingEmailValue(event.target.value)}
                          placeholder="email@pelanggan.com"
                          aria-label={`Email pemulihan OTP untuk ${customerName}`}
                        />
                        <button
                          type="button"
                          className="admin-outline-btn"
                          style={{ padding: "0.2rem 0.5rem", fontSize: "0.74rem" }}
                          disabled={savingEmailOrderId === order.id}
                          onClick={() => void saveOrderEmail(order)}
                        >
                          {savingEmailOrderId === order.id ? "Menyimpan..." : "Simpan"}
                        </button>
                        <button
                          type="button"
                          className="admin-outline-btn"
                          style={{ padding: "0.2rem 0.5rem", fontSize: "0.74rem" }}
                          disabled={savingEmailOrderId === order.id}
                          onClick={() => {
                            setEditingEmailOrderId("");
                            setEditingEmailValue("");
                          }}
                        >
                          Batal
                        </button>
                      </span>
                    ) : (
                      <>
                        <span>{order.customer_email || "Email OTP belum terdaftar"}</span>
                        {order.id && (
                          <button
                            type="button"
                            className="admin-outline-btn"
                            style={{ padding: "0.12rem 0.45rem", fontSize: "0.72rem" }}
                            onClick={() => {
                              setEditingEmailOrderId(order.id || "");
                              setEditingEmailValue(order.customer_email || "");
                            }}
                          >
                            {order.customer_email ? "Ubah" : "+ Isi Email OTP"}
                          </button>
                        )}
                      </>
                    )}
                  </span>
                  <span className="admin-order-meta admin-order-product">
                    {order.product_name || order.product_id || "Produk belum dipilih"}
                  </span>
                  {order.nuansa && (
                    <span className="admin-order-meta admin-order-group-detail">
                      Nuansa: {order.nuansa}{order.inisial ? ` · Inisial: ${order.inisial}` : ""}
                    </span>
                  )}
                  {order.group_number && (
                    <span className="admin-order-meta admin-order-group-detail">
                      Grup <strong>{order.group_number}</strong> · Karya {order.group_item_index || 1} dari {order.group_item_count || 1}
                    </span>
                  )}
                  {Boolean(order.group_total_amount) && (
                    <span className="admin-order-meta admin-order-group-detail">
                      Total grup {formatHarga(String(order.group_total_amount))} · DP 50% manual {formatHarga(String(order.group_dp_amount || 0))}
                    </span>
                  )}
                  {(order.shipping_city || order.shipping_address) && (
                    <span className="admin-order-meta admin-order-group-detail">
                      Kirim: {[order.shipping_city, order.shipping_address].filter(Boolean).join(" · ")}
                    </span>
                  )}
                </div>
                <div className="admin-order-payment">
                  <span className="admin-status-caption">Status Pre-Order / DP</span>
                  <select
                    className={`admin-order-status-select status-${currentStatus}`}
                    value={currentStatus}
                    disabled={!order.id}
                    aria-label={`Status pre-order pesanan ${customerName}`}
                    onChange={event => void setOrderStatus(order, event.target.value)}
                  >
                    {ORDER_STATUSES.map(status => <option value={status.value} key={status.value}>{status.label}</option>)}
                  </select>
                </div>
                <div className="admin-order-memory">
                  <span className="admin-status-caption">Status Memori Vault</span>
                  <div className="admin-order-pin-row">
                    {(() => {
                      const { submitted, parts, submittedLabel } = vaultBadgeFor(order);
                      const celebration = celebrationMetaFor(order);
                      return (
                        <>
                          <span className={`admin-order-pin-status ${submitted ? "ready" : "pending"}`}>
                            {submitted ? "✓ Kenangan Terisi & Terkunci" : "Menunggu Pengisian Kenangan"}
                          </span>
                          {submitted && (
                            <span className="admin-order-vault-summary">
                              {submittedLabel ? `Diisi ${submittedLabel}` : "Sudah diisi"}
                              {parts.length > 0 ? ` · ${parts.join(" · ")}` : ""}
                            </span>
                          )}
                          {celebration && (
                            <span className="admin-order-vault-summary">
                              Perayaan: {celebration.moment} · Skin {celebration.skin} · Hook {celebration.hook}
                            </span>
                          )}
                        </>
                      );
                    })()}
                    {order.vault_secret_clue && (
                      <span className="admin-order-vault-summary">
                        Clue Kata Unik: “{order.vault_secret_clue}”
                      </span>
                    )}
                  </div>
                </div>
                {(order.recipient_name || order.personal_message || order.custom_request) && (
                  <details className="admin-order-note">
                    <summary>
                      <ChevronRight size={14} className="admin-note-chevron" aria-hidden="true" />
                      {order.recipient_name ? `Penerima: ${order.recipient_name}` : "Detail pesan"}
                    </summary>
                    {(order.personal_message || order.custom_request) && (
                      <p>{order.personal_message || order.custom_request}</p>
                    )}
                  </details>
                )}
              </div>
              <div className="admin-list-actions">
                <button
                  type="button"
                  aria-label={`Salin link Vault untuk pesanan ${order.order_number || order.id || customerName}`}
                  className="admin-outline-btn"
                  disabled={!order.id}
                  onClick={() => void (async () => {
                    try {
                      await navigator.clipboard.writeText(vaultUrl);
                      showToast("Link Vault berhasil disalin.", "success");
                    } catch (error) {
                      console.error("[VAULT_LINK_COPY_ERROR]", error);
                      showToast("Gagal menyalin link Vault. Periksa izin clipboard browser.", "alert");
                    }
                  })()}
                >
                  Salin Link Vault
                </button>
                <a
                  className="admin-outline-btn"
                  aria-label={`Kirim link Vault melalui WhatsApp kepada ${customerName}`}
                  aria-disabled={!order.id}
                  href={`https://wa.me/${normalizeWhatsApp(order.whatsapp)}?text=${encodeURIComponent(singleWaText)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {isMultiGroup ? `Kirim Link Karya ${order.group_item_index || 1}` : "Kirim Link WA"}
                </a>
                <button
                  type="button"
                  className="admin-order-sync-btn"
                  disabled={!canPrintQr}
                  aria-label={`Unduh stiker QR untuk pesanan ${order.order_number || order.id || customerName}`}
                  onClick={() => startOrderQrDownload(order)}
                >
                  <Download size={14} aria-hidden="true" /> Unduh QR
                </button>
              </div>
            </div>
            </div>
          );
        });
        })()}
      </div>
      {hasMorePreOrders && (
        <div className="admin-load-more">
          <button className="admin-outline-btn" onClick={loadMorePreOrders} disabled={loadingOrders}>
            Muat lebih banyak
          </button>
        </div>
      )}

      {activeOrderQrTarget && (
        <div
          ref={orderQrRef}
          aria-hidden="true"
          style={{ position: "fixed", left: "-10000px", top: 0 }}
        >
          <QRCode
            key={activeOrderQrTarget.url}
            value={activeOrderQrTarget.url}
            size={1040}
            fgColor="#111111"
            bgColor="#ffffff"
            level="H"
            marginSize={4}
          />
        </div>
      )}
    </div>
  );

  const renderOrders = renderPreOrders;

  const renderFinancialReport = () => (
    <>
      <section className="admin-financial-stats">
        <article className="admin-financial-card">
          <span className="admin-financial-icon is-omzet"><DollarSign size={20} /></span>
          <div><p>Total Omzet</p><strong>{formatCurrency(totalOmzet)}</strong></div>
        </article>
        <article className="admin-financial-card">
          <span className="admin-financial-icon is-cash"><Wallet size={20} /></span>
          <div>
            <p>DP Manual Diterima</p>
            <strong>{formatCurrency(totalCashIn)}</strong>
            <small className="admin-financial-subtotal">Sisa piutang: {formatCurrency(totalRemaining)}</small>
          </div>
        </article>
        <article className="admin-financial-card">
          <span className="admin-financial-icon is-count"><ClipboardList size={20} /></span>
          <div><p>Total Transaksi</p><strong>{financialTransactions.length}</strong></div>
        </article>
        <article className="admin-financial-card">
          <span className="admin-financial-icon is-average"><TrendingUp size={20} /></span>
          <div><p>Rata-rata Order</p><strong>{formatCurrency(averageTransaction)}</strong></div>
        </article>
      </section>
      <div className="admin-panel-card">
        <div className="admin-panel-head">
          <div>
            <h2>Daftar Transaksi</h2>
            <p>{loadingOrders ? "Memuat seluruh data pre-order..." : `${financialTransactions.length} Pre-order terkonfirmasi (DP diterima atau lunas).`}</p>
          </div>
        </div>
        <div className="admin-financial-controls">
          <input
            className="admin-form-input"
            type="search"
            value={financialSearch}
            onChange={event => setFinancialSearch(event.target.value)}
            placeholder="Cari pelanggan, WhatsApp, atau produk"
            aria-label="Cari laporan keuangan"
          />
          <select
            className="admin-form-select"
            value={financialPeriod}
            onChange={event => {
              const value = event.target.value;
              setFinancialPeriod(value === "month" || value === "30days" ? value : "all");
            }}
            aria-label="Filter periode laporan keuangan"
          >
            <option value="all">Semua periode</option>
            <option value="month">Bulan ini</option>
            <option value="30days">30 hari terakhir</option>
          </select>
          <button className="admin-outline-btn" onClick={exportFinancialReport} disabled={loadingOrders || filteredFinancialTransactions.length === 0}>
            <Download size={16} /> Export Laporan Keuangan (CSV)
          </button>
        </div>
        {loadingOrders ? (
          <div className="manage-empty">Memuat laporan keuangan...</div>
        ) : financialTransactions.length === 0 ? (
          <div className="manage-empty">Belum ada Pre-order terkonfirmasi (DP diterima atau lunas).</div>
        ) : filteredFinancialTransactions.length === 0 ? (
          <div className="manage-empty">Tidak ada transaksi yang cocok dengan pencarian atau periode ini.</div>
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table admin-financial-table">
              <thead>
                <tr><th>Tanggal</th><th>Pelanggan</th><th>Produk</th><th>Nilai Transaksi</th><th>Dibayar</th><th>Sisa</th><th>Status</th></tr>
              </thead>
              <tbody>
                {filteredFinancialTransactions.map(({ order, product, amount, receivedAmount, remainingBalance, isFullySettled }) => (
                  <tr key={order.id || `${order.whatsapp}-${order.created_at}`}>
                    <td>{order.created_at ? new Date(order.created_at).toLocaleDateString("id-ID", {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                    }) : "-"}</td>
                    <td>{order.customer_name || "Tanpa nama"}</td>
                    <td>{product?.nama_produk || order.product_name || order.product_id || "Produk tidak ditemukan"}</td>
                    <td>{product ? formatCurrency(amount) : "Harga tidak tersedia"}</td>
                    <td>{product ? formatCurrency(receivedAmount) : "Harga tidak tersedia"}</td>
                    <td>{product ? formatCurrency(remainingBalance) : "Harga tidak tersedia"}</td>
                    <td>
                      <span className={`status-badge ${isFullySettled ? "status-completed" : "status-waiting_dp"}`}>
                        {isFullySettled ? "Lunas (100%)" : "DP 50%"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th colSpan={3}>Total ({filteredFinancialTransactions.length} transaksi)</th>
                  <th>{formatCurrency(filteredFinancialTransactions.reduce((sum, transaction) => sum + transaction.amount, 0))}</th>
                  <th>{formatCurrency(filteredFinancialTransactions.reduce((sum, transaction) => sum + transaction.receivedAmount, 0))}</th>
                  <th>{formatCurrency(filteredFinancialTransactions.reduce((sum, transaction) => sum + transaction.remainingBalance, 0))}</th>
                  <th />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>
    </>
  );

  const renderDashboard = () => (
    <>
      <section className="admin-stats-grid">
        <div className="admin-stat-card"><span>{activeProducts.length}</span><p>Total produk</p></div>
        {tierCounts.map(tier => (
          <div className="admin-stat-card" key={tier.value}><span>{tier.count}</span><p>{tier.label}</p></div>
        ))}
        <div className="admin-stat-card"><span>{operationalCounts.new ?? 0}</span><p>Permintaan Baru</p></div>
        <div className="admin-stat-card"><span>{operationalCounts.waiting_dp}</span><p>Menunggu DP Manual</p></div>
        <div className="admin-stat-card"><span>{operationalCounts.dp_verified || 0}</span><p>DP Diterima (50%)</p></div>
        <div className="admin-stat-card"><span>{operationalCounts.completed}</span><p>Selesai</p></div>
      </section>
      <div className="admin-panel-card">
        <div className="admin-panel-head">
          <div>
            <h2>Produk terbaru</h2>
            <p>5 entri terakhir dari sumber data.</p>
          </div>
        </div>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead><tr><th>Nama Produk</th><th>Tier</th><th>Harga</th><th>Bunga</th></tr></thead>
            <tbody>
              {recentProducts.length === 0 ? (
                <tr><td colSpan={4}>Belum ada produk aktif.</td></tr>
              ) : recentProducts.map(product => (
                <tr key={product.id}>
                  <td>{product.nama_produk}</td>
                  <td>{product.tier}</td>
                  <td>{formatHarga(product.harga)}</td>
                  <td>{product.bunga || "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );

  const renderSettings = () => (
    <div className="admin-two-col">
      <div className="admin-panel-card">
        <div className="admin-panel-head">
          <div>
            <h2>Pengaturan Website</h2>
            <p>Base URL dipakai untuk QR, WhatsApp dipakai di halaman scan.</p>
          </div>
          {configSaved && <span className="admin-pill">Tersimpan</span>}
        </div>
        <div className="admin-form-group">
          <label className="admin-form-label">Base URL website (Target QR Code)</label>
          <div className="settings-input-group" style={{ display: "flex", gap: "8px" }}>
            <input className="admin-form-input" type="text" placeholder="https://www.achapter.my.id"
              value={baseUrl} onChange={e => setBaseUrl(e.target.value)} />
            <button type="button" className="btn-save-config" onClick={useAutoUrl} title="Set ke domain produksi">Produksi</button>
            {import.meta.env.DEV && (
              <>
                <button type="button" className="admin-outline-btn" onClick={useLocalUrl} title="Set ke host browser saat ini (dev mode)">Lokal</button>
                <button
                  type="button"
                  className="admin-outline-btn"
                  onClick={() => {
                    const ip = window.prompt(
                      "Masukkan alamat IP lokal (contoh: 192.168.1.10:5173):",
                      "192.168.1.10:5173"
                    );
                    if (ip) {
                      const url = `http://${ip.replace(/^https?:\/\//, "")}`;
                      setBaseUrl(url);
                      localStorage.setItem(BASE_URL_KEY, url);
                      showToast(`Base URL diset ke IP lokal (${url})`, "alert");
                    }
                  }}
                  title="Isi IP LAN untuk test langsung dari HP"
                >
                  IP Lokal
                </button>
              </>
            )}
          </div>
          <div style={{ marginTop: "6px", fontSize: "0.8rem", color: "#4f557d", wordBreak: "break-all" }}>
            <strong>URL aktif di QR:</strong>{" "}
            {(baseUrl || PRODUCTION_SITE_URL).replace(/\/+$/, "")}/produk?id=<em>&lt;ID produk&gt;</em>
          </div>
          <small style={{ display: "block", marginTop: "4px", color: "#697099", fontSize: "0.75rem" }}>
            Default selalu mengarah ke <strong>{PRODUCTION_SITE_URL}</strong> agar QR fisik yang dicetak tidak memuat link localhost.
          </small>
          {/^https?:\/\/(localhost|127\.0\.0\.1)/i.test(baseUrl) && (
            <div style={{ marginTop: "6px", color: "#c0392b", fontSize: "0.75rem", fontWeight: 600 }}>
              ⚠️ Peringatan: Base URL sedang mengarah ke localhost. Jangan cetak QR fisik dengan URL ini!
            </div>
          )}
        </div>
        <div className="admin-form-group">
          <label className="admin-form-label">Nomor WhatsApp</label>
          <input className="admin-form-input" type="text" placeholder="6281234567890"
            value={waNum} onChange={e => setWaNum(e.target.value)} />
        </div>

        <button className="btn-generate" onClick={saveConfig}>Simpan Pengaturan</button>
      </div>

      <div className="admin-panel-card">
        <div className="admin-panel-head">
          <div>
            <h2>Kelola Kategori Produk</h2>
            <p>Kategori ini akan otomatis muncul di form pemesanan dan filter katalog.</p>
          </div>
        </div>

        <div className="admin-form-group">
          <label className="admin-form-label">Tambah Kategori Baru</label>
          <div style={{ display: "flex", gap: "8px" }}>
            <input
              className="admin-form-input"
              type="text"
              placeholder="Contoh: Keychain, Bag Charm, Buket"
              value={newCatName}
              onChange={e => setNewCatName(e.target.value)}
              onKeyDown={e => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  const name = newCatName.trim();
                  if (!name) return;
                  if (categories.some(c => c.name.toLowerCase() === name.toLowerCase())) {
                    showToast("Kategori sudah ada", "alert");
                    return;
                  }
                  const updated = [...categories, { id: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"), name }];
                  setCategories(updated);
                  setNewCatName("");
                  setSavingCategories(true);
                  updateProductCategories(updated)
                    .then(() => showToast(`Kategori "${name}" berhasil ditambahkan`, "success"))
                    .catch(() => showToast("Gagal menyimpan kategori", "alert"))
                    .finally(() => setSavingCategories(false));
                }
              }}
            />
            <button
              type="button"
              className="btn-save-config"
              disabled={savingCategories || !newCatName.trim()}
              onClick={() => {
                const name = newCatName.trim();
                if (!name) return;
                if (categories.some(c => c.name.toLowerCase() === name.toLowerCase())) {
                  showToast("Kategori sudah ada", "alert");
                  return;
                }
                const updated = [...categories, { id: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"), name }];
                setCategories(updated);
                setNewCatName("");
                setSavingCategories(true);
                updateProductCategories(updated)
                  .then(() => showToast(`Kategori "${name}" berhasil ditambahkan`, "success"))
                  .catch(() => showToast("Gagal menyimpan kategori", "alert"))
                  .finally(() => setSavingCategories(false));
              }}
            >
              + Tambah
            </button>
          </div>
          <p className="form-hint" style={{ marginTop: "6px" }}>
            Tekan Enter atau klik tombol Tambah untuk menyimpan.
          </p>
        </div>

        <div className="admin-form-group">
          <label className="admin-form-label">Daftar Kategori Aktif ({categories.length})</label>
          {categories.length === 0 ? (
            <p className="form-hint">Belum ada kategori. Tambahkan di atas.</p>
          ) : (
            <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", marginTop: "6px" }}>
              {categories.map(cat => (
                <div
                  key={cat.id}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    padding: "6px 12px",
                    background: "#f0f2fa",
                    border: "1px solid #d4daf0",
                    borderRadius: "6px",
                    fontSize: "0.85rem",
                    fontWeight: 500,
                    color: "#283049",
                  }}
                >
                  <span>{cat.name}</span>
                  <button
                    type="button"
                    title={`Hapus kategori ${cat.name}`}
                    style={{
                      border: "none",
                      background: "transparent",
                      color: "#b03a2e",
                      cursor: "pointer",
                      fontWeight: "bold",
                      fontSize: "1rem",
                      lineHeight: 1,
                      padding: "0 2px",
                    }}
                    onClick={() => {
                      if (!window.confirm(`Hapus kategori "${cat.name}"?`)) return;
                      const updated = categories.filter(c => c.id !== cat.id);
                      setCategories(updated);
                      setSavingCategories(true);
                      updateProductCategories(updated)
                        .then(() => showToast(`Kategori "${cat.name}" dihapus`, "success"))
                        .catch(() => showToast("Gagal memperbarui kategori", "alert"))
                        .finally(() => setSavingCategories(false));
                    }}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="admin-panel-card" style={{ gridColumn: "1 / -1" }}>
        <div className="admin-panel-head">
          <div>
            <h2>Pengaturan Hero Banner (Slide 1)</h2>
            <p>Konten editorial yang tampil di bagian atas halaman utama.</p>
          </div>
        </div>
        <div className="admin-form-group">
          <label className="admin-form-label" htmlFor="hero-eyebrow">Eyebrow text</label>
          <input
            id="hero-eyebrow"
            className="admin-form-input"
            value={heroConfig.eyebrow}
            onChange={event => setHeroConfig(current => ({ ...current, eyebrow: event.target.value }))}
          />
        </div>
        <div className="admin-form-group">
          <label className="admin-form-label" htmlFor="hero-headline">Headline</label>
          <textarea
            id="hero-headline"
            className="admin-form-input"
            rows={3}
            value={heroConfig.headline}
            onChange={event => setHeroConfig(current => ({ ...current, headline: event.target.value }))}
          />
        </div>
        <div className="admin-form-group">
          <label className="admin-form-label" htmlFor="hero-description">Description</label>
          <textarea
            id="hero-description"
            className="admin-form-input"
            rows={4}
            value={heroConfig.description}
            onChange={event => setHeroConfig(current => ({ ...current, description: event.target.value }))}
          />
        </div>
        <div className="admin-form-group">
          <label className="admin-form-label" htmlFor="hero-cta-text">CTA Button Label</label>
          <input
            id="hero-cta-text"
            className="admin-form-input"
            value={heroConfig.ctaText}
            onChange={event => setHeroConfig(current => ({ ...current, ctaText: event.target.value }))}
          />
        </div>
        <div className="admin-form-group">
          <label className="admin-form-label" htmlFor="hero-cta-link">CTA Button Link</label>
          <input
            id="hero-cta-link"
            className="admin-form-input"
            value={heroConfig.ctaLink}
            onChange={event => setHeroConfig(current => ({ ...current, ctaLink: event.target.value }))}
            placeholder="#chapters"
          />
        </div>
        <div className="admin-form-group">
          <label className="admin-form-label" htmlFor="hero-background-url">Background Image URL</label>
          <input
            id="hero-background-url"
            className="admin-form-input"
            type="url"
            value={heroConfig.bgImageUrl || ""}
            onChange={event => setHeroConfig(current => ({ ...current, bgImageUrl: event.target.value }))}
            placeholder="https://..."
          />
          <input
            ref={heroUploadRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/avif,image/gif"
            hidden
            onChange={event => {
              const file = event.target.files?.[0];
              if (file) void handleHeroImageUpload(file);
              event.target.value = "";
            }}
          />
          <button
            type="button"
            className="admin-outline-btn"
            style={{ marginTop: 8 }}
            onClick={() => heroUploadRef.current?.click()}
            disabled={uploadingHeroImage}
          >
            {uploadingHeroImage ? "Mengunggah..." : "Upload Foto Banner"}
          </button>
        </div>
        <button
          type="button"
          className="btn-generate"
          onClick={() => void saveHeroConfig()}
          disabled={savingHeroConfig}
        >
          <span className="hero-config-save-content">
            {savingHeroConfig && <RefreshCw size={16} className="hero-config-spinner" aria-hidden="true" />}
            {savingHeroConfig ? "Menyimpan..." : "Simpan Perubahan Banner"}
          </span>
        </button>
      </div>
      <div className="admin-panel-card">
        <div className="admin-panel-head">
          <div>
            <h2>Catatan Operasional</h2>
            <p>Checklist singkat sebelum produk dicetak.</p>
          </div>
        </div>
        <div className="admin-check-list">
          <p>Produk aktif hanya muncul jika status Supabase adalah active.</p>
          <p>Jangan cetak QR dari URL localhost.</p>
          <p>Gunakan Supabase Storage untuk foto yang stabil.</p>
          <p>Setelah mengubah environment Vercel, lakukan redeploy.</p>
        </div>
      </div>
    </div>
  );

  const titleMap: Record<AdminTab, { title: string; desc: string }> = {
    dashboard: { title: "Dashboard", desc: "Ringkasan katalog dan pesanan A Chapter." },
    produk: { title: "Produk", desc: "Kelola katalog produk A Chapter." },
    pesanan: { title: "Pesanan", desc: "Kelola pre-order dan pakai data Memory Vault pelanggan." },
    keuangan: { title: "Rekap DP Manual", desc: "Pantau pre-order dengan DP manual yang sudah terverifikasi." },
    pengaturan: { title: "Pengaturan", desc: "Atur domain QR dan nomor WhatsApp aktif." },
  };

  const renderContent = () => {
    if (activeTab === "dashboard") return renderDashboard();
    if (activeTab === "produk") return productFormOpen ? renderProductForm() : renderProductList();
    if (activeTab === "pesanan") return renderPreOrders();
    if (activeTab === "keuangan") return renderFinancialReport();
    return renderSettings();
  };

  return (
    <div className={`admin-shell${sidebarCollapsed ? " is-sidebar-collapsed" : " admin-sidebar-open"}`}>
      <aside className="admin-sidebar">
        <div className="admin-brand">
          <div className="admin-brand-main">
            <div className="admin-brand-mark">A</div>
            <div className="admin-brand-info">
              <strong aria-label="A Chapter">A Chapter</strong>
              <span>Admin Panel</span>
            </div>
          </div>
          <button
            type="button"
            className="admin-sidebar-burger"
            onClick={toggleSidebar}
            aria-label={sidebarCollapsed ? "Perluas menu sidebar" : "Ciutkan menu sidebar"}
            title={sidebarCollapsed ? "Perluas menu sidebar" : "Ciutkan menu sidebar"}
          >
            <Menu size={18} />
          </button>
        </div>
        <nav className="admin-side-nav">
          {tabs.map(tab => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                data-tab={tab.id}
                aria-label={tab.label}
                className={activeTab === tab.id ? "active" : ""}
                title={sidebarCollapsed ? tab.label : undefined}
                onClick={() => {
                  setActiveTab(tab.id);
                  if (window.innerWidth < 768) setSidebarCollapsed(true);
                  if (tab.id === "keuangan") void loadAllPreOrders();
                }}
              >
                <Icon size={16} />
                <span className="admin-nav-label">{tab.label}</span>
              </button>
            );
          })}
        </nav>
        <div className="admin-sidebar-footer">
          <p>Smart Eco-Preserved Artware</p>
          <span>Sumber data: Supabase</span>
          <div className="admin-realtime-indicator">
            <span className={`admin-realtime-dot${realtimeConnected ? " connected" : ""}`} />
            <span>{realtimeConnected ? "Auto-sync aktif" : "Auto-sync nonaktif"}</span>
          </div>
          <button onClick={logout}><LogOut size={16} /><span>Keluar</span></button>
        </div>
      </aside>

      {!sidebarCollapsed && (
        <button
          type="button"
          className="admin-sidebar-backdrop"
          onClick={() => setSidebarCollapsed(true)}
          aria-label="Tutup menu admin"
        />
      )}

      <main className="admin-main">
        <header className="admin-main-header">
          <div className="admin-header-title">
            <button
              type="button"
              className="admin-sidebar-toggle"
              onClick={toggleSidebar}
              aria-label={sidebarCollapsed ? "Perluas sidebar" : "Ciutkan sidebar"}
              aria-expanded={!sidebarCollapsed}
              title="Toggle sidebar (Ctrl+B)"
            >
              <Menu size={20} />
            </button>
            <div>
              <h1>{activeTab === "produk" && productFormOpen ? (editingId ? "Edit Produk Katalog" : "Tambah Produk Katalog") : titleMap[activeTab].title}</h1>
              <p>{activeTab === "produk" && productFormOpen ? "Isi judul, harga, kategori, deskripsi, dan foto produk." : titleMap[activeTab].desc}</p>
            </div>
          </div>
          <div className="admin-header-actions">
            <button type="button" className="admin-outline-btn" onClick={() => activeTab === "keuangan" ? void loadAllPreOrders() : void reloadAll()} disabled={loadingProducts || loadingOrders}>
              <RefreshCw size={16} />
              Muat ulang data
            </button>
            <button type="button" className="admin-outline-btn admin-header-logout" onClick={logout}>
              <LogOut size={16} />
              Keluar
            </button>
          </div>
        </header>
        {renderContent()}
      </main>

      <div className={`admin-toast${toastVisible ? " show" : ""} admin-toast--${toastLevel}`}>{toastMsg}</div>
    </div>
  );
}
