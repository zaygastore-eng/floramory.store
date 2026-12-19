import React, {
  Suspense,
  forwardRef,
  lazy,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Camera,
  Check,
  Disc3,
  Download,
  Film,
  Heart,
  Mail,
  Music,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Volume2,
  VolumeX,
} from "lucide-react";
import type { ResolvedVaultMedia } from "@/lib/media";
import PhotoboothStrip from "@/components/PhotoboothStrip";
import { exportPhotoboothStripPng } from "@/lib/photoboothExport";
import {
  getPhotoboothFilterCss,
  letterStyleToCss,
  normalizePhotoboothConfig,
  PHOTOBOOTH_LAYOUTS,
  type PhotoboothTheme,
  type VaultHookId,
  type VaultLetterStyle,
  type VaultPhotoboothConfig,
} from "@/lib/vaultDesign";

const CelebrationHook = lazy(() => import("@/components/CelebrationHook"));

export type VaultStorySkin = "noir" | "crayon" | "romance" | "atelier";
export type VaultStorySectionId = "letter" | "photos" | "video" | "spotify";

export interface VaultStoryHandle {
  openStory: (autoplayAudio?: boolean) => void;
  jumpTo: (target: "opening" | VaultStorySectionId) => void;
  pauseAudio: () => void;
}

export interface VaultStoryExperienceProps {
  mode?: "vault" | "demo";
  recipient: string;
  sender: string;
  eyebrow: string;
  title: string;
  subtitle?: string;
  skin: VaultStorySkin;
  hookId?: VaultHookId | null;
  audioMedia: ResolvedVaultMedia;
  audioSrcResolved?: string;
  audioDuration?: number;
  audioQuote?: string;
  letterBody: string;
  letterStyle: VaultLetterStyle;
  hasCustomLetter: boolean;
  photos: string[];
  photoboothTheme: PhotoboothTheme;
  photoboothConfig?: VaultPhotoboothConfig;
  videoMedia: ResolvedVaultMedia;
  demoVideoPoster?: string;
  initialStage?: "opening" | "story";
  scrollContainerRef?: React.RefObject<HTMLDivElement | null>;
  onStageChange?: (stage: "opening" | "story") => void;
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "00:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)
  );
}

/* ── Main Unified Story Component ── */
const VaultStoryExperience = forwardRef<VaultStoryHandle, VaultStoryExperienceProps>(
  function VaultStoryExperience(
    {
      mode = "vault",
      recipient,
      sender,
      eyebrow,
      title,
      subtitle,
      skin,
      hookId,
      audioMedia,
      audioSrcResolved = "",
      audioDuration = 0,
      audioQuote = "",
      letterBody,
      letterStyle,
      hasCustomLetter,
      photos,
      photoboothTheme,
      photoboothConfig,
      videoMedia,
      demoVideoPoster = "/landing/polaroid-3.webp",
      initialStage = "opening",
      scrollContainerRef,
      onStageChange,
    },
    ref
  ) {
    const [stage, setStage] = useState<"opening" | "story">(initialStage);
    const [activeSection, setActiveSection] = useState<VaultStorySectionId>("letter");

    // Audio element (tetap terpasang saat "opening" agar play() sinkron di event klik)
    const audioRef = useRef<HTMLAudioElement | null>(null);
    const [isPlaying, setIsPlaying] = useState(false);
    const [currentTime, setCurrentTime] = useState(0);
    const [duration, setDuration] = useState<number>(() =>
      Number.isFinite(audioDuration) && audioDuration > 0 ? audioDuration : 0
    );
    const [audioError, setAudioError] = useState(false);

    // Amplop & efek ketik
    const [envelopePhase, setEnvelopePhase] = useState<"closed" | "opening" | "open">("closed");
    const envelopeOpened = envelopePhase === "open";
    const envelopeTimersRef = useRef<number[]>([]);
    const [typedCount, setTypedCount] = useState(0);
    const [typewriterSkipped, setTypewriterSkipped] = useState(false);
    const parchmentRef = useRef<HTMLDivElement | null>(null);
    const userPausedAutoScrollRef = useRef(false);

    const clearEnvelopeTimers = useCallback(() => {
      envelopeTimersRef.current.forEach((id) => window.clearTimeout(id));
      envelopeTimersRef.current = [];
    }, []);

    useEffect(() => clearEnvelopeTimers, [clearEnvelopeTimers]);

    // Photobooth otomatis muncul setelah surat selesai diketik
    const [photosRevealed, setPhotosRevealed] = useState(false);
    const didAutoRevealRef = useRef(false);
    const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
    const [exportingStrip, setExportingStrip] = useState(false);
    const [exportMessage, setExportMessage] = useState("");

    // Video hanya jalan saat diklik manual
    const [videoActivated, setVideoActivated] = useState(false);
    const [videoSize, setVideoSize] = useState<{ width: number; height: number } | null>(null);
    const [demoVideoPlaying, setDemoVideoPlaying] = useState(false);
    const videoAspectRatio =
      videoSize && videoSize.width > 0 && videoSize.height > 0
        ? `${videoSize.width} / ${videoSize.height}`
        : null;
    const isLandscapeVideo = videoSize ? videoSize.width > videoSize.height : null;
    const handleVideoMetadata = (event: { currentTarget: HTMLVideoElement }) => {
      const { videoWidth, videoHeight } = event.currentTarget;
      if (videoWidth > 0 && videoHeight > 0) {
        setVideoSize((prev) =>
          prev && prev.width === videoWidth && prev.height === videoHeight
            ? prev
            : { width: videoWidth, height: videoHeight }
        );
      }
    };
    const [demoVideoMuted, setDemoVideoMuted] = useState(true);
    const videoElRef = useRef<HTMLVideoElement | null>(null);

    // Section refs
    const letterSectionRef = useRef<HTMLElement | null>(null);
    const photosSectionRef = useRef<HTMLElement | null>(null);
    const videoSectionRef = useRef<HTMLElement | null>(null);
    const spotifySectionRef = useRef<HTMLElement | null>(null);

    const hasDirectAudio = audioMedia.type !== "spotify" && Boolean(audioSrcResolved);
    const hasSpotifyAudio = audioMedia.type === "spotify" && Boolean(audioMedia.embedUrl);
    const hasRealVideo = videoMedia.isVideo && Boolean(videoMedia.url);
    const showVideoSection = mode === "demo" || hasRealVideo;

    useEffect(() => {
      if (Number.isFinite(audioDuration) && audioDuration > 0) {
        setDuration((prev) => (prev > 0 ? prev : audioDuration));
      }
    }, [audioDuration]);

    useEffect(() => {
      setCurrentTime(0);
      setIsPlaying(false);
      setAudioError(false);
    }, [audioSrcResolved]);

    useEffect(() => {
      const audio = audioRef.current;
      if (!audio) return;

      const onLoadedMetadata = () => {
        if (audio.duration && Number.isFinite(audio.duration)) {
          setDuration(audio.duration);
        }
      };
      const onTimeUpdate = () => setCurrentTime(audio.currentTime);
      const onPlaying = () => setIsPlaying(true);
      const onPause = () => setIsPlaying(false);
      const onEnded = () => {
        setIsPlaying(false);
        setCurrentTime(0);
      };
      const onError = () => {
        setIsPlaying(false);
        setAudioError(true);
      };

      audio.addEventListener("loadedmetadata", onLoadedMetadata);
      audio.addEventListener("timeupdate", onTimeUpdate);
      audio.addEventListener("playing", onPlaying);
      audio.addEventListener("pause", onPause);
      audio.addEventListener("ended", onEnded);
      audio.addEventListener("error", onError);

      return () => {
        audio.removeEventListener("loadedmetadata", onLoadedMetadata);
        audio.removeEventListener("timeupdate", onTimeUpdate);
        audio.removeEventListener("playing", onPlaying);
        audio.removeEventListener("pause", onPause);
        audio.removeEventListener("ended", onEnded);
        audio.removeEventListener("error", onError);
      };
    }, [audioSrcResolved]);

    const playAudioNow = useCallback(() => {
      const audio = audioRef.current;
      if (!audio || !audioSrcResolved || audioError) return;
      const attempt = audio.play();
      if (attempt && typeof attempt.catch === "function") {
        attempt.catch((err) => {
          console.warn("[A Chapter Story Audio] Autoplay ditolak browser:", err);
          setIsPlaying(false);
        });
      }
    }, [audioSrcResolved, audioError]);

    const pauseAudioNow = useCallback(() => {
      audioRef.current?.pause();
      setIsPlaying(false);
    }, []);

    const toggleAudio = useCallback(() => {
      if (isPlaying) {
        pauseAudioNow();
      } else {
        playAudioNow();
      }
    }, [isPlaying, pauseAudioNow, playAudioNow]);

    const scrollToSection = useCallback(
      (section: VaultStorySectionId) => {
        const targetMap: Record<VaultStorySectionId, HTMLElement | null> = {
          letter: letterSectionRef.current,
          photos: photosSectionRef.current,
          video: videoSectionRef.current,
          spotify: spotifySectionRef.current,
        };
        const target = targetMap[section];
        if (!target) return;

        if (section === "photos") setPhotosRevealed(true);

        const container = scrollContainerRef?.current;
        if (container) {
          const offsetTop = target.offsetTop - 54;
          container.scrollTo({ top: Math.max(0, offsetTop), behavior: "smooth" });
        } else {
          target.scrollIntoView({ behavior: "smooth", block: "start" });
        }
        setActiveSection(section);
      },
      [scrollContainerRef]
    );

    const triggerEnvelopeOpen = useCallback(() => {
      clearEnvelopeTimers();
      if (prefersReducedMotion()) {
        setEnvelopePhase("open");
        return;
      }
      setEnvelopePhase("opening");
      const openTimer = window.setTimeout(() => {
        setEnvelopePhase("open");
      }, 1350);
      envelopeTimersRef.current.push(openTimer);
    }, [clearEnvelopeTimers]);

    const startLetterSequence = useCallback(() => {
      clearEnvelopeTimers();
      didAutoRevealRef.current = false;
      userPausedAutoScrollRef.current = false;
      if (parchmentRef.current) {
        parchmentRef.current.scrollTop = 0;
      }
      setEnvelopePhase("closed");
      setTypewriterSkipped(false);
      setTypedCount(0);
      setPhotosRevealed(false);

      if (prefersReducedMotion()) {
        setEnvelopePhase("open");
        setTypedCount(letterBody.length);
        setPhotosRevealed(true);
        didAutoRevealRef.current = true;
        return;
      }

      const flapTimer = window.setTimeout(() => {
        setEnvelopePhase("opening");
      }, 450);
      const revealTimer = window.setTimeout(() => {
        setEnvelopePhase("open");
      }, 1900);
      envelopeTimersRef.current.push(flapTimer, revealTimer);
    }, [clearEnvelopeTimers, letterBody.length]);

    const handleOpenStory = useCallback(
      (autoplayAudio = true) => {
        if (autoplayAudio && hasDirectAudio) {
          playAudioNow();
        }
        setStage("story");
        onStageChange?.("story");
        startLetterSequence();
      },
      [hasDirectAudio, playAudioNow, onStageChange, startLetterSequence]
    );

    useImperativeHandle(
      ref,
      () => ({
        openStory: handleOpenStory,
        jumpTo: (target) => {
          if (target === "opening") {
            pauseAudioNow();
            setStage("opening");
            onStageChange?.("opening");
            scrollContainerRef?.current?.scrollTo({ top: 0, behavior: "smooth" });
            return;
          }
          if (stage !== "story") {
            setStage("story");
            onStageChange?.("story");
            if (target === "photos" || target === "video") {
              clearEnvelopeTimers();
              setEnvelopePhase("open");
              setTypewriterSkipped(true);
              setTypedCount(letterBody.length);
              setPhotosRevealed(true);
              didAutoRevealRef.current = true;
            } else {
              startLetterSequence();
            }
            window.setTimeout(() => scrollToSection(target), 90);
          } else {
            if (target === "photos" || target === "video") {
              clearEnvelopeTimers();
              setEnvelopePhase("open");
              setPhotosRevealed(true);
              didAutoRevealRef.current = true;
            } else if (target === "letter" && envelopePhase === "closed") {
              triggerEnvelopeOpen();
            }
            scrollToSection(target);
          }
        },
        pauseAudio: pauseAudioNow,
      }),
      [
        clearEnvelopeTimers,
        envelopePhase,
        handleOpenStory,
        letterBody.length,
        onStageChange,
        pauseAudioNow,
        scrollContainerRef,
        scrollToSection,
        stage,
        startLetterSequence,
        triggerEnvelopeOpen,
      ]
    );

    // Scroll-spy untuk bottom dock + tampilkan foto bila user scroll manual lebih cepat
    useEffect(() => {
      if (stage !== "story") return;
      const rootEl = scrollContainerRef?.current ?? null;

      const spyObs = new IntersectionObserver(
        (entries) => {
          const visible = entries
            .filter((e) => e.isIntersecting)
            .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
          if (!visible) return;
          const id = visible.target.getAttribute("data-story-section") as VaultStorySectionId | null;
          if (id) {
            setActiveSection(id);
            if (id === "photos") setPhotosRevealed(true);
          }
        },
        { root: rootEl, threshold: [0.25, 0.5, 0.75] }
      );
      [
        letterSectionRef.current,
        photosSectionRef.current,
        videoSectionRef.current,
        spotifySectionRef.current,
      ].forEach((el) => {
        if (el) spyObs.observe(el);
      });

      return () => spyObs.disconnect();
    }, [stage, scrollContainerRef, showVideoSection, photosRevealed]);

    // Efek ketik huruf demi huruf yang ritmis setelah amplop terbuka
    useEffect(() => {
      if (stage !== "story" || !envelopeOpened || !letterBody) return;
      if (typewriterSkipped || prefersReducedMotion()) {
        setTypedCount(letterBody.length);
        return;
      }

      setTypedCount(0);
      let cancelled = false;
      let timerId: number | null = null;

      const scheduleNext = (currentIdx: number) => {
        if (cancelled || currentIdx >= letterBody.length) return;
        const ch = letterBody[currentIdx];
        let delay = 42;
        if (ch === "," || ch === ";" || ch === "—") delay = 140;
        else if (ch === "." || ch === "!" || ch === "?") delay = 260;
        else if (ch === "\n") delay = 190;

        timerId = window.setTimeout(() => {
          if (cancelled) return;
          const nextIdx = currentIdx + 1;
          setTypedCount(nextIdx);
          if (nextIdx < letterBody.length) {
            scheduleNext(nextIdx);
          }
        }, delay);
      };

      const startDelay = window.setTimeout(() => {
        if (!cancelled) scheduleNext(0);
      }, 760);

      return () => {
        cancelled = true;
        window.clearTimeout(startDelay);
        if (timerId !== null) window.clearTimeout(timerId);
      };
    }, [stage, envelopeOpened, letterBody, typewriterSkipped]);

    const isTypewriterDone = typedCount >= letterBody.length;
    const displayedLetter = isTypewriterDone ? letterBody : letterBody.slice(0, typedCount);

    // Auto-scroll lembut di dalam wadah surat saat tulisan panjang bertambah
    useEffect(() => {
      if (stage !== "story" || !envelopeOpened) return;
      if (typewriterSkipped || userPausedAutoScrollRef.current) return;
      const el = parchmentRef.current;
      if (!el) return;
      const overflow = el.scrollHeight - el.clientHeight;
      if (overflow > 2 && el.scrollTop < overflow) {
        el.scrollTop = overflow;
      }
    }, [stage, envelopeOpened, typedCount, isTypewriterDone, typewriterSkipped]);

    // Begitu ketikan surat selesai → jeda tenang lalu munculkan Photobooth 4-Cut
    useEffect(() => {
      if (stage !== "story" || !envelopeOpened || !isTypewriterDone) return;
      if (didAutoRevealRef.current) return;

      didAutoRevealRef.current = true;
      const revealDelay = typewriterSkipped || prefersReducedMotion() ? 220 : 1250;
      const revealTimer = window.setTimeout(() => {
        setPhotosRevealed(true);
        window.setTimeout(() => {
          scrollToSection("photos");
        }, 260);
      }, revealDelay);

      return () => window.clearTimeout(revealTimer);
    }, [stage, envelopeOpened, isTypewriterDone, typewriterSkipped, scrollToSection]);

    // Manual video click handler: jeda musik latar otomatis
    const handleActivateVideo = () => {
      pauseAudioNow();
      setVideoActivated(true);
      if (mode === "demo" && videoMedia.url === "demo") {
        setDemoVideoPlaying(true);
      } else {
        window.requestAnimationFrame(() => {
          videoElRef.current?.play().catch(() => {
            // kontrol native tetap tersedia
          });
        });
      }
    };

    const effectiveTheme: PhotoboothTheme = useMemo(
      () =>
        photoboothTheme.id === "crimson"
          ? { ...photoboothTheme, bg: "#9E1B32", border: "#B82942" }
          : photoboothTheme,
      [photoboothTheme]
    );
    const resolvedBoothConfig = useMemo(
      () => normalizePhotoboothConfig(photoboothConfig),
      [photoboothConfig]
    );
    const layoutSlotLimit = useMemo(
      () =>
        PHOTOBOOTH_LAYOUTS.find((item) => item.id === resolvedBoothConfig.layout)?.slots ?? 4,
      [resolvedBoothConfig.layout]
    );
    const collagePhotos = useMemo(
      () => photos.slice(0, layoutSlotLimit),
      [photos, layoutSlotLimit]
    );
    const activeFilterCss = useMemo(
      () => getPhotoboothFilterCss(resolvedBoothConfig.filter),
      [resolvedBoothConfig.filter]
    );

    const handleDownloadStrip = async () => {
      if (exportingStrip || collagePhotos.length === 0) return;
      setExportingStrip(true);
      setExportMessage("");
      try {
        await exportPhotoboothStripPng({
          photos: collagePhotos,
          theme: effectiveTheme,
          config: resolvedBoothConfig,
        });
        setExportMessage("Strip foto berhasil disimpan!");
        window.setTimeout(() => setExportMessage(""), 3000);
      } catch (err) {
        setExportMessage(
          err instanceof Error ? err.message : "Gagal menyimpan strip photobooth."
        );
      } finally {
        setExportingStrip(false);
      }
    };

    return (
      <div className={`vsx-root vsx-mode-${mode}`} data-vsx-skin={skin}>
        {/* Audio latar tetap terpasang sejak stage opening untuk gesture iOS/Android */}
        {hasDirectAudio && (
          <audio
            ref={audioRef}
            src={audioSrcResolved}
            preload="metadata"
            loop
          />
        )}

        {/* Partikel atmosfer halus sesuai tema */}
        <div className="vsx-ambient" aria-hidden="true">
          <span className="vsx-particle p1" />
          <span className="vsx-particle p2" />
          <span className="vsx-particle p3" />
          <span className="vsx-particle p4" />
          <span className="vsx-particle p5" />
          <span className="vsx-particle p6" />
        </div>

        {stage === "opening" ? (
          /* ═════════ TAMPILAN 1: PEMBUKA ═════════ */
          <section className="vsx-opening" aria-label="Pembuka Kenangan">
            <span className="vsx-eyebrow">{eyebrow}</span>

            <div className="vsx-opening-visual">
              {hookId ? (
                <Suspense
                  fallback={
                    <div className="vsx-wax-hero" aria-hidden="true">
                      <img src="/a-chapter-logo-light.png" alt="" />
                    </div>
                  }
                >
                  <CelebrationHook hookId={hookId} loop className="vsx-opening-hook" />
                </Suspense>
              ) : (
                <div className="vsx-wax-hero" aria-hidden="true">
                  <span className="vsx-wax-ring" />
                  <span className="vsx-wax-ring r2" />
                  <div className="vsx-wax-badge">
                    <img src="/a-chapter-logo-light.png" alt="A Chapter" />
                  </div>
                </div>
              )}
            </div>

            <h1 className="vsx-opening-title">{title}</h1>
            <p className="vsx-opening-for">UNTUK {recipient || "KAMU"}</p>
            <p className="vsx-opening-from">
              {subtitle || `Disiapkan oleh ${sender || "Someone Special"}`}
            </p>

            <button
              type="button"
              className="vsx-open-btn"
              onClick={() => handleOpenStory(true)}
            >
              <span>Buka Surat Kenangan</span>
              <span aria-hidden="true">→</span>
            </button>

            {hasDirectAudio && (
              <p className="vsx-opening-hint">
                <Disc3 size={13} aria-hidden="true" />
                <span>Musik latar akan mengalun pelan saat surat terbuka</span>
              </p>
            )}
          </section>
        ) : (
          /* ═════════ TAMPILAN 2: SURAT TERBUKA → FOTO OTOMATIS → VIDEO MANUAL ═════════ */
          <div className="vsx-story">
            {/* Kapsul Kaset Mini Diskrit di Pojok Atas (bukan tampilan utama) */}
            {hasDirectAudio && !audioError && (
              <div className="vsx-audio-corner-wrap">
                <button
                  type="button"
                  className={`vsx-audio-pill${isPlaying ? " is-playing" : ""}`}
                  onClick={toggleAudio}
                  aria-label={isPlaying ? "Jeda musik latar" : "Putar musik latar"}
                  title={isPlaying ? "Jeda suara latar" : "Putar suara latar"}
                >
                  <span className={`vsx-mini-reel${isPlaying ? " is-spinning" : ""}`}>
                    <Disc3 size={14} />
                  </span>
                  <span className="vsx-audio-pill-copy">
                    <strong>{isPlaying ? "Suara Latar" : "Suara Dijeda"}</strong>
                    <em>{formatTime(currentTime)} / {formatTime(duration || 131)}</em>
                  </span>
                  <span className="vsx-audio-pill-icon" aria-hidden="true">
                    {isPlaying ? <Pause size={12} /> : <Play size={12} />}
                  </span>
                </button>
              </div>
            )}

            {/* ── SPOTIFY COMPACT CARD (khusus bila pengirim pakai Spotify, karena butuh klik manual) ── */}
            {hasSpotifyAudio && audioMedia.embedUrl && (
              <section
                ref={spotifySectionRef}
                data-story-section="spotify"
                className="vsx-spotify-compact"
                aria-label="Soundtrack Spotify"
              >
                <div className="vsx-spotify-compact-head">
                  <Music size={14} aria-hidden="true" />
                  <span>Tekan putar untuk mengiringi suratmu</span>
                </div>
                <iframe
                  title="Spotify Memory Soundtrack"
                  src={audioMedia.embedUrl}
                  width="100%"
                  height="80"
                  className="vsx-spotify-iframe"
                  allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
                  loading="lazy"
                />
              </section>
            )}

            {/* ── BAGIAN 1 (UTAMA): AMPLOP TERBUKA & SURAT TULISAN BERGERAK ── */}
            <section
              ref={letterSectionRef}
              data-story-section="letter"
              className="vsx-section vsx-section-letter"
              aria-label="Surat Kenangan"
            >
              <header className="vsx-story-top-head">
                <span className="vsx-eyebrow">{eyebrow}</span>
                <h2 className="vsx-story-title">{title}</h2>
                <p className="vsx-story-sub">
                  Untuk <strong>{recipient || "Kamu"}</strong> · dari{" "}
                  <strong>{sender || "Someone Special"}</strong>
                </p>
              </header>

              <div className={`vsx-envelope-stage is-${envelopePhase}`}>
                <div
                  className={`vsx-envelope-shell is-${envelopePhase}`}
                  aria-hidden={envelopePhase === "open"}
                >
                  <div className="vsx-envelope-shell-inner">
                    <button
                      type="button"
                      className={`vsx-envelope-closed-btn is-${envelopePhase}`}
                      onClick={triggerEnvelopeOpen}
                      tabIndex={envelopePhase === "open" ? -1 : 0}
                      aria-label="Ketuk untuk membuka amplop surat"
                    >
                      <div className="vsx-envelope-body">
                        <span className="vsx-envelope-back" aria-hidden="true" />
                        <div className="vsx-envelope-paper" aria-hidden="true">
                          <span className="vsx-envelope-paper-eyebrow">A CHAPTER</span>
                          <span className="vsx-envelope-paper-line is-long" />
                          <span className="vsx-envelope-paper-line is-mid" />
                          <span className="vsx-envelope-paper-line is-short" />
                        </div>
                        <span className="vsx-envelope-pocket" aria-hidden="true" />
                        <span className="vsx-envelope-flap" aria-hidden="true" />
                        <span className="vsx-envelope-seal" aria-hidden="true">
                          <Heart size={15} />
                        </span>
                        <span className="vsx-envelope-caption">
                          {envelopePhase === "opening"
                            ? "Membuka segel surat..."
                            : "Membuka surat untukmu..."}
                        </span>
                      </div>
                    </button>
                  </div>
                </div>

                <div className={`vsx-letter-reveal${envelopeOpened ? " is-open" : ""}`}>
                  <div className="vsx-letter-reveal-inner">
                    <div className="vsx-envelope-pocket-top" aria-hidden="true">
                      <span className="vsx-pocket-flap" />
                    </div>

                    <div className="vsx-lace-sheet">
                    <img
                      src="/landing/lace-letter-frame.webp"
                      alt="Papan renda surat rahasia"
                      className="vsx-lace-mat"
                      loading="lazy"
                    />
                    <div
                      ref={parchmentRef}
                      className="vsx-lace-parchment"
                      onWheel={() => {
                        const el = parchmentRef.current;
                        if (!el) return;
                        const atBottom = el.scrollHeight - el.clientHeight - el.scrollTop < 12;
                        userPausedAutoScrollRef.current = !atBottom;
                      }}
                      onTouchMove={() => {
                        const el = parchmentRef.current;
                        if (!el) return;
                        const atBottom = el.scrollHeight - el.clientHeight - el.scrollTop < 12;
                        userPausedAutoScrollRef.current = !atBottom;
                      }}
                      onClick={() => {
                        if (!isTypewriterDone) {
                          setTypewriterSkipped(true);
                          setTypedCount(letterBody.length);
                        }
                      }}
                    >
                      {!hasCustomLetter && (
                        <p className="vsx-lace-salutation">
                          To My Dearest {recipient || ""},
                        </p>
                      )}
                      <p
                        className="vsx-lace-body"
                        style={letterStyleToCss(letterStyle, "compact")}
                      >
                        {displayedLetter}
                        {!isTypewriterDone && envelopeOpened && (
                          <span className="vault-typewriter-cursor" aria-hidden="true">
                            |
                          </span>
                        )}
                      </p>
                      {!hasCustomLetter && isTypewriterDone && (
                        <div className="vsx-lace-signoff">
                          <span>With all my love, always yours,</span>
                          <strong>{sender || "Someone Special"}</strong>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
              </div>

              <div className="vsx-letter-actions">
                {envelopeOpened && !isTypewriterDone && (
                  <button
                    type="button"
                    className="vsx-text-btn"
                    onClick={() => {
                      setTypewriterSkipped(true);
                      setTypedCount(letterBody.length);
                    }}
                  >
                    Tampilkan semua tulisan →
                  </button>
                )}
                {envelopeOpened && isTypewriterDone && (
                  <button
                    type="button"
                    className="vsx-text-btn"
                    onClick={() => startLetterSequence()}
                  >
                    <RotateCcw size={13} aria-hidden="true" />
                    <span>Putar ulang amplop</span>
                  </button>
                )}
              </div>

              {audioQuote.trim() && isTypewriterDone && (
                <blockquote className="vsx-soft-quote">
                  <p>“{audioQuote.trim()}”</p>
                </blockquote>
              )}
            </section>

            {/* ── BAGIAN 2: PHOTOBOOTH STRIP 4-CUT (OTOMATIS MUNCUL SETELAH SURAT SELESAI) ── */}
            <section
              ref={photosSectionRef}
              data-story-section="photos"
              className={`vsx-section vsx-section-photos${photosRevealed ? " is-revealed" : " is-waiting"}`}
              aria-label="Photobooth Strip Kenangan"
            >
              <div className="vsx-section-head">
                <span className="vsx-step-tag">KENANGAN TERABADIKAN</span>
                <h3 className="vsx-section-title">Potongan Momen Kita</h3>
              </div>

              <div className="vsx-photobooth-stage">
                <span className="vsx-strip-deco d1" aria-hidden="true">
                  <Sparkles size={16} />
                </span>
                <span className="vsx-strip-deco d2" aria-hidden="true">
                  ✦
                </span>

                <PhotoboothStrip
                  photos={collagePhotos}
                  theme={effectiveTheme}
                  config={resolvedBoothConfig}
                  mode="display"
                  enableTilt
                  revealed={photosRevealed}
                  compact={mode === "demo"}
                  onPhotoClick={(idx) => setLightboxIdx(idx)}
                />
              </div>

              <div className="vsx-photo-actions">
                <button
                  type="button"
                  className="vsx-download-strip-btn"
                  onClick={() => void handleDownloadStrip()}
                  disabled={exportingStrip}
                >
                  <Download size={15} aria-hidden="true" />
                  <span>
                    {exportingStrip ? "Menyiapkan Strip PNG..." : "Simpan Strip Photobooth (PNG)"}
                  </span>
                </button>
                {exportMessage && (
                  <p className="vsx-export-status" role="status">
                    {exportMessage}
                  </p>
                )}
              </div>

              <p className="vsx-photo-hint">
                Ketuk setiap foto untuk memperbesar atau menyimpan resolusi penuh.
              </p>
            </section>

            {/* ── BAGIAN 3: VIDEO MEMOIR (KLIK MANUAL SAJA) ── */}
            {showVideoSection && (
              <section
                ref={videoSectionRef}
                data-story-section="video"
                className="vsx-section vsx-section-video"
                aria-label="Video Kenangan"
              >
                <div className="vsx-section-head">
                  <span className="vsx-step-tag">VIDEO MEMOIR</span>
                  <h3 className="vsx-section-title">Sebuah Rekaman Bergerak</h3>
                </div>

                <div className="vsx-video-card">
                  {mode === "demo" && videoMedia.url === "demo" ? (
                    <div
                      className={`vsx-video-poster-box${demoVideoPlaying ? " is-playing" : ""}`}
                    >
                      <img
                        src={demoVideoPoster}
                        alt="Pratinjau video kenangan"
                        className="vsx-video-poster-img"
                        loading="lazy"
                      />
                      <span className="vsx-video-scrim" aria-hidden="true" />
                      <span className="vsx-video-pill">MEMOIR · KLIK MANUAL</span>

                      <button
                        type="button"
                        className="vsx-video-play-btn"
                        onClick={() => {
                          if (!demoVideoPlaying) {
                            pauseAudioNow();
                            setDemoVideoPlaying(true);
                          } else {
                            setDemoVideoPlaying(false);
                          }
                        }}
                        aria-label={demoVideoPlaying ? "Jeda simulasi video" : "Putar video kenangan"}
                      >
                        {demoVideoPlaying ? <Pause size={22} /> : <Play size={22} />}
                      </button>

                      {demoVideoPlaying && (
                        <button
                          type="button"
                          className="vsx-video-mute-btn"
                          onClick={() => setDemoVideoMuted((m) => !m)}
                          aria-label={demoVideoMuted ? "Nyalakan suara" : "Bisukan suara"}
                        >
                          {demoVideoMuted ? <VolumeX size={15} /> : <Volume2 size={15} />}
                        </button>
                      )}

                      <div className="vsx-video-demo-progress" aria-hidden="true">
                        <span />
                      </div>
                    </div>
                  ) : !videoActivated ? (
                    <button
                      type="button"
                      className={`vsx-video-cover-btn${
                        isLandscapeVideo === true
                          ? " is-landscape"
                          : isLandscapeVideo === false
                            ? " is-portrait"
                            : ""
                      }`}
                      style={videoAspectRatio ? { aspectRatio: videoAspectRatio } : undefined}
                      onClick={handleActivateVideo}
                      aria-label="Ketuk untuk memutar video kenangan"
                    >
                      {videoMedia.url &&
                      videoMedia.type !== "youtube" &&
                      videoMedia.type !== "google_drive" ? (
                        <video
                          src={videoMedia.url.includes("#") ? videoMedia.url : `${videoMedia.url}#t=0.5`}
                          preload="metadata"
                          muted
                          playsInline
                          aria-hidden="true"
                          className="vsx-video-poster-img"
                          onLoadedMetadata={handleVideoMetadata}
                        />
                      ) : (
                        <img
                          src={demoVideoPoster || collagePhotos[0] || "/landing/polaroid-3.webp"}
                          alt="Sampul video kenangan"
                          className="vsx-video-poster-img"
                        />
                      )}
                      <span className="vsx-video-scrim" aria-hidden="true" />
                      <span className="vsx-video-pill">VIDEO MEMOIR</span>
                      <span className="vsx-video-play-circle">
                        <Play size={24} />
                      </span>
                      <span className="vsx-video-cover-label">
                        Ketuk untuk memutar video (suara latar akan dijeda otomatis)
                      </span>
                    </button>
                  ) : (videoMedia.type === "youtube" || videoMedia.type === "google_drive") &&
                    videoMedia.embedUrl ? (
                    <iframe
                      src={
                        videoMedia.type === "youtube"
                          ? `${videoMedia.embedUrl}&autoplay=1`
                          : videoMedia.embedUrl
                      }
                      title="Video Kenangan"
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                      allowFullScreen
                      className="vsx-video-iframe"
                    />
                  ) : (
                    <video
                      ref={videoElRef}
                      controls
                      playsInline
                      src={videoMedia.url}
                      className={`vsx-video-player${
                        isLandscapeVideo === true
                          ? " is-landscape"
                          : isLandscapeVideo === false
                            ? " is-portrait"
                            : ""
                      }`}
                      style={videoAspectRatio ? { aspectRatio: videoAspectRatio } : undefined}
                      onLoadedMetadata={handleVideoMetadata}
                      onPlay={pauseAudioNow}
                    >
                      Browser tidak mendukung pemutaran video.
                    </video>
                  )}

                  <p className="vsx-video-caption">
                    “Video hanya diputar saat kamu mengetuk tombol putar di atas.”
                  </p>
                </div>
              </section>
            )}

            {/* ── BAGIAN 4: PENUTUP & MENU PILIHAN ULANG ── */}
            <section className="vsx-section vsx-section-ending" aria-label="Pilih Ulang Bagian">
              <div className="vsx-ending-card">
                <span className="vsx-step-tag">AKHIR CERITA</span>
                <h3 className="vsx-ending-title">Ingin mengulang bagian mana?</h3>
                <p className="vsx-ending-sub">
                  Semua kenangan ini selalu terbuka untukmu kapan saja.
                </p>

                <div className="vsx-ending-grid">
                  <button
                    type="button"
                    className="vsx-ending-choice"
                    onClick={() => scrollToSection("letter")}
                  >
                    <Mail size={18} />
                    <span>Surat</span>
                  </button>
                  <button
                    type="button"
                    className="vsx-ending-choice"
                    onClick={() => scrollToSection("photos")}
                  >
                    <Camera size={18} />
                    <span>Foto</span>
                  </button>
                  {showVideoSection && (
                    <button
                      type="button"
                      className="vsx-ending-choice"
                      onClick={() => scrollToSection("video")}
                    >
                      <Film size={18} />
                      <span>Video</span>
                    </button>
                  )}
                  {hasDirectAudio && (
                    <button
                      type="button"
                      className="vsx-ending-choice"
                      onClick={toggleAudio}
                    >
                      {isPlaying ? <Pause size={18} /> : <Play size={18} />}
                      <span>{isPlaying ? "Jeda" : "Musik"}</span>
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  className="vsx-replay-opening-btn"
                  onClick={() => {
                    pauseAudioNow();
                    setStage("opening");
                    onStageChange?.("opening");
                    scrollContainerRef?.current?.scrollTo({ top: 0, behavior: "smooth" });
                    if (!scrollContainerRef?.current) {
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }
                  }}
                >
                  <RotateCcw size={13} aria-hidden="true" />
                  <span>Putar ulang dari tampilan pembuka</span>
                </button>
              </div>
            </section>

            {/* ── FLOATING BOTTOM DOCK ── */}
            <nav className="vsx-bottom-dock" aria-label="Navigasi cepat bagian kenangan">
              <button
                type="button"
                className={`vsx-dock-btn${activeSection === "letter" ? " is-active" : ""}`}
                onClick={() => scrollToSection("letter")}
              >
                <Mail size={15} />
                <span>Surat</span>
              </button>
              <button
                type="button"
                className={`vsx-dock-btn${activeSection === "photos" ? " is-active" : ""}`}
                onClick={() => scrollToSection("photos")}
              >
                <Camera size={15} />
                <span>Foto</span>
              </button>
              {showVideoSection && (
                <button
                  type="button"
                  className={`vsx-dock-btn${activeSection === "video" ? " is-active" : ""}`}
                  onClick={() => scrollToSection("video")}
                >
                  <Film size={15} />
                  <span>Video</span>
                </button>
              )}
            </nav>
          </div>
        )}

        {/* Photo Lightbox */}
        {lightboxIdx !== null && collagePhotos[lightboxIdx] && (
          <div
            className="vsx-lightbox"
            role="dialog"
            aria-modal="true"
            aria-label="Pratinjau foto"
            onClick={() => setLightboxIdx(null)}
          >
            <div className="vsx-lightbox-card" onClick={(e) => e.stopPropagation()}>
              <img
                src={collagePhotos[lightboxIdx]}
                alt={`Foto kenangan ${lightboxIdx + 1}`}
                style={activeFilterCss !== "none" ? { filter: activeFilterCss } : undefined}
              />
              <div className="vsx-lightbox-bar">
                <span>
                  Foto 0{lightboxIdx + 1} / 0{collagePhotos.length}
                </span>
                <div className="vsx-lightbox-btns">
                  {mode === "vault" && (
                    <a
                      href={collagePhotos[lightboxIdx]}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="vsx-lightbox-dl"
                    >
                      <Download size={14} />
                      <span>Simpan HD</span>
                    </a>
                  )}
                  <button
                    type="button"
                    className="vsx-lightbox-close"
                    onClick={() => setLightboxIdx(null)}
                  >
                    <Check size={14} />
                    <span>Tutup</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }
);

export default VaultStoryExperience;
