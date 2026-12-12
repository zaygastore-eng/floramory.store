import { useCallback, useEffect, useRef, useState } from "react";
import {
  Camera,
  Check,
  FlipHorizontal2,
  RefreshCw,
  Sparkles,
  Sun,
  Timer,
  X,
} from "lucide-react";
import {
  getPhotoboothFilterCss,
  PHOTOBOOTH_FILTERS,
  type PhotoboothFilterId,
} from "@/lib/vaultDesign";

export interface PhotoboothCameraModalProps {
  open: boolean;
  onClose: () => void;
  /** Current preview URLs for slots (length 4) */
  slotPreviews: string[];
  /** Number of active slots for the chosen layout (2, 3, or 4) */
  layoutSlots: number;
  /** Initial slot (1-based) to capture into */
  initialSlot?: number;
  /** Active filter synced with the studio */
  activeFilter: PhotoboothFilterId;
  onChangeFilter: (filter: PhotoboothFilterId) => void;
  /** Called immediately when a photo is captured for a 1-based slot */
  onCaptureSlot: (slot: number, file: File) => Promise<void> | void;
}

const FILL_LIGHT_PRESETS = [
  { id: "off", label: "Mati", color: "" },
  { id: "ivory", label: "Warm Ivory", color: "#FFF6E8" },
  { id: "rose", label: "Rose Glow", color: "#FFD9E2" },
  { id: "peach", label: "Soft Peach", color: "#FFE3CC" },
  { id: "cool", label: "Cool White", color: "#F2F8FF" },
] as const;

export default function PhotoboothCameraModal({
  open,
  onClose,
  slotPreviews,
  layoutSlots,
  initialSlot = 1,
  activeFilter,
  onChangeFilter,
  onCaptureSlot,
}: PhotoboothCameraModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const countdownTimerRef = useRef<number | null>(null);
  const sessionAbortRef = useRef(false);

  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const [facingMode, setFacingMode] = useState<"user" | "environment">("user");
  const [mirrored, setMirrored] = useState(true);
  const [timerSeconds, setTimerSeconds] = useState<3 | 5 | 10>(3);
  const [selectedSlot, setSelectedSlot] = useState<number>(initialSlot);

  // Fill-light ("Bersinar")
  const [fillLightColor, setFillLightColor] = useState<string>("");
  const [fillLightIntensity, setFillLightIntensity] = useState<number>(85);
  const [showLightPanel, setShowLightPanel] = useState(false);

  // Capture session state
  const [countdown, setCountdown] = useState<number | null>(null);
  const [capturingMode, setCapturingMode] = useState<"idle" | "single" | "auto">("idle");
  const [flashActive, setFlashActive] = useState(false);

  const stopCamera = useCallback(() => {
    sessionAbortRef.current = true;
    if (countdownTimerRef.current) {
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setCameraReady(false);
    setCountdown(null);
    setCapturingMode("idle");
  }, []);

  const cameraReqIdRef = useRef(0);

  const startCamera = useCallback(async () => {
    const reqId = ++cameraReqIdRef.current;
    setCameraError("");
    setCameraReady(false);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        "Browser ini tidak mendukung akses kamera langsung. Gunakan Chrome, Safari, atau Edge terbaru, atau unggah foto dari galeri."
      );
      return;
    }

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode,
          width: { ideal: 1280 },
          height: { ideal: 960 },
        },
        audio: false,
      });
      // Jika modal sudah ditutup atau kamera diganti saat getUserMedia pending,
      // segera hentikan stream agar indikator kamera tidak menyala terus.
      if (reqId !== cameraReqIdRef.current || sessionAbortRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
      setCameraReady(true);
    } catch (err) {
      if (reqId !== cameraReqIdRef.current) return;
      const name = err instanceof DOMException ? err.name : "";
      if (name === "NotAllowedError" || name === "SecurityError") {
        setCameraError(
          "Akses kamera ditolak. Klik ikon gembok / kamera di address bar browser, pilih \"Izinkan\", lalu coba lagi."
        );
      } else if (name === "NotFoundError" || name === "OverconstrainedError") {
        setCameraError("Kamera tidak ditemukan pada perangkat ini. Anda tetap bisa mengunggah foto dari galeri.");
      } else {
        setCameraError("Gagal menyalakan kamera. Pastikan tidak sedang dipakai oleh aplikasi lain.");
      }
    }
  }, [facingMode]);

  useEffect(() => {
    if (!open) {
      cameraReqIdRef.current += 1;
      stopCamera();
      return;
    }
    sessionAbortRef.current = false;
    setSelectedSlot(Math.min(Math.max(1, initialSlot), layoutSlots));
    void startCamera();
    return () => {
      cameraReqIdRef.current += 1;
      stopCamera();
    };
  }, [open, initialSlot, layoutSlots, startCamera, stopCamera]);

  const captureFrameToFile = useCallback(
    async (slot: number): Promise<File | null> => {
      const video = videoRef.current;
      if (!video || video.videoWidth === 0 || video.videoHeight === 0) return null;

      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;

      ctx.save();
      if (mirrored) {
        ctx.translate(canvas.width, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      ctx.restore();

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.92)
      );
      if (!blob) return null;
      return new File([blob], `photobooth-cut-${slot}-${Date.now()}.jpg`, {
        type: "image/jpeg",
      });
    },
    [mirrored]
  );

  const runCountdown = useCallback((seconds: number): Promise<boolean> => {
    return new Promise((resolve) => {
      let remaining = seconds;
      setCountdown(remaining);
      countdownTimerRef.current = window.setInterval(() => {
        if (sessionAbortRef.current) {
          if (countdownTimerRef.current) window.clearInterval(countdownTimerRef.current);
          countdownTimerRef.current = null;
          setCountdown(null);
          resolve(false);
          return;
        }
        remaining -= 1;
        if (remaining <= 0) {
          if (countdownTimerRef.current) window.clearInterval(countdownTimerRef.current);
          countdownTimerRef.current = null;
          setCountdown(null);
          resolve(true);
        } else {
          setCountdown(remaining);
        }
      }, 1000);
    });
  }, []);

  const triggerShutterFlash = () => {
    setFlashActive(true);
    window.setTimeout(() => setFlashActive(false), 260);
  };

  const handleCaptureSingle = async () => {
    if (!cameraReady || capturingMode !== "idle") return;
    sessionAbortRef.current = false;
    setCapturingMode("single");

    const ok = await runCountdown(timerSeconds);
    if (!ok || sessionAbortRef.current) {
      setCapturingMode("idle");
      return;
    }

    triggerShutterFlash();
    const file = await captureFrameToFile(selectedSlot);
    if (file) {
      await onCaptureSlot(selectedSlot, file);
      const nextEmpty = Array.from({ length: layoutSlots }, (_, idx) => idx + 1).find(
        (s) => s > selectedSlot && !slotPreviews[s - 1]
      );
      if (nextEmpty) setSelectedSlot(nextEmpty);
    }
    setCapturingMode("idle");
  };

  const handleAutoSession = async () => {
    if (!cameraReady || capturingMode !== "idle") return;
    sessionAbortRef.current = false;
    setCapturingMode("auto");

    const emptySlots = Array.from({ length: layoutSlots }, (_, idx) => idx + 1).filter(
      (s) => !slotPreviews[s - 1]
    );
    const targetSlots =
      emptySlots.length > 0
        ? emptySlots
        : Array.from({ length: layoutSlots }, (_, idx) => idx + 1);

    for (const slot of targetSlots) {
      if (sessionAbortRef.current) break;
      setSelectedSlot(slot);
      const ok = await runCountdown(timerSeconds);
      if (!ok || sessionAbortRef.current) break;

      triggerShutterFlash();
      const file = await captureFrameToFile(slot);
      if (file) {
        void onCaptureSlot(slot, file);
      }
      // Pause sebentar setelah jepretan agar user siap ganti pose
      await new Promise((r) => window.setTimeout(r, 750));
    }

    setCapturingMode("idle");
  };

  const handleCancelCapture = () => {
    sessionAbortRef.current = true;
    if (countdownTimerRef.current) {
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    setCountdown(null);
    setCapturingMode("idle");
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const filterCss = getPhotoboothFilterCss(activeFilter);
  const overlayStyle = fillLightColor
    ? {
        backgroundColor: fillLightColor,
        opacity: Math.max(0.35, Math.min(1, fillLightIntensity / 100)),
      }
    : undefined;

  return (
    <div
      className="pb-cam-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Kamera Photobooth A Chapter"
    >
      {/* Screen Fill-Light backdrop layer ("Bersinar") */}
      {fillLightColor && <div className="pb-cam-fill-light" style={overlayStyle} aria-hidden="true" />}

      <div className={`pb-cam-shell${fillLightColor ? " is-lit" : ""}`}>
        {/* Top Bar */}
        <header className="pb-cam-topbar">
          <div className="pb-cam-brand">
            <Camera size={16} aria-hidden="true" />
            <span>A CHAPTER PHOTO BOOTH</span>
          </div>

          <div className="pb-cam-timer-pills" role="group" aria-label="Pilih timer hitungan mundur">
            <Timer size={14} aria-hidden="true" />
            {([3, 5, 10] as const).map((sec) => (
              <button
                key={sec}
                type="button"
                className={`pb-cam-pill${timerSeconds === sec ? " is-active" : ""}`}
                onClick={() => setTimerSeconds(sec)}
                disabled={capturingMode !== "idle"}
              >
                {sec}s
              </button>
            ))}
          </div>

          <button
            type="button"
            className="pb-cam-close"
            onClick={onClose}
            aria-label="Tutup kamera photobooth"
          >
            <X size={18} />
          </button>
        </header>

        {/* Viewfinder */}
        <div className="pb-cam-stage">
          <div className="pb-cam-viewfinder">
            {cameraError ? (
              <div className="pb-cam-error">
                <Camera size={32} aria-hidden="true" />
                <p>{cameraError}</p>
                <div className="pb-cam-error-actions">
                  <button type="button" className="pb-cam-btn-light" onClick={() => void startCamera()}>
                    <RefreshCw size={14} />
                    <span>Coba Lagi</span>
                  </button>
                  <button type="button" className="pb-cam-btn-outline" onClick={onClose}>
                    Pakai Upload Foto
                  </button>
                </div>
              </div>
            ) : (
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="pb-cam-video"
                style={{
                  transform: mirrored ? "scaleX(-1)" : "none",
                  filter: filterCss !== "none" ? filterCss : undefined,
                }}
              />
            )}

            {countdown !== null && (
              <div className="pb-cam-countdown" aria-live="polite">
                <span>{countdown}</span>
              </div>
            )}

            {flashActive && <div className="pb-cam-flash" aria-hidden="true" />}

            <span className="pb-cam-slot-indicator">
              CUT 0{selectedSlot} / 0{layoutSlots}
            </span>
          </div>

          {/* Quick Slot Strip inside Booth */}
          <div className="pb-cam-slots" aria-label="Pilih slot foto">
            {Array.from({ length: layoutSlots }, (_, idx) => {
              const slot = idx + 1;
              const preview = slotPreviews[idx];
              const isSelected = selectedSlot === slot;
              return (
                <button
                  key={slot}
                  type="button"
                  className={`pb-cam-slot-thumb${isSelected ? " is-selected" : ""}${
                    preview ? " has-photo" : ""
                  }`}
                  onClick={() => {
                    if (capturingMode === "idle") setSelectedSlot(slot);
                  }}
                >
                  {preview ? (
                    <img
                      src={preview}
                      alt={`Cut ${slot}`}
                      style={filterCss !== "none" ? { filter: filterCss } : undefined}
                    />
                  ) : (
                    <span>0{slot}</span>
                  )}
                  <em>{preview ? "Ulang" : `Cut ${slot}`}</em>
                </button>
              );
            })}
          </div>
        </div>

        {/* Live Filter Strip */}
        <div className="pb-cam-filters" role="radiogroup" aria-label="Filter kamera">
          <Sparkles size={14} className="pb-cam-filter-icon" aria-hidden="true" />
          {PHOTOBOOTH_FILTERS.map((filter) => (
            <button
              key={filter.id}
              type="button"
              role="radio"
              aria-checked={activeFilter === filter.id}
              className={`pb-cam-filter-chip${activeFilter === filter.id ? " is-active" : ""}`}
              onClick={() => onChangeFilter(filter.id)}
            >
              {filter.label}
            </button>
          ))}
        </div>

        {/* Fill-Light ("Bersinar") Panel */}
        {showLightPanel && (
          <div className="pb-cam-light-panel">
            <div className="pb-cam-light-swatches">
              {FILL_LIGHT_PRESETS.map((preset) => {
                const isSelected = fillLightColor === preset.color;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    className={`pb-cam-light-swatch${isSelected ? " is-active" : ""}`}
                    style={preset.color ? { backgroundColor: preset.color } : undefined}
                    onClick={() => setFillLightColor(preset.color)}
                    title={preset.label}
                  >
                    {!preset.color ? "Mati" : isSelected ? <Check size={13} color="#3A161B" /> : null}
                  </button>
                );
              })}
            </div>
            {fillLightColor && (
              <label className="pb-cam-light-slider">
                <span>Terang {fillLightIntensity}%</span>
                <input
                  type="range"
                  min={40}
                  max={100}
                  value={fillLightIntensity}
                  onChange={(e) => setFillLightIntensity(Number(e.target.value))}
                />
              </label>
            )}
          </div>
        )}

        {/* Bottom Controls */}
        <footer className="pb-cam-controls">
          <div className="pb-cam-util-btns">
            <button
              type="button"
              className={`pb-cam-util-btn${mirrored ? " is-active" : ""}`}
              onClick={() => setMirrored((m) => !m)}
              title="Cerminkan kamera"
            >
              <FlipHorizontal2 size={16} />
              <span>Mirror</span>
            </button>

            <button
              type="button"
              className="pb-cam-util-btn"
              onClick={() => setFacingMode((m) => (m === "user" ? "environment" : "user"))}
              title="Ganti kamera depan/belakang"
              disabled={capturingMode !== "idle"}
            >
              <RefreshCw size={16} />
              <span>Kamera</span>
            </button>

            <button
              type="button"
              className={`pb-cam-util-btn${fillLightColor || showLightPanel ? " is-active" : ""}`}
              onClick={() => setShowLightPanel((s) => !s)}
              title="Lampu Layar (Fill Light)"
            >
              <Sun size={16} />
              <span>Lampu</span>
            </button>
          </div>

          <div className="pb-cam-capture-btns">
            {capturingMode !== "idle" ? (
              <button type="button" className="pb-cam-cancel-btn" onClick={handleCancelCapture}>
                Batalkan
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="pb-cam-shutter-single"
                  onClick={() => void handleCaptureSingle()}
                  disabled={!cameraReady}
                >
                  <Camera size={16} />
                  <span>Jepret Cut 0{selectedSlot}</span>
                </button>
                <button
                  type="button"
                  className="pb-cam-shutter-auto"
                  onClick={() => void handleAutoSession()}
                  disabled={!cameraReady}
                >
                  <Sparkles size={16} />
                  <span>Sesi Otomatis</span>
                </button>
              </>
            )}
          </div>

          <button type="button" className="pb-cam-done-btn" onClick={onClose}>
            <Check size={16} />
            <span>Selesai</span>
          </button>
        </footer>
      </div>
    </div>
  );
}
