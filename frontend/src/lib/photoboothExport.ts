import {
  getPhotoboothFilterCss,
  normalizePhotoboothConfig,
  PHOTOBOOTH_LAYOUTS,
  resolvePhotoboothSurface,
  type PhotoboothStickerPackId,
  type PhotoboothTheme,
  type VaultPhotoboothConfig,
} from "@/lib/vaultDesign";

function loadImage(src: string, crossOrigin = true): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (crossOrigin && /^https?:/i.test(src)) {
      img.crossOrigin = "anonymous";
    }
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Gagal memuat gambar: ${src}`));
    img.src = src;
  });
}

async function loadImageSafe(src: string): Promise<HTMLImageElement> {
  try {
    return await loadImage(src, true);
  } catch {
    // Coba fetch sebagai blob agar Canvas tidak terkena taint CORS jika server mendukung fetch.
    const res = await fetch(src);
    if (!res.ok) throw new Error("Gagal mengambil gambar untuk ekspor.");
    const blob = await res.blob();
    const objUrl = URL.createObjectURL(blob);
    try {
      return await loadImage(objUrl, false);
    } finally {
      URL.revokeObjectURL(objUrl);
    }
  }
}

function drawImageCover(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  dx: number,
  dy: number,
  dWidth: number,
  dHeight: number
) {
  const sRatio = img.naturalWidth / Math.max(1, img.naturalHeight);
  const dRatio = dWidth / Math.max(1, dHeight);
  let sx = 0;
  let sy = 0;
  let sw = img.naturalWidth;
  let sh = img.naturalHeight;

  if (sRatio > dRatio) {
    sw = img.naturalHeight * dRatio;
    sx = (img.naturalWidth - sw) / 2;
  } else {
    sh = img.naturalWidth / dRatio;
    sy = (img.naturalHeight - sh) / 2;
  }
  ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dWidth, dHeight);
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawPatternBackdrop(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  pattern: VaultPhotoboothConfig["pattern"],
  bg: string
) {
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  if (pattern === "gradient-rose") {
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, "#FCEBEF");
    grad.addColorStop(0.55, "#F4CBD4");
    grad.addColorStop(1, "#FAF7F2");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  } else if (pattern === "gradient-midnight") {
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, "#531B21");
    grad.addColorStop(1, "#1F1215");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  } else if (pattern === "gingham-blush" || pattern === "gingham-sky") {
    const stripe = pattern === "gingham-blush" ? "rgba(235, 165, 182, 0.28)" : "rgba(154, 184, 232, 0.3)";
    const size = 28;
    ctx.fillStyle = stripe;
    for (let x = 0; x < width; x += size * 2) {
      ctx.fillRect(x, 0, size, height);
    }
    for (let y = 0; y < height; y += size * 2) {
      ctx.fillRect(0, y, width, size);
    }
  } else if (pattern === "polka-cream") {
    ctx.fillStyle = "rgba(162, 102, 114, 0.22)";
    const gap = 34;
    for (let y = 18; y < height; y += gap) {
      for (let x = 18; x < width; x += gap) {
        ctx.beginPath();
        ctx.arc(x, y, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (pattern === "lace-atelier") {
    ctx.save();
    ctx.strokeStyle = "rgba(140, 90, 96, 0.35)";
    ctx.lineWidth = 3;
    ctx.setLineDash([8, 6]);
    drawRoundedRectPath(ctx, 18, 18, width - 36, height - 36, 18);
    ctx.stroke();
    ctx.restore();
  } else if (pattern === "film-analog") {
    ctx.fillStyle = "#F5EEE4";
    const holeW = 14;
    const holeH = 22;
    const step = 46;
    for (let y = 36; y < height - 36; y += step) {
      drawRoundedRectPath(ctx, 14, y, holeW, holeH, 3);
      ctx.fill();
      drawRoundedRectPath(ctx, width - 14 - holeW, y, holeW, holeH, 3);
      ctx.fill();
    }
  }
}

const STICKER_GLYPHS: Record<PhotoboothStickerPackId, string[]> = {
  none: [],
  "coquette-bows": ["🎀", "🤍", "🎀", "✦"],
  "starry-sparkle": ["✨", "✦", "⭐", "✨"],
  "botanical-flora": ["🌸", "🌿", "🌷", "✿"],
  "birthday-party": ["🎂", "🎉", "🕯️", "✨"],
  "sweet-hearts": ["💗", "💕", "🤍", "💖"],
  "graduation-cap": ["🎓", "✨", "📜", "⭐"],
};

function drawCuratedStickers(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  stickerPack: PhotoboothStickerPackId
) {
  const glyphs = STICKER_GLYPHS[stickerPack] || [];
  if (glyphs.length === 0) return;

  const positions = [
    { x: 38, y: 52, rot: -0.22, size: 36 },
    { x: width - 38, y: 56, rot: 0.2, size: 34 },
    { x: 40, y: height - 42, rot: 0.16, size: 34 },
    { x: width - 40, y: height - 44, rot: -0.18, size: 36 },
  ];

  positions.forEach((pos, idx) => {
    const glyph = glyphs[idx % glyphs.length];
    ctx.save();
    ctx.translate(pos.x, pos.y);
    ctx.rotate(pos.rot);
    ctx.font = `${pos.size}px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(glyph, 0, 0);
    ctx.restore();
  });
}

export async function exportPhotoboothStripPng(params: {
  photos: string[];
  theme: PhotoboothTheme;
  config?: VaultPhotoboothConfig;
  filename?: string;
}): Promise<void> {
  const config = normalizePhotoboothConfig(params.config);
  const surface = resolvePhotoboothSurface(params.theme, config);
  const layoutMeta = PHOTOBOOTH_LAYOUTS.find((l) => l.id === config.layout) || PHOTOBOOTH_LAYOUTS[1];
  const visiblePhotos = params.photos.filter(Boolean).slice(0, layoutMeta.slots);
  if (visiblePhotos.length === 0) {
    throw new Error("Belum ada foto untuk disimpan.");
  }

  const isGrid = config.layout === "grid-2x2";
  const isFilm = config.pattern === "film-analog";

  const canvasW = isGrid ? 1080 : 760;
  const sidePad = isFilm ? 64 : 48;
  const topHeaderH = 122;
  const bottomFooterH = 112;
  const gap = isGrid ? 24 : 26;

  const cols = isGrid ? 2 : 1;
  const cellW = Math.floor((canvasW - sidePad * 2 - gap * (cols - 1)) / cols);
  const cellH = isGrid ? Math.round(cellW * 1.25) : Math.round(cellW * 0.72);
  const rows = isGrid ? Math.ceil(visiblePhotos.length / 2) : visiblePhotos.length;

  const canvasH = topHeaderH + rows * cellH + Math.max(0, rows - 1) * gap + bottomFooterH;

  const canvas = document.createElement("canvas");
  canvas.width = canvasW;
  canvas.height = canvasH;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Browser tidak mendukung pembuatan gambar Canvas.");

  // 1. Backdrop & border motif
  drawPatternBackdrop(ctx, canvasW, canvasH, config.pattern, surface.bg);

  // Subtle outer frame stroke
  ctx.strokeStyle = surface.border;
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, canvasW - 4, canvasH - 4);

  // 2. Top Logo (A Chapter only at top border)
  try {
    const logoImg = await loadImageSafe(surface.logoSrc);
    const maxLogoH = 54;
    const maxLogoW = 240;
    const scale = Math.min(maxLogoW / Math.max(1, logoImg.naturalWidth), maxLogoH / Math.max(1, logoImg.naturalHeight));
    const drawW = logoImg.naturalWidth * scale;
    const drawH = logoImg.naturalHeight * scale;
    ctx.drawImage(logoImg, (canvasW - drawW) / 2, (topHeaderH - drawH) / 2 + 4, drawW, drawH);
  } catch {
    ctx.fillStyle = surface.text;
    ctx.font = '600 28px "Cinzel", Georgia, serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("A CHAPTER", canvasW / 2, topHeaderH / 2);
  }

  // 3. Draw Photos with selected filter
  const filterCss = getPhotoboothFilterCss(config.filter);
  const loadedImages = await Promise.all(visiblePhotos.map((src) => loadImageSafe(src)));

  loadedImages.forEach((img, index) => {
    const col = isGrid ? index % 2 : 0;
    const row = isGrid ? Math.floor(index / 2) : index;
    const x = sidePad + col * (cellW + gap);
    const y = topHeaderH + row * (cellH + gap);

    ctx.save();
    drawRoundedRectPath(ctx, x, y, cellW, cellH, 10);
    ctx.clip();

    if ("filter" in ctx && filterCss !== "none") {
      ctx.filter = filterCss;
    }
    drawImageCover(ctx, img, x, y, cellW, cellH);
    ctx.filter = "none";

    // Subtle film/frame inner hairline
    ctx.strokeStyle = surface.isDark ? "rgba(255,255,255,0.14)" : "rgba(0,0,0,0.08)";
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, cellW, cellH);
    ctx.restore();
  });

  // 4. Stickers on safe outer margins
  drawCuratedStickers(ctx, canvasW, canvasH, config.stickerPack);

  // 5. Personal Footer Text (bottom border)
  const footerLabel = config.footerText.trim() || "MEMORY KEEPSAKE · 2026";
  ctx.fillStyle = surface.text;
  ctx.font = '600 26px "Cormorant Garamond", Georgia, serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(footerLabel, canvasW / 2, canvasH - bottomFooterH / 2 + 2, canvasW - sidePad * 2);

  // 6. Export PNG
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("Gagal membuat file PNG.");

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = params.filename || `a-chapter-photobooth-${new Date().toISOString().slice(0, 10)}.png`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
