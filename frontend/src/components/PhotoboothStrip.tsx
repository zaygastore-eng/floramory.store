import { useMemo, useState, type CSSProperties } from "react";
import {
  getPhotoboothFilterCss,
  normalizePhotoboothConfig,
  PHOTOBOOTH_LAYOUTS,
  resolvePhotoboothSurface,
  type PhotoboothStickerPackId,
  type PhotoboothTheme,
  type VaultPhotoboothConfig,
} from "@/lib/vaultDesign";

export interface PhotoboothStripProps {
  photos: string[];
  theme: PhotoboothTheme;
  config?: Partial<VaultPhotoboothConfig> | Record<string, unknown>;
  /** "preview" shows empty numbered placeholders up to layout slots; "display" shows uploaded photos cleanly */
  mode?: "preview" | "display";
  /** Optional click handler per photo index (e.g. lightbox in recipient view or retake in setup) */
  onPhotoClick?: (index: number) => void;
  /** Enables subtle interactive 3D card tilt on pointer move */
  enableTilt?: boolean;
  /** Adds reveal animation class used in VaultStoryExperience */
  revealed?: boolean;
  compact?: boolean;
  className?: string;
}

const STICKER_CORNERS: Record<PhotoboothStickerPackId, readonly [string, string, string, string] | null> = {
  none: null,
  "coquette-bows": ["🎀", "🤍", "🎀", "✦"],
  "starry-sparkle": ["✨", "✦", "⭐", "✨"],
  "botanical-flora": ["🌸", "🌿", "🌷", "✿"],
  "birthday-party": ["🎂", "🎉", "🕯️", "✨"],
  "sweet-hearts": ["💗", "💕", "🤍", "💖"],
  "graduation-cap": ["🎓", "✨", "📜", "⭐"],
};

export default function PhotoboothStrip({
  photos,
  theme,
  config: rawConfig,
  mode = "display",
  onPhotoClick,
  enableTilt = false,
  revealed = true,
  compact = false,
  className = "",
}: PhotoboothStripProps) {
  const config = useMemo(() => normalizePhotoboothConfig(rawConfig), [rawConfig]);
  const surface = useMemo(() => resolvePhotoboothSurface(theme, config), [theme, config]);
  const filterCss = useMemo(() => getPhotoboothFilterCss(config.filter), [config.filter]);

  const layoutMeta = useMemo(
    () => PHOTOBOOTH_LAYOUTS.find((l) => l.id === config.layout) || PHOTOBOOTH_LAYOUTS[1],
    [config.layout]
  );

  const [tilt, setTilt] = useState<{ rx: number; ry: number }>({ rx: 0, ry: 0 });
  const [logoFallback, setLogoFallback] = useState(false);

  const slots = useMemo(() => {
    const clean = photos.filter(Boolean);
    if (mode === "preview") {
      return Array.from({ length: layoutMeta.slots }, (_, index) => photos[index] || "");
    }
    const visible = clean.slice(0, layoutMeta.slots);
    return visible.length > 0 ? visible : [""];
  }, [photos, mode, layoutMeta.slots]);

  const stickerGlyphs = STICKER_CORNERS[config.stickerPack];
  const footerText = config.footerText.trim() || "MEMORY KEEPSAKE · 2026";

  const cardStyle: CSSProperties = {
    backgroundColor: surface.bg,
    borderColor: surface.border,
    color: surface.text,
    ...(surface.backgroundImage ? { backgroundImage: surface.backgroundImage } : {}),
    ...(config.pattern === "gingham-blush" || config.pattern === "gingham-sky"
      ? { backgroundSize: "20px 20px" }
      : config.pattern === "polka-cream"
        ? { backgroundSize: "18px 18px" }
        : {}),
    ...(enableTilt
      ? {
          transform: `perspective(900px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
        }
      : {}),
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!enableTilt || e.pointerType === "touch") return;
    if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left) / Math.max(1, rect.width) - 0.5;
    const py = (e.clientY - rect.top) / Math.max(1, rect.height) - 0.5;
    setTilt({ rx: Number((-py * 7).toFixed(2)), ry: Number((px * 8).toFixed(2)) });
  };

  const resetTilt = () => {
    if (enableTilt) setTilt({ rx: 0, ry: 0 });
  };

  return (
    <div
      className={`pb-strip-card${compact ? " is-compact" : ""}${revealed ? " is-revealed" : ""}${
        enableTilt ? " has-tilt" : ""
      } ${className}`.trim()}
      data-layout={config.layout}
      data-pattern={config.pattern}
      data-dark={surface.isDark ? "true" : "false"}
      style={cardStyle}
      onPointerMove={handlePointerMove}
      onPointerLeave={resetTilt}
    >
      {/* Film sprocket strips when retro film pattern is active */}
      {config.pattern === "film-analog" && (
        <>
          <span className="pb-film-sprockets is-left" aria-hidden="true" />
          <span className="pb-film-sprockets is-right" aria-hidden="true" />
        </>
      )}

      {/* Lace inner frame border when lace pattern is active */}
      {config.pattern === "lace-atelier" && <span className="pb-lace-inner" aria-hidden="true" />}

      {/* Curated corner stickers (safe outer margins, mobile-proof) */}
      {stickerGlyphs && (
        <div className="pb-stickers-layer" aria-hidden="true">
          <span className="pb-sticker s-tl">{stickerGlyphs[0]}</span>
          <span className="pb-sticker s-tr">{stickerGlyphs[1]}</span>
          <span className="pb-sticker s-bl">{stickerGlyphs[2]}</span>
          <span className="pb-sticker s-br">{stickerGlyphs[3]}</span>
        </div>
      )}

      {/* TOP BORDER: A Chapter Logo ONLY */}
      <div className="pb-strip-head">
        {!logoFallback ? (
          <img
            src={surface.logoSrc}
            alt="A Chapter"
            className="pb-strip-logo"
            onError={() => setLogoFallback(true)}
          />
        ) : (
          <span className="pb-strip-logo-fallback">A CHAPTER</span>
        )}
      </div>

      {/* PHOTO CELLS */}
      <div className="pb-strip-grid" data-layout={config.layout} data-count={slots.length}>
        {slots.map((photo, index) => {
          const isInteractive = Boolean(onPhotoClick && photo);
          const content = (
            <>
              {photo ? (
                <img
                  src={photo}
                  alt={`Kenangan ${index + 1}`}
                  loading={index === 0 ? "eager" : "lazy"}
                  style={filterCss !== "none" ? { filter: filterCss } : undefined}
                />
              ) : (
                <span className="pb-strip-empty">0{index + 1}</span>
              )}
              <span className="pb-strip-num" aria-hidden="true">
                0{index + 1}
              </span>
            </>
          );

          if (isInteractive) {
            return (
              <button
                key={`${photo}-${index}`}
                type="button"
                className="pb-strip-cell is-clickable"
                style={{ animationDelay: `${index * 120}ms` }}
                onClick={() => onPhotoClick?.(index)}
                aria-label={`Lihat foto kenangan ${index + 1}`}
              >
                {content}
              </button>
            );
          }

          return (
            <div
              key={`${photo || "empty"}-${index}`}
              className="pb-strip-cell"
              style={{ animationDelay: `${index * 120}ms` }}
            >
              {content}
            </div>
          );
        })}
      </div>

      {/* BOTTOM BORDER: Personal Footer Text ONLY */}
      <div className="pb-strip-foot">
        <span className="pb-strip-footer-text">{footerText}</span>
      </div>
    </div>
  );
}
