import { useRef, useState } from "react";
import { Link } from "wouter";
import {
  Camera,
  Check,
  Disc3,
  Film,
  Mail,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import VaultStoryExperience, {
  type VaultStoryHandle,
  type VaultStorySectionId,
  type VaultStorySkin,
} from "@/components/VaultStoryExperience";
import { homeContent } from "@/content/homeContent";
import {
  DEFAULT_LETTER_STYLE,
  DEFAULT_PHOTOBOOTH_CONFIG,
  PHOTOBOOTH_FILTERS,
  PHOTOBOOTH_LAYOUTS,
  PHOTOBOOTH_PATTERNS,
  PHOTOBOOTH_STICKER_PACKS,
  PHOTOBOOTH_THEMES,
  type PhotoboothFilterId,
  type PhotoboothFramePatternId,
  type PhotoboothLayoutId,
  type PhotoboothStickerPackId,
  type PhotoboothThemeId,
} from "@/lib/vaultDesign";

const DEMO_PHOTOS = [
  "/landing/polaroid-1.webp",
  "/landing/polaroid-2.webp",
  "/landing/polaroid-3.webp",
  "/landing/polaroid-4.webp",
];

const DEMO_LETTER_TEXT =
  "Waktu mungkin terus berjalan, namun kenangan yang kita ukir bersama takkan pernah layu.\n\nSeperti kelopak bunga yang diawetkan abadi di studio A Chapter, doa dan rasa terima kasihku akan selalu menyertai setiap langkahmu.\n\nSimpanlah pesan ini baik-baik—momen kita akan selalu mekar di sini.";

const DEMO_SKINS: ReadonlyArray<{
  id: VaultStorySkin;
  label: string;
  mood: string;
  dot: string;
  accent: string;
}> = [
  { id: "atelier", label: "Klasik Ivory", mood: "Hangat, tenang & editorial", dot: "#F5EDE1", accent: "#6B1F2A" },
  { id: "romance", label: "Romance Blush", mood: "Lembut bernuansa kelopak mawar", dot: "#F6DDE1", accent: "#9E3B52" },
  { id: "crayon", label: "Crayon Party", mood: "Ceria & penuh warna perayaan", dot: "#FFC670", accent: "#D97724" },
  { id: "noir", label: "Noir Atelier", mood: "Elegan gelap dengan aksen emas", dot: "#1E1514", accent: "#C5A880" },
];

type ConfigTabId = "suasana" | "bingkai" | "gaya";

const CONFIG_TABS: ReadonlyArray<{ id: ConfigTabId; label: string }> = [
  { id: "suasana", label: "Suasana" },
  { id: "bingkai", label: "Bingkai" },
  { id: "gaya", label: "Gaya Foto" },
];

const JUMP_ITEMS: ReadonlyArray<{
  id: "opening" | VaultStorySectionId;
  label: string;
  icon: typeof Sparkles;
}> = [
  { id: "opening", label: "Pembuka", icon: RotateCcw },
  { id: "letter", label: "Surat", icon: Mail },
  { id: "photos", label: "Foto", icon: Camera },
  { id: "video", label: "Video", icon: Film },
];

const THEME_OVERRIDES: Partial<Record<PhotoboothThemeId, { bg: string; border: string }>> = {
  crimson: { bg: "#9E1B32", border: "#B82942" },
};

export default function VaultShowcase() {
  const [selectedThemeId, setSelectedThemeId] = useState<PhotoboothThemeId>("periwinkle");
  const [selectedLayout, setSelectedLayout] = useState<PhotoboothLayoutId>("strip-1x4");
  const [selectedPattern, setSelectedPattern] = useState<PhotoboothFramePatternId>("solid");
  const [selectedFilter, setSelectedFilter] = useState<PhotoboothFilterId>("original");
  const [selectedStickerPack, setSelectedStickerPack] = useState<PhotoboothStickerPackId>("none");
  const [selectedSkin, setSelectedSkin] = useState<VaultStorySkin>("atelier");
  const [activeConfigTab, setActiveConfigTab] = useState<ConfigTabId>("suasana");
  const [demoStage, setDemoStage] = useState<"opening" | "story">("opening");
  const [activeJump, setActiveJump] = useState<"opening" | VaultStorySectionId>("opening");

  const phoneScrollRef = useRef<HTMLDivElement | null>(null);
  const storyRef = useRef<VaultStoryHandle | null>(null);

  const activeThemeBase =
    PHOTOBOOTH_THEMES.find((t) => t.id === selectedThemeId) || PHOTOBOOTH_THEMES[0];
  const themeOverride = THEME_OVERRIDES[activeThemeBase.id];
  const activeTheme = {
    ...activeThemeBase,
    bg: themeOverride?.bg || activeThemeBase.bg,
    border: themeOverride?.border || activeThemeBase.border,
  };
  const activeSkinMeta = DEMO_SKINS.find((s) => s.id === selectedSkin) || DEMO_SKINS[0];
  const activeLayoutMeta =
    PHOTOBOOTH_LAYOUTS.find((l) => l.id === selectedLayout) || PHOTOBOOTH_LAYOUTS[0];
  const activePatternMeta =
    PHOTOBOOTH_PATTERNS.find((p) => p.id === selectedPattern) || PHOTOBOOTH_PATTERNS[0];
  const activeFilterMeta =
    PHOTOBOOTH_FILTERS.find((f) => f.id === selectedFilter) || PHOTOBOOTH_FILTERS[0];
  const activeStickerMeta =
    PHOTOBOOTH_STICKER_PACKS.find((s) => s.id === selectedStickerPack) || PHOTOBOOTH_STICKER_PACKS[0];

  const audioTab = homeContent.smartVault.mediaTabs.find((t) => t.kind === "voice-record");
  const videoTab = homeContent.smartVault.mediaTabs.find((t) => t.kind === "video");

  const handleJump = (target: "opening" | VaultStorySectionId) => {
    setActiveJump(target);
    storyRef.current?.jumpTo(target);
  };

  return (
    <section className="vs-section" id="vault" aria-label="Pratinjau Interaktif Smart QR Memory Vault">
      <div className="vs-container">
        <header className="vs-header">
          <span className="vs-eyebrow">SMART QR MEMORY VAULT</span>
          <h2 className="vs-title">Kenangan, Siap Dibuka Kembali</h2>
          <p className="vs-subtitle vs-desktop-only">
            Coba langsung momen penerima saat memindai kode QR: ketuk pembuka untuk memutar suara latar,
            lihat amplop surat terbuka dengan tulisan bergerak, lalu saksikan foto kenangan hadir otomatis.
          </p>
          <p className="vs-subtitle vs-mobile-only">
            Pilih suasana, lalu ketuk kartu di bawah untuk merasakan momen saat kode QR dipindai.
          </p>
        </header>

        <div className="vs-stage vs-concept-stage">
          {/* ── KHUSUS MOBILE: Pilihan cepat 4 suasana langsung di atas preview ── */}
          <div className="vs-mobile-skin-bar vs-mobile-only" role="radiogroup" aria-label="Pilih suasana tampilan vault">
            {DEMO_SKINS.map((skin) => {
              const active = selectedSkin === skin.id;
              return (
                <button
                  key={skin.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  className={`vs-mobile-skin-chip${active ? " is-active" : ""}`}
                  onClick={() => setSelectedSkin(skin.id)}
                >
                  <span
                    className="vs-mobile-skin-dot"
                    style={{
                      backgroundColor: skin.dot,
                      boxShadow: `inset 0 0 0 1.5px ${skin.accent}55`,
                    }}
                    aria-hidden="true"
                  />
                  <span>{skin.label}</span>
                </button>
              );
            })}
          </div>

          <div className="vs-concept-grid">
            {/* ── KIRI: ATELIER CONFIGURATOR 3 TAB (DESKTOP ONLY) ── */}
            <div className="vs-concept-info vs-desktop-only">
              <div className="vs-concept-head">
                <span className="vs-panel-kicker">SIMULASI INTERAKTIF · ALUR ROMANTIS</span>
                <h3 className="vs-panel-heading">Surat Terbuka, Foto Menyusul</h3>
                <p className="vs-panel-desc">
                  Ketuk pembuka di layar ponsel untuk merasakan alur lengkap: musik latar mengalun,
                  amplop surat terbuka perlahan, lalu photobooth kenangan hadir otomatis.
                </p>
              </div>

              {/* Ringkasan Pilihan Aktif */}
              <div className="vs-active-summary" aria-label="Ringkasan kustomisasi aktif">
                <span className="vs-summary-dot" style={{ backgroundColor: activeSkinMeta.dot }} aria-hidden="true" />
                <span className="vs-summary-text">
                  {activeSkinMeta.label} · {activeLayoutMeta.label} ·{" "}
                  {selectedPattern === "solid" || selectedPattern === "lace-atelier"
                    ? activeTheme.name
                    : activePatternMeta.label}
                  {selectedFilter !== "original" ? ` · ${activeFilterMeta.label}` : ""}
                  {selectedStickerPack !== "none" ? ` · ${activeStickerMeta.label}` : ""}
                </span>
              </div>

              {/* 3-Tab Segmented Navigation */}
              <div className="vs-config-tabs" role="tablist" aria-label="Kategori kustomisasi Memory Vault">
                {CONFIG_TABS.map((tab) => {
                  const isActive = activeConfigTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      className={`vs-config-tab${isActive ? " is-active" : ""}`}
                      onClick={() => setActiveConfigTab(tab.id)}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {/* Panel Konten per Tab */}
              <div className="vs-config-panel" role="tabpanel">
                {activeConfigTab === "suasana" && (
                  <div className="vs-control-block">
                    <span className="vs-control-label">Suasana Tampilan Vault</span>
                    <div className="vs-skin-grid" role="radiogroup" aria-label="Suasana tampilan vault">
                      {DEMO_SKINS.map((skin) => {
                        const active = selectedSkin === skin.id;
                        return (
                          <button
                            key={skin.id}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            className={`vs-skin-card${active ? " is-active" : ""}`}
                            onClick={() => setSelectedSkin(skin.id)}
                          >
                            <span
                              className="vs-skin-card-swatch"
                              style={{
                                backgroundColor: skin.dot,
                                boxShadow: `inset 0 0 0 2px ${skin.accent}33`,
                              }}
                              aria-hidden="true"
                            >
                              {active && (
                                <Check
                                  size={12}
                                  strokeWidth={2.8}
                                  color={skin.id === "noir" ? "#FAF3E8" : "#531B21"}
                                />
                              )}
                            </span>
                            <span className="vs-skin-card-copy">
                              <strong>{skin.label}</strong>
                              <small>{skin.mood}</small>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {activeConfigTab === "bingkai" && (
                  <div className="vs-config-stack">
                    {/* Layout Strip */}
                    <div className="vs-control-block">
                      <span className="vs-control-label">Layout Strip Photobooth</span>
                      <div className="vs-chip-row" role="radiogroup" aria-label="Pilih layout strip demo">
                        {PHOTOBOOTH_LAYOUTS.map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            role="radio"
                            aria-checked={selectedLayout === opt.id}
                            className={`vs-chip-btn${selectedLayout === opt.id ? " is-active" : ""}`}
                            onClick={() => {
                              setSelectedLayout(opt.id);
                              if (demoStage === "opening") {
                                handleJump("photos");
                              }
                            }}
                          >
                            <span>{opt.label}</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* 7 Warna Bingkai */}
                    <div className="vs-control-block">
                      <span className="vs-control-label">
                        Warna Bingkai · <strong>{activeTheme.name}</strong>
                      </span>
                      <div className="vs-swatches" role="radiogroup" aria-label="Pilihan warna bingkai">
                        {PHOTOBOOTH_THEMES.map((theme) => {
                          const isSelected =
                            selectedThemeId === theme.id &&
                            (selectedPattern === "solid" || selectedPattern === "lace-atelier");
                          const swatchBg = THEME_OVERRIDES[theme.id]?.bg || theme.bg;
                          return (
                            <button
                              key={theme.id}
                              type="button"
                              role="radio"
                              aria-checked={isSelected}
                              aria-label={theme.name}
                              title={theme.name}
                              className={`vs-swatch-btn${isSelected ? " is-active" : ""}`}
                              style={{
                                backgroundColor: swatchBg,
                                borderColor: theme.border,
                                color: theme.text,
                              }}
                              onClick={() => {
                                setSelectedThemeId(theme.id);
                                setSelectedPattern((prev) =>
                                  prev === "lace-atelier" ? "lace-atelier" : "solid"
                                );
                                if (demoStage === "opening") {
                                  handleJump("photos");
                                }
                              }}
                            >
                              {isSelected && <Check size={15} strokeWidth={2.5} aria-hidden="true" />}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Motif Frame */}
                    <div className="vs-control-block">
                      <span className="vs-control-label">Motif Frame</span>
                      <div className="vs-chip-row" role="radiogroup" aria-label="Pilih motif frame demo">
                        {PHOTOBOOTH_PATTERNS.map((pattern) => (
                          <button
                            key={pattern.id}
                            type="button"
                            role="radio"
                            aria-checked={selectedPattern === pattern.id}
                            className={`vs-chip-btn${selectedPattern === pattern.id ? " is-active" : ""}`}
                            onClick={() => {
                              setSelectedPattern(pattern.id);
                              if (demoStage === "opening") {
                                handleJump("photos");
                              }
                            }}
                          >
                            <span>{pattern.label}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {activeConfigTab === "gaya" && (
                  <div className="vs-config-stack">
                    {/* Filter Foto */}
                    <div className="vs-control-block">
                      <span className="vs-control-label">Filter Warna Foto</span>
                      <div className="vs-chip-row" role="radiogroup" aria-label="Pilih filter foto demo">
                        {PHOTOBOOTH_FILTERS.map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            role="radio"
                            aria-checked={selectedFilter === f.id}
                            className={`vs-chip-btn${selectedFilter === f.id ? " is-active" : ""}`}
                            onClick={() => {
                              setSelectedFilter(f.id);
                              if (demoStage === "opening") {
                                handleJump("photos");
                              }
                            }}
                          >
                            <span>{f.label}</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Paket Stiker (tipografi bersih tanpa emoji warna-warni) */}
                    <div className="vs-control-block">
                      <span className="vs-control-label">Aksen Stiker Bingkai</span>
                      <div className="vs-chip-row" role="radiogroup" aria-label="Pilih stiker demo">
                        {PHOTOBOOTH_STICKER_PACKS.map((pack) => (
                          <button
                            key={pack.id}
                            type="button"
                            role="radio"
                            aria-checked={selectedStickerPack === pack.id}
                            className={`vs-chip-btn${selectedStickerPack === pack.id ? " is-active" : ""}`}
                            onClick={() => {
                              setSelectedStickerPack(pack.id);
                              if (demoStage === "opening") {
                                handleJump("photos");
                              }
                            }}
                          >
                            <span>{pack.label}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Ringkasan Fitur Minimalis */}
              <div className="vs-perks-strip" aria-label="Sorotan pengalaman Memory Vault">
                <span className="vs-perk-pill">
                  <Disc3 size={13} aria-hidden="true" />
                  <span>Musik latar kaset mini</span>
                </span>
                <span className="vs-perk-pill">
                  <Mail size={13} aria-hidden="true" />
                  <span>Amplop &amp; foto otomatis</span>
                </span>
                <span className="vs-perk-pill">
                  <Film size={13} aria-hidden="true" />
                  <span>Video putar manual</span>
                </span>
              </div>
            </div>

            {/* ── KANAN: PANGGUNG MOCKUP PONSEL (DESKTOP) / PREVIEW KARTU BERSIH (MOBILE) ── */}
            <div className="vs-phone-stage">
              <div className="vs-phone-pedestal">
                <div className="vs-phone-frame" aria-label="Simulasi tampilan penerima QR Vault">
                  <div className="vs-phone-top-bezel vs-desktop-only">
                    <span className="vs-phone-notch" aria-hidden="true" />
                  </div>
                  <div ref={phoneScrollRef} className="vs-phone-screen">
                    <VaultStoryExperience
                      ref={storyRef}
                      mode="demo"
                      recipient="Nadia"
                      sender="Raka"
                      eyebrow="SEBUAH HARI ISTIMEWA"
                      title="Selamat ulang tahun, Nadia"
                      subtitle="Disiapkan khusus bersama karya botani A Chapter."
                      skin={selectedSkin}
                      hookId={selectedSkin === "atelier" ? null : "cake"}
                      audioMedia={{
                        type: "direct_audio",
                        embedUrl: null,
                        isAudio: true,
                        isVideo: false,
                        url: audioTab?.audioSrc || "/see-you-again.mp3",
                      }}
                      audioSrcResolved={audioTab?.audioSrc || "/see-you-again.mp3"}
                      audioDuration={131}
                      audioQuote="Suara yang terekam hari ini akan menjadi pelukan hangat di tahun-tahun mendatang."
                      letterBody={DEMO_LETTER_TEXT}
                      letterStyle={{
                        ...DEFAULT_LETTER_STYLE,
                        font: "cormorant",
                        size: "sm",
                        align: "center",
                      }}
                      hasCustomLetter={false}
                      photos={DEMO_PHOTOS}
                      photoboothTheme={activeTheme}
                      photoboothConfig={{
                        ...DEFAULT_PHOTOBOOTH_CONFIG,
                        layout: selectedLayout,
                        pattern: selectedPattern,
                        filter: selectedFilter,
                        stickerPack: selectedStickerPack,
                        footerText: "Nadia & Raka · Surabaya 2026",
                      }}
                      videoMedia={{
                        type: "direct_video",
                        embedUrl: null,
                        isAudio: false,
                        isVideo: true,
                        url: "/landing/a-chapter-demo.mp4",
                      }}
                      demoVideoPoster={videoTab?.posterUrl || "/landing/polaroid-3.webp"}
                      initialStage="opening"
                      scrollContainerRef={phoneScrollRef}
                      onStageChange={(next) => {
                        setDemoStage(next);
                        setActiveJump(next === "opening" ? "opening" : "letter");
                      }}
                    />
                  </div>
                </div>

                {/* Segmented Bar Lompat Bagian Demo tepat di bawah HP */}
                <div className="vs-preview-dock" role="group" aria-label="Lompat langsung ke bagian demo">
                  {JUMP_ITEMS.map((item) => {
                    const Icon = item.icon;
                    const isActive = activeJump === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        className={`vs-preview-dock-btn${isActive ? " is-active" : ""}`}
                        onClick={() => handleJump(item.id)}
                      >
                        <Icon size={13} aria-hidden="true" />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>

                <p className="vs-phone-caption vs-desktop-only">
                  Ketuk &ldquo;Buka Surat Kenangan&rdquo; di layar untuk melihat alur otomatis
                </p>
              </div>
            </div>
          </div>

          <div className="vs-panel-cta">
            <p className="vs-panel-cta-note">
              Semua fitur di atas sudah termasuk di setiap karya A Chapter tanpa biaya langganan.
            </p>
            <div className="vs-panel-cta-btns">
              <Link className="lp-btn lp-btn--wine" href="/pre-order">
                Pesan Memory Vault Ini →
              </Link>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
