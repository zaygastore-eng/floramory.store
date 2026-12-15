import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { Flower2, QrCode, Sparkles } from "lucide-react";
import ProductImage from "@/components/ProductImage";
import SiteHeader from "@/components/SiteHeader";
import SiteFooter from "@/components/SiteFooter";
import VaultShowcase from "@/components/VaultShowcase";
import OrderStickyBar from "@/components/OrderStickyBar";
import {
  fetchCatalogProducts,
  fetchHeroConfig,
  tierLabel,
  type CatalogProduct,
  type HeroConfig,
} from "@/lib/api";
import { applyPageMeta } from "@/lib/seo";
import { formatHarga, pageUrl } from "@/lib/site";


function ProductCard({
  product,
  onClick,
}: {
  product: CatalogProduct;
  onClick: () => void;
}) {
  const tier = product.tier.toLowerCase();
  const badge = product.editionTag || tierLabel(tier);
  const hasSecondaryImage = Boolean(product.hoverImageUrl);

  return (
    <button
      type="button"
      className="product-card editorial-product-card"
      onClick={onClick}
      aria-label={`Lihat detail ${product.nama_produk}`}
    >
      <div className={`product-img${hasSecondaryImage ? " has-secondary-image" : " single-image"}`}>
        <div className="product-img-layer product-img-primary">
          <ProductImage
            src={product.foto_produk}
            size="thumb"
            alt={product.nama_produk}
            width={480}
            height={600}
            loading="lazy"
            fallback={
              <div className="product-img-monogram" aria-label="A Chapter Botanical Atelier">
                <img
                  src="/a-chapter-logo.png"
                  alt="A Chapter"
                  className="product-fallback-logo"
                  width={130}
                  height={39}
                  loading="lazy"
                  decoding="async"
                />
              </div>
            }
          />
        </div>
        {hasSecondaryImage && (
          <div className="product-img-layer product-img-secondary" aria-hidden="true">
            <ProductImage
              src={product.hoverImageUrl || ""}
              size="thumb"
              alt=""
              width={480}
              height={600}
              loading="lazy"
              fallback={
                <div className="product-img-monogram" aria-hidden="true">
                  <img
                    src="/a-chapter-logo.png"
                    alt=""
                    className="product-fallback-logo"
                    width={130}
                    height={39}
                    loading="lazy"
                    decoding="async"
                  />
                </div>
              }
            />
          </div>
        )}
        <span className="product-badge">{badge}</span>
        <span className="product-qr-badge">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2" width="16" height="16" aria-hidden="true">
            <rect x="3" y="3" width="7" height="7" /><rect x="14" y="3" width="7" height="7" />
            <rect x="3" y="14" width="7" height="7" />
            <path d="M14 14h2v2h-2zM18 14h2v2h-2zM14 18h2v2h-2zM18 18h2v2h-2z" />
          </svg>
          <span>QR Vault Included</span>
        </span>
      </div>
      <div className="product-info">
        <div className="product-name">{product.nama_produk}</div>
        {product.bunga && <div className="product-latin-name">{product.bunga}</div>}
        {product.deskripsi && <div className="product-desc">{product.deskripsi}</div>}
        <div className="product-footer">
          <span className="product-price">{formatHarga(product.harga)}</span>
          <span className="product-btn">Lihat &amp; Atur →</span>
        </div>
      </div>
    </button>
  );
}


const faqItems = [
  {
    q: "Apa itu A Chapter & Fitur Smart-QR?",
    a: "A Chapter adalah kerajinan botani abadi (preserved artware) yang dilengkapi teknologi Smart-QR Code untuk menyimpan kenangan digital (album foto, video, atau musik) di dalam karya resin."
  },
  {
    q: "Bagaimana cara kustomisasi produknya?",
    a: "Anda bisa memilih nuansa palet warna (Crimson Romance, Bridgerton Blue, Classic Ivory, atau Custom), menambahkan inisial huruf/angka (khusus Keychain & Bag Charm, opsional), serta menyematkan kenangan digital pribadi saat mengisi halaman pre-order."
  },
  {
    q: "Bagaimana sistem pembayaran dan pre-order-nya?",
    a: "Karena setiap karya dibuat secara khusus (bespoke), kami menerapkan sistem DP (Down Payment) 50%. DP dibayarkan secara manual melalui WhatsApp setelah atelier mengonfirmasi ketersediaan dan ongkos kirim. Pelunasan dilakukan saat karya selesai dan siap dikirim."
  },
  {
    q: "Berapa lama proses pembuatan & ke mana pengirimannya?",
    a: "Pengerjaan memakan waktu 5–7 hari kerja. Untuk fase peluncuran perdana ini, pengiriman dikirim langsung dari Surabaya dan difokuskan ke seluruh wilayah Jawa Timur."
  },
  {
    q: "Apakah bunga di dalam resin bisa layu?",
    a: "Tidak. Kami menggunakan bunga asli berkualitas tinggi yang diawetkan (preserved flowers) dan disegel rapat dengan resin bening premium agar keindahannya bertahan selamanya."
  }
];


export default function Home() {
  const [, navigate] = useLocation();
  const [chapterProducts, setChapterProducts] = useState<CatalogProduct[]>([]);
  const [isLoadingProducts, setIsLoadingProducts] = useState(true);
  const [activeSlideIndex, setActiveSlideIndex] = useState(0);
  const [activeFaq, setActiveFaq] = useState<number | null>(null);
  const toggleFaq = (index: number) => {
    setActiveFaq(current => current === index ? null : index);
  };
  const [heroConfig, setHeroConfig] = useState<HeroConfig | null>(null);
  const productSliderRef = useRef<HTMLDivElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [dragStartX, setDragStartX] = useState(0);
  const [dragScrollLeft, setDragScrollLeft] = useState(0);
  const [hasMoved, setHasMoved] = useState(false);

  const scrollSlider = (direction: "left" | "right") => {
    if (!productSliderRef.current) return;
    const scrollAmount = 340;
    productSliderRef.current.scrollBy({
      left: direction === "left" ? -scrollAmount : scrollAmount,
      behavior: "smooth",
    });
  };

  const scrollToSlide = (index: number) => {
    const track = productSliderRef.current;
    if (!track) return;
    const target = track.children[index] as HTMLElement | undefined;
    if (!target) return;
    track.scrollTo({
      left: target.offsetLeft - track.offsetLeft,
      behavior: "smooth",
    });
  };

  const handleSliderScroll = () => {
    const track = productSliderRef.current;
    if (!track || track.children.length === 0) return;
    const firstItem = track.children[0] as HTMLElement;
    const itemWidth = firstItem.offsetWidth + 16;
    if (itemWidth <= 0) return;
    const nextIndex = Math.round(track.scrollLeft / itemWidth);
    const clamped = Math.max(0, Math.min(track.children.length - 1, nextIndex));
    setActiveSlideIndex(clamped);
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (!productSliderRef.current) return;
    setIsDragging(true);
    setHasMoved(false);
    setDragStartX(e.pageX - productSliderRef.current.offsetLeft);
    setDragScrollLeft(productSliderRef.current.scrollLeft);
  };

  const handleMouseLeave = () => {
    setIsDragging(false);
    setHasMoved(false);
  };

  const handleMouseUp = () => {
    setIsDragging(false);
    window.setTimeout(() => setHasMoved(false), 0);
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDragging || !productSliderRef.current) return;
    const x = e.pageX - productSliderRef.current.offsetLeft;
    const walk = (x - dragStartX) * 1.5;
    if (Math.abs(walk) > 5) {
      setHasMoved(true);
    }
    productSliderRef.current.scrollLeft = dragScrollLeft - walk;
  };



  useEffect(() => {
    // Tautan lama mengarah ke formulir di beranda (/?product=...#pesan).
    // Teruskan ke halaman pre-order agar bookmark & pesan WhatsApp lama
    // tetap bekerja.
    const url = new URL(window.location.href);
    const legacyProduct = url.searchParams.get("product");
    if (legacyProduct) {
      window.location.replace(
        `${pageUrl("/pre-order")}?product=${encodeURIComponent(legacyProduct)}`
      );
      return;
    }
    if (url.hash === "#pesan" || url.hash === "#kolom-pengisian") {
      window.location.replace(pageUrl("/pre-order"));
    }
  }, []);

  useEffect(() => {
    // Anchor lama "#cara-reservasi" masih dipakai tautan yang sudah tersebar.
    if (window.location.hash !== "#cara-reservasi") return;
    const frame = window.requestAnimationFrame(() => {
      document.getElementById("cara-pre-order")?.scrollIntoView({ behavior: "smooth" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    applyPageMeta({
      title: "A Chapter — Atelier Preserved Flowers & Smart Memory Vault",
      description:
        "Karya seni botani abadi dari kelopak bunga asli, dipadukan dengan Smart-QR Memory Vault seumur hidup untuk menyimpan foto, rekaman suara, video, dan surat personal Anda.",
      path: "/",
    });
  }, []);

  useEffect(() => {
    let active = true;
    fetchCatalogProducts("framed")
      .then(items => {
        if (active) setChapterProducts(items.filter(product => !product.isFallback));
      })
      .catch(() => {
        if (active) setChapterProducts([]);
      })
      .finally(() => {
        if (active) setIsLoadingProducts(false);
      });
    fetchHeroConfig()
      .then(config => {
        if (active && config) setHeroConfig(config);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const nodes = Array.from(document.querySelectorAll<HTMLElement>(".lp-reveal"));
    if (nodes.length === 0) return;

    if (
      typeof IntersectionObserver === "undefined" ||
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    ) {
      nodes.forEach(node => node.classList.add("is-inview"));
      return;
    }

    const observer = new IntersectionObserver(
      entries => {
        entries.forEach(entry => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-inview");
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.14, rootMargin: "0px 0px -40px 0px" }
    );

    nodes.forEach(node => observer.observe(node));
    return () => observer.disconnect();
  }, []);

  const showcaseProducts = chapterProducts;

  const renderProductGrid = (items: CatalogProduct[]) => (
    <div className="product-slider-wrapper">
      <div
        ref={productSliderRef}
        className={`product-slider-track${isDragging ? " is-dragging" : ""}${items.length === 1 ? " is-single-item" : ""}`}
        onScroll={handleSliderScroll}
        onMouseDown={handleMouseDown}
        onMouseLeave={handleMouseLeave}
        onMouseUp={handleMouseUp}
        onMouseMove={handleMouseMove}
      >
        {items.map(product => (
          <div key={product.id} className="product-slider-item">
            <ProductCard
              product={product}
              onClick={() => {
                if (!hasMoved) navigate(`/products/${product.id}`);
              }}
            />
          </div>
        ))}
      </div>
      {items.length > 1 && (
        <div className="lp-slider-dots" role="tablist" aria-label="Indikator geser karya pilihan">
          {items.map((item, idx) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={activeSlideIndex === idx}
              aria-label={`Lihat karya ${idx + 1}: ${item.nama_produk}`}
              className={`lp-slider-dot${activeSlideIndex === idx ? " is-active" : ""}`}
              onClick={() => scrollToSlide(idx)}
            />
          ))}
        </div>
      )}
    </div>
  );

  const renderProductSkeletons = () => (
    <div className="product-slider-wrapper" aria-busy="true" aria-label="Memuat karya pilihan">
      <div className="product-slider-track">
        {[0, 1, 2, 3].map(idx => (
          <div key={idx} className="product-slider-item">
            <div className="lp-product-skeleton">
              <div className="lp-skeleton-img" />
              <div className="lp-skeleton-line lp-skeleton-line--title" />
              <div className="lp-skeleton-line lp-skeleton-line--price" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );


  const heroBgUrl = heroConfig?.bgImageUrl?.trim() || "/landing/hero-flowers.webp";
  const heroCtaText =
    heroConfig?.ctaText?.trim() && heroConfig.ctaText.trim() !== "EXPLORE ALL CHAPTERS ↓"
      ? heroConfig.ctaText.trim()
      : "Pilih Karya";
  const heroCtaLink =
    heroConfig?.ctaLink?.trim() && heroConfig.ctaLink.trim() !== "#chapters"
      ? heroConfig.ctaLink.trim()
      : "/shop";
  const isInternalHeroCta = heroCtaLink.startsWith("/") && !heroCtaLink.startsWith("//");
  const hasCustomHeadline = Boolean(
    heroConfig?.headline?.trim() &&
    heroConfig.headline.trim() !== "Every flower holds a moment,\nevery life deserves an eternal chapter."
  );

  return (
    <div className="lp-celebration-root">
      <SiteHeader variant="overlay" />

      <div className="landing-v2">
        {/* ── HERO ── */}
        <section className="lp-hero" id="hero">
          <div
            className="lp-hero-bg"
            style={{ backgroundImage: `url('${heroBgUrl}')` }}
            aria-hidden="true"
          />
          <div className="lp-hero-veil" aria-hidden="true" />
          <div className="lp-hero-particles" aria-hidden="true">
            {Array.from({ length: 14 }, (_, idx) => (
              <span key={idx} className={`lp-firefly f${idx + 1}`}>
                <span className="lp-firefly-core" />
              </span>
            ))}
          </div>
          <div className="lp-hero-inner">
            {hasCustomHeadline && heroConfig ? (
              <>
                {heroConfig.eyebrow && <span className="lp-hero-kicker">{heroConfig.eyebrow}</span>}
                <h1 className="lp-hero-title lp-hero-title-text">{heroConfig.headline}</h1>
              </>
            ) : (
              <>
                <span className="lp-hero-kicker lp-mobile-only">
                  PRESERVED FLOWERS · SMART QR VAULT
                </span>
                <h1 className="lp-hero-title" aria-label="Where Every Flower Tells Your Chapter">
                  <img
                    src="/landing/hero-title-lockup.webp"
                    alt="Where Every Flower Tells Your Chapter"
                    className="lp-hero-title-image lp-desktop-only"
                    width="2829"
                    height="535"
                    loading="eager"
                    decoding="async"
                  />
                  <span className="lp-hero-title-mobile lp-mobile-only" aria-hidden="true">
                    <span className="lp-hero-m-line">Where Every Flower</span>
                    <span className="lp-hero-m-script">Tells Your Chapter</span>
                  </span>
                </h1>
              </>
            )}
            <div className="lp-hero-actions">
              {isInternalHeroCta ? (
                <Link href={heroCtaLink} className="lp-btn lp-btn--wine lp-hero-cta">
                  {heroCtaText}
                </Link>
              ) : (
                <a href={heroCtaLink} className="lp-btn lp-btn--wine lp-hero-cta">
                  {heroCtaText}
                </a>
              )}
              <a href="#vault" className="lp-btn lp-btn--ghost-hero lp-mobile-only">
                Coba Demo Vault ↓
              </a>
            </div>
          </div>
          <a className="lp-hero-scroll lp-desktop-only" href="#art-of-preserving" aria-label="Gulir ke bawah">
            ⌄
          </a>
        </section>

        <main className="lp-main">
          {/* ── INTRO / THE ART OF PRESERVING MEMORIES ── */}
          <section className="lp-intro" id="art-of-preserving">
            <div className="lp-intro-copy lp-reveal">
              <span className="lp-eyebrow">THE ART OF PRESERVING MEMORIES</span>
              <h2 className="lp-intro-title">Some memories are too precious to let wilt.</h2>
              <p>
                Di A Chapter, kami memadukan keindahan kelopak bunga asli yang diawetkan dengan
                teknologi Smart-QR Code di dalam setiap karya resin.
              </p>
              <p className="lp-intro-p-secondary">
                Setiap kali Anda memindai kodenya, video, foto, surat, atau lagu dari babak terbaik
                hidup akan hidup kembali di genggaman Anda.
              </p>

              {/* Highlight ringkas khusus mobile menggantikan gambar kolase dekoratif */}
              <ul className="lp-intro-highlights lp-mobile-only" aria-label="Keunggulan karya A Chapter">
                <li>
                  <span className="lp-intro-hl-icon" aria-hidden="true">
                    <Flower2 size={16} />
                  </span>
                  <span>
                    <strong>Bunga Asli Abadi</strong>
                    <small>Preserved flowers dalam resin bening</small>
                  </span>
                </li>
                <li>
                  <span className="lp-intro-hl-icon" aria-hidden="true">
                    <QrCode size={16} />
                  </span>
                  <span>
                    <strong>Smart-QR Seumur Hidup</strong>
                    <small>Simpan foto, surat, audio &amp; video privat</small>
                  </span>
                </li>
                <li>
                  <span className="lp-intro-hl-icon" aria-hidden="true">
                    <Sparkles size={16} />
                  </span>
                  <span>
                    <strong>Bespoke Atelier</strong>
                    <small>Kustom nuansa warna &amp; monogram</small>
                  </span>
                </li>
              </ul>

              <a href="#chapters" className="lp-btn lp-btn--outline">
                Jelajahi Koleksi
              </a>
            </div>
            <div className="lp-intro-art lp-reveal lp-desktop-only" aria-hidden="true">
              <img src="/landing/intro-collage.webp" alt="" loading="lazy" />
            </div>
          </section>

          {/* ── PRODUK ── */}
          <section className="lp-products lp-reveal" id="chapters">
            <div className="lp-band">
              <span className="lp-band-line" aria-hidden="true" />
              <h2 className="lp-band-title">Karya Pilihan</h2>
              <span className="lp-band-line" aria-hidden="true" />
            </div>

            <div className="lp-products-body">
              {isLoadingProducts ? (
                renderProductSkeletons()
              ) : showcaseProducts.length > 0 ? (
                renderProductGrid(showcaseProducts)
              ) : (
                <p className="lp-products-empty">
                  Belum ada karya di katalog. Koleksi baru sedang disiapkan.
                </p>
              )}
              <div className="lp-products-actions">
                {showcaseProducts.length > 1 && (
                  <div className="slider-nav-btns lp-desktop-only" aria-label="Navigasi geser produk">
                    <button
                      type="button"
                      className="slider-nav-btn prev"
                      onClick={() => scrollSlider("left")}
                      aria-label="Geser produk ke kiri"
                      title="Geser ke kiri"
                    >
                      ←
                    </button>
                    <button
                      type="button"
                      className="slider-nav-btn next"
                      onClick={() => scrollSlider("right")}
                      aria-label="Geser produk ke kanan"
                      title="Geser ke kanan"
                    >
                      →
                    </button>
                  </div>
                )}
                <Link href="/shop" className="lp-btn lp-btn--outline">
                  Lihat Detail Katalog →
                </Link>
              </div>
            </div>
          </section>

          {/* ── CARA PRE-ORDER ── */}
          <section className="lp-reserve lp-reveal" id="cara-pre-order">
            <div className="lp-reserve-inner">
              <header className="lp-reserve-head">
                <span className="lp-eyebrow">BESPOKE PRE-ORDER</span>
                <h2 className="lp-script">Dari karya pilihan hingga ke rumah Anda.</h2>
                <p className="lp-desktop-only">
                  Pilih karya dan atur warnanya, lalu isi data pemesan di halaman
                  pre-order. Atelier akan mengonfirmasi ketersediaan, ongkos kirim, dan
                  pembayaran DP 50% secara manual melalui WhatsApp.
                </p>
              </header>

              <ol className="lp-reserve-steps">
                <li>
                  <span className="lp-reserve-num">01</span>
                  <div className="lp-reserve-content">
                    <h3>Pilih &amp; atur karya</h3>
                    <p>Buka halaman karya, pilih nuansa warna, jumlah, dan inisial monogram.</p>
                    <Link href="/shop" className="lp-reserve-link">Jelajahi koleksi →</Link>
                  </div>
                </li>
                <li>
                  <span className="lp-reserve-num">02</span>
                  <div className="lp-reserve-content">
                    <h3>Klik pre-order &amp; isi data</h3>
                    <p>Lengkapi nama, WhatsApp, dan data pengiriman opsional di halaman pre-order.</p>
                    <Link href="/pre-order" className="lp-reserve-link">Buka pre-order →</Link>
                  </div>
                </li>
                <li>
                  <span className="lp-reserve-num">03</span>
                  <div className="lp-reserve-content">
                    <h3>Konfirmasi &amp; DP manual</h3>
                    <p>Concierge menghubungi Anda via WhatsApp untuk konfirmasi dan instruksi DP 50%.</p>
                  </div>
                </li>
              </ol>
            </div>
          </section>

          {/* ── PRATINJAU MEMORY VAULT ── */}
          <VaultShowcase />

          {/* ── FAQ ── */}
          <section className="lp-faq lp-reveal" id="faq" aria-label="Pertanyaan Umum Atelier">
            <div className="lp-faq-inner">
              <div className="lp-faq-head">
                <span className="lp-eyebrow">FREQUENTLY ASKED QUESTIONS</span>
                <h2 className="lp-script">A letter for every question</h2>
                <p className="lp-desktop-only">
                  Setiap detail kecil kami jaga seperti surat berharga. Temukan jawaban atas
                  pertanyaan yang paling sering kami terima.
                </p>
              </div>

              <div className="lp-faq-letters" role="region" aria-label="FAQ Accordion">
                {faqItems.map((item, index) => {
                  const isOpen = activeFaq === index;
                  return (
                    <div className={`faq-item lp-faq-item${isOpen ? " open" : ""}`} key={index}>
                      <button
                        type="button"
                        className="faq-question-btn"
                        aria-expanded={isOpen}
                        aria-controls={`faq-answer-${index}`}
                        id={`faq-btn-${index}`}
                        onClick={() => toggleFaq(index)}
                      >
                        <span className="faq-question-text">{item.q}</span>
                        <span className="faq-toggle-icon" aria-hidden="true">+</span>
                      </button>
                      <div
                        id={`faq-answer-${index}`}
                        role="region"
                        aria-labelledby={`faq-btn-${index}`}
                        className="faq-answer-panel"
                        aria-hidden={!isOpen}
                      >
                        <div className="faq-answer-inner">
                          <p className="faq-answer-text">{item.a}</p>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        </main>

        <SiteFooter />
        <OrderStickyBar products={chapterProducts} />
      </div>
    </div>
  );
}
