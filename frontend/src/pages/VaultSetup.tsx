import { lazy, Suspense, useEffect, useState, useRef, type DragEvent, type ChangeEvent, type FormEvent } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Cake,
  Camera,
  Check,
  Flower,
  Flower2,
  Gift,
  GraduationCap,
  ImagePlus,
  LayoutGrid,
  Mail,
  Palette,
  PartyPopper,
  ShieldCheck,
  Sparkles,
  Sticker,
  Type,
  Wine,
  type LucideIcon,
} from "lucide-react";
import BrandLogo from "@/components/BrandLogo";
import PhotoboothCameraModal from "@/components/PhotoboothCameraModal";
import PhotoboothStrip from "@/components/PhotoboothStrip";
import VaultExperience from "@/pages/VaultExperience";
import {
  fetchVaultSetup,
  fetchWhatsAppNumber,
  requestVaultSetupEmailOtp,
  saveVaultSetup,
  uploadVaultMedia,
  verifyVaultSetupEmailOtpResetSecret,
  verifyVaultSetupEmailOtpUnlock,
  type PreOrder,
  type VaultGroupItem,
} from "@/lib/api";
import { classifyMedia, parseSpotifyEmbedUrl, parseYouTubeEmbedUrl, parseGoogleDriveEmbedUrl } from "@/lib/media";
import { compressVaultPhoto, formatBytes, type CompressedImageResult } from "@/lib/imageCompression";
import { applyNoIndexMeta } from "@/lib/seo";
import { pageUrl } from "@/lib/site";
import {
  DEFAULT_LETTER_STYLE,
  DEFAULT_PHOTOBOOTH_CONFIG,
  DEFAULT_PHOTOBOOTH_THEME,
  DEFAULT_VAULT_HOOK,
  DEFAULT_VAULT_MOMENT,
  DEFAULT_VAULT_SKIN,
  LETTER_FONT_OPTIONS,
  LETTER_INK_TONES,
  LETTER_SIZE_OPTIONS,
  MAX_VAULT_PHOTOS,
  PHOTOBOOTH_EXTRA_COLORS,
  PHOTOBOOTH_FILTERS,
  PHOTOBOOTH_LAYOUTS,
  PHOTOBOOTH_PATTERNS,
  PHOTOBOOTH_STICKER_PACKS,
  PHOTOBOOTH_THEMES,
  VAULT_HOOKS,
  VAULT_MOMENTS,
  VAULT_SKINS,
  dpStatusLabel,
  getPhotoboothFilterCss,
  getPhotoboothTheme,
  getVaultMoment,
  getVaultSkin,
  letterStyleToCss,
  normalizeLetterStyle,
  normalizePhotoboothConfig,
  normalizePhotoboothTheme,
  normalizeVaultHook,
  normalizeVaultMoment,
  normalizeVaultSkin,
  type LetterAlignId,
  type LetterFontId,
  type LetterSizeId,
  type PhotoboothThemeId,
  type VaultHookId,
  type VaultLetterStyle,
  type VaultMomentId,
  type VaultPhotoboothConfig,
  type VaultSkinId,
} from "@/lib/vaultDesign";

const CelebrationHook = lazy(() => import("@/components/CelebrationHook"));

interface PhotoSlot {
  url: string;
  preview: string;
}

interface SlotProgress {
  percent: number;
  loaded: number;
  total: number;
}

const HOOK_ICONS: Record<VaultHookId, LucideIcon> = {
  cake: Cake,
  rose: Flower2,
  graduation: GraduationCap,
  "gift-box": Gift,
  bouquet: Flower,
  envelope: Mail,
  celebration: Wine,
  confetti: PartyPopper,
};

function emptyPhotoSlots(): PhotoSlot[] {
  return Array.from({ length: MAX_VAULT_PHOTOS }, () => ({ url: "", preview: "" }));
}

export default function VaultSetup() {
  const [orderId, setOrderId] = useState("");
  const [order, setOrder] = useState<PreOrder | null>(null);
  const [groupItems, setGroupItems] = useState<VaultGroupItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState("");
  const [dpRequired, setDpRequired] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  // Content states
  const [recipientName, setRecipientName] = useState("");
  const [senderName, setSenderName] = useState("");
  const [openingNote, setOpeningNote] = useState("");
  const [personalMessage, setPersonalMessage] = useState("");
  const [audioMessage, setAudioMessage] = useState("");
  const [photoSlots, setPhotoSlots] = useState<PhotoSlot[]>(emptyPhotoSlots);
  const [photoboothTheme, setPhotoboothTheme] = useState<PhotoboothThemeId>(DEFAULT_PHOTOBOOTH_THEME);
  const [photoboothConfig, setPhotoboothConfig] = useState<VaultPhotoboothConfig>(DEFAULT_PHOTOBOOTH_CONFIG);
  const [studioTab, setStudioTab] = useState<"layout" | "filter" | "frame" | "stickers" | "footer">("layout");
  const [cameraModalOpen, setCameraModalOpen] = useState(false);
  const [cameraInitialSlot, setCameraInitialSlot] = useState(1);
  const [letterStyle, setLetterStyle] = useState<VaultLetterStyle>(DEFAULT_LETTER_STYLE);
  const [audioUrl, setAudioUrl] = useState("");
  const [audioPreview, setAudioPreview] = useState("");
  const [audioDuration, setAudioDuration] = useState(0);
  const [audioSource, setAudioSource] = useState<"file" | "record" | "spotify">("file");
  const [spotifyUrl, setSpotifyUrl] = useState("");
  const [videoUrl, setVideoUrl] = useState("");
  const [videoPreview, setVideoPreview] = useState("");
  const [videoSource, setVideoSource] = useState<"file" | "youtube">("file");
  const [uploadingVideo, setUploadingVideo] = useState(false);

  // Celebration mode
  const [vaultMoment, setVaultMoment] = useState<VaultMomentId>(DEFAULT_VAULT_MOMENT);
  const [momentLabel, setMomentLabel] = useState("");
  const [vaultSkin, setVaultSkin] = useState<VaultSkinId>(DEFAULT_VAULT_SKIN);
  const [vaultHook, setVaultHook] = useState<VaultHookId>(DEFAULT_VAULT_HOOK);
  const [lockConfirmOpen, setLockConfirmOpen] = useState(false);

  // Browser voice recorder state
  const [recording, setRecording] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);

  // Upload & Save status
  const [uploadingAudio, setUploadingAudio] = useState(false);
  const [uploadingPhotoSlots, setUploadingPhotoSlots] = useState<Record<number, boolean>>({});
  const [compressingSlots, setCompressingSlots] = useState<Record<number, boolean>>({});
  const [slotProgress, setSlotProgress] = useState<Record<number, SlotProgress>>({});
  const [photoCompression, setPhotoCompression] = useState<CompressedImageResult | null>(null);
  const [audioProgress, setAudioProgress] = useState<SlotProgress>({ percent: 0, loaded: 0, total: 0 });
  const [videoProgress, setVideoProgress] = useState<SlotProgress>({ percent: 0, loaded: 0, total: 0 });
  const [saving, setSaving] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [saved, setSaved] = useState(false);
  const [secretClue, setSecretClue] = useState("");
  const [secretWord, setSecretWord] = useState("");
  const [secretWordConfirm, setSecretWordConfirm] = useState("");
  const [vaultLocked, setVaultLocked] = useState(false);
  const [vaultExpired, setVaultExpired] = useState(false);
  const [canEditVault, setCanEditVault] = useState(false);
  const [hasExistingSecretWord, setHasExistingSecretWord] = useState(false);
  const [hasCustomerEmail, setHasCustomerEmail] = useState(false);
  const [maskedEmail, setMaskedEmail] = useState("");
  const [lockedActionNotice, setLockedActionNotice] = useState("");

  // Email OTP modal state (unlock vault before completed / reset secret word anytime)
  const [otpModalPurpose, setOtpModalPurpose] = useState<null | "unlock_vault" | "reset_secret_word">(null);
  const [otpSending, setOtpSending] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [otpCooldown, setOtpCooldown] = useState(0);
  const [otpCode, setOtpCode] = useState("");
  const [otpBusy, setOtpBusy] = useState(false);
  const [otpError, setOtpError] = useState("");
  const [otpInfo, setOtpInfo] = useState("");
  const [resetClue, setResetClue] = useState("");
  const [resetWord, setResetWord] = useState("");
  const [resetWordConfirm, setResetWordConfirm] = useState("");

  const [previewModalOpen, setPreviewModalOpen] = useState(false);
  const [photoDragSlot, setPhotoDragSlot] = useState<number | null>(null);

  const activeLayoutMeta =
    PHOTOBOOTH_LAYOUTS.find(item => item.id === photoboothConfig.layout) || PHOTOBOOTH_LAYOUTS[1];
  const photos = photoSlots.slice(0, activeLayoutMeta.slots).map(slot => slot.url).filter(Boolean);
  const primaryPhotoPreview = photoSlots[0]?.preview || photoSlots[0]?.url || "";
  const activeTheme = getPhotoboothTheme(photoboothTheme);
  const activeFilterCss = getPhotoboothFilterCss(photoboothConfig.filter);

  const applyOrder = (result: Awaited<ReturnType<typeof fetchVaultSetup>>) => {
    if (!result.ok || !result.order) {
      setVaultExpired(Boolean(result.vaultExpired));
      setPageError(result.message || "Link tidak valid atau pesanan tidak ditemukan.");
      return;
    }
    setOrder(result.order);
    setGroupItems(Array.isArray(result.groupItems) ? result.groupItems : []);
    setVaultLocked(Boolean(result.vaultLocked));
    setDpRequired(Boolean(result.dpRequired));
    setCanEditVault(Boolean(result.canEditVault));
    setHasExistingSecretWord(Boolean(result.hasSecretWord));
    setHasCustomerEmail(Boolean(result.hasCustomerEmail));
    setMaskedEmail(result.maskedEmail || "");
    setOtpCooldown(result.emailOtpCooldown || 0);
    setRecipientName(result.order.recipient_name || "");
    setSenderName(result.order.sender_name || result.order.customer_name || "");
    setOpeningNote(result.order.vault_opening_note || "");
    setPersonalMessage(result.order.personal_message || "");
    setAudioMessage(result.order.vault_audio_message || "");
    setSecretClue(result.order.vault_secret_clue || "");
    setSecretWord("");
    setSecretWordConfirm("");

    const savedPhotos = Array.isArray(result.order.vault_photos) ? result.order.vault_photos : [];
    const merged = [...savedPhotos];
    if (merged.length === 0 && result.order.foto_vault) merged.push(result.order.foto_vault);
    setPhotoSlots(
      Array.from({ length: MAX_VAULT_PHOTOS }, (_, index) => {
        const url = merged[index] || "";
        return { url, preview: url };
      })
    );
    setPhotoboothTheme(normalizePhotoboothTheme(result.order.vault_photobooth_theme));
    setPhotoboothConfig(normalizePhotoboothConfig(result.order.vault_photobooth_config));
    setLetterStyle(normalizeLetterStyle(result.order.vault_letter_style));
    setVaultMoment(normalizeVaultMoment(result.order.vault_moment) ?? DEFAULT_VAULT_MOMENT);
    setMomentLabel(result.order.vault_moment_label || "");
    setVaultSkin(normalizeVaultSkin(result.order.vault_skin));
    setVaultHook(normalizeVaultHook(result.order.vault_hook_id));

    const existingAudioUrl = result.order.audio_url || "";
    if (classifyMedia(existingAudioUrl).type === "spotify") {
      setAudioSource("spotify");
      setSpotifyUrl(existingAudioUrl);
      setAudioUrl("");
      setAudioPreview("");
      setAudioDuration(0);
    } else {
      setAudioSource("file");
      setSpotifyUrl("");
      setAudioUrl(existingAudioUrl);
      setAudioPreview(existingAudioUrl);
      setAudioDuration(result.order.audio_durasi || 0);
    }
    const existingVideoUrl = result.order.video_url || "";
    setVideoUrl(existingVideoUrl);
    setVideoPreview(existingVideoUrl);
    setVideoSource(
      parseYouTubeEmbedUrl(existingVideoUrl) || parseGoogleDriveEmbedUrl(existingVideoUrl)
        ? "youtube"
        : "file"
    );
    // Angka PIN tidak dikirim ke browser setup. Jika vault sudah dikunci,
    // RPC hanya mengembalikan PIN sekali saat penyimpanan berhasil.
  };

  useEffect(() => {
    applyNoIndexMeta("Vault Setup — A Chapter");
    const params = new URLSearchParams(window.location.search);
    const id = params.get("order")?.trim() || params.get("token")?.trim() || params.get("id")?.trim() || "";
    setOrderId(id);
    if (!id) {
      setPageError("Link tidak valid atau pesanan tidak ditemukan.");
      setLoading(false);
      return;
    }

    let active = true;
    fetchVaultSetup(id)
      .then(result => {
        if (active) applyOrder(result);
      })
      .catch(error => {
        if (active) setPageError(error instanceof Error ? error.message : "Link tidak valid atau pesanan tidak ditemukan.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (otpCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setOtpCooldown(prev => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [otpCooldown]);

  const openOtpModal = (purpose: "unlock_vault" | "reset_secret_word") => {
    setOtpModalPurpose(purpose);
    setOtpSent(false);
    setOtpCode("");
    setOtpError("");
    setOtpInfo("");
    setResetClue(secretClue || order?.vault_secret_clue || "");
    setResetWord("");
    setResetWordConfirm("");
  };

  const handleRequestEmailOtp = async () => {
    if (!orderId || !otpModalPurpose || otpSending || otpCooldown > 0) return;
    setOtpSending(true);
    setOtpError("");
    setOtpInfo("");
    try {
      const res = await requestVaultSetupEmailOtp(orderId, otpModalPurpose);
      if (!res.ok) {
        setOtpError(res.message);
        if (res.cooldownSeconds && res.cooldownSeconds > 0) {
          setOtpCooldown(res.cooldownSeconds);
        }
        return;
      }
      setOtpSent(true);
      if (res.maskedEmail) setMaskedEmail(res.maskedEmail);
      setOtpCooldown(res.cooldownSeconds || 60);
      setOtpInfo(res.message);
    } catch (err) {
      setOtpError(err instanceof Error ? err.message : "Gagal mengirim kode OTP ke email.");
    } finally {
      setOtpSending(false);
    }
  };

  const handleConfirmEmailOtp = async (event: FormEvent) => {
    event.preventDefault();
    if (!orderId || !otpModalPurpose || otpBusy) return;

    const cleanOtp = otpCode.replace(/\D/g, "");
    if (!/^\d{6}$/.test(cleanOtp)) {
      setOtpError("Masukkan 6 digit kode OTP yang dikirim ke email Anda.");
      return;
    }

    if (otpModalPurpose === "unlock_vault") {
      setOtpBusy(true);
      setOtpError("");
      try {
        const res = await verifyVaultSetupEmailOtpUnlock(orderId, cleanOtp);
        if (!res.ok) {
          setOtpError(res.message);
          return;
        }
        setOtpModalPurpose(null);
        setVaultLocked(false);
        setSaved(false);
        setLockedActionNotice("");
        const refreshed = await fetchVaultSetup(orderId);
        if (refreshed.ok) applyOrder(refreshed);
        setGroupItems(prev =>
          prev.map(item =>
            item.id === order?.id || item.vault_setup_token === orderId
              ? { ...item, vault_locked: false }
              : item
          )
        );
      } catch (err) {
        setOtpError(err instanceof Error ? err.message : "Gagal memverifikasi kode OTP.");
      } finally {
        setOtpBusy(false);
      }
      return;
    }

    const cleanClue = resetClue.trim();
    const normWord = resetWord.trim().toLowerCase().replace(/\s+/g, " ");
    const normConfirm = resetWordConfirm.trim().toLowerCase().replace(/\s+/g, " ");
    const wordCount = normWord ? normWord.split(" ").filter(Boolean).length : 0;

    if (cleanClue.length < 3) {
      setOtpError("Tuliskan pertanyaan petunjuk (clue) minimal 3 karakter.");
      return;
    }
    if (normWord.length < 4 || normWord.length > 60 || wordCount > 3) {
      setOtpError("Kata unik baru harus 4–60 karakter dan maksimal 3 kata.");
      return;
    }
    if (normWord !== normConfirm) {
      setOtpError("Ulangi kata unik baru belum sama.");
      return;
    }

    setOtpBusy(true);
    setOtpError("");
    try {
      const res = await verifyVaultSetupEmailOtpResetSecret(orderId, {
        otp_code: cleanOtp,
        vault_secret_clue: cleanClue,
        vault_secret_word: normWord,
      });
      if (!res.ok) {
        setOtpError(res.message);
        return;
      }
      const nextClue = res.secretClue || cleanClue;
      setSecretClue(nextClue);
      setHasExistingSecretWord(true);
      setOrder(prev => (prev ? { ...prev, vault_secret_clue: nextClue } : prev));
      setOtpModalPurpose(null);
      setLockedActionNotice("Kata Unik & pertanyaan petunjuk berhasil diperbarui via OTP Email.");
    } catch (err) {
      setOtpError(err instanceof Error ? err.message : "Gagal memperbarui Kata Unik.");
    } finally {
      setOtpBusy(false);
    }
  };

  const switchToGroupItem = async (targetToken: string) => {
    const cleanToken = targetToken.trim();
    if (!cleanToken || cleanToken === orderId || saving || loading) return;
    setLoading(true);
    setPageError("");
    setUploadError("");
    setSaved(false);
    setLockConfirmOpen(false);
    setPreviewModalOpen(false);
    setOrderId(cleanToken);
    try {
      const nextUrl = `${window.location.pathname}?token=${encodeURIComponent(cleanToken)}`;
      window.history.replaceState(null, "", nextUrl);
      const result = await fetchVaultSetup(cleanToken);
      applyOrder(result);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (error) {
      setPageError(error instanceof Error ? error.message : "Gagal membuka Memory Vault karya tersebut.");
    } finally {
      setLoading(false);
    }
  };

  const refreshDpStatus = async () => {
    if (!orderId || refreshing) return;
    setRefreshing(true);
    setUploadError("");
    try {
      const result = await fetchVaultSetup(orderId);
      applyOrder(result);
      if (result.ok && !result.dpRequired) {
        setPageError("");
      }
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : "Gagal memeriksa status konfirmasi DP.");
    } finally {
      setRefreshing(false);
    }
  };

  const photoSlotsRef = useRef(photoSlots);
  useEffect(() => {
    photoSlotsRef.current = photoSlots;
  }, [photoSlots]);

  const [whatsappNumber, setWhatsappNumber] = useState("62818575645");
  useEffect(() => {
    fetchWhatsAppNumber()
      .then((num) => {
        const clean = String(num || "").replace(/\D/g, "");
        if (clean) setWhatsappNumber(clean);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    return () => {
      photoSlotsRef.current.forEach(slot => {
        if (slot.preview.startsWith("blob:")) URL.revokeObjectURL(slot.preview);
      });
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
        try {
          mediaRecorderRef.current.stream.getTracks().forEach((track) => track.stop());
          mediaRecorderRef.current.stop();
        } catch {
          // ignore cleanup error
        }
      }
    };
  }, []);

  useEffect(() => {
    return () => {
      if (audioPreview.startsWith("blob:")) URL.revokeObjectURL(audioPreview);
    };
  }, [audioPreview]);

  useEffect(() => {
    return () => {
      if (videoPreview.startsWith("blob:")) URL.revokeObjectURL(videoPreview);
    };
  }, [videoPreview]);

  // Audio Recording Handlers with Cross-Browser Compatibility
  const startRecording = async () => {
    setUploadError("");
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        setUploadError("Browser ini tidak mendukung perekaman langsung. Gunakan Chrome, Safari, atau Edge versi terbaru.");
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredMime =
        typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
          ? "audio/webm;codecs=opus"
          : typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported("audio/webm")
            ? "audio/webm"
            : typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported("audio/mp4")
              ? "audio/mp4"
              : "";
      const mediaRecorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);
      mediaRecorderRef.current = mediaRecorder;
      audioChunksRef.current = [];

      mediaRecorder.ondataavailable = e => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };

      mediaRecorder.onstop = () => {
        const actualType = mediaRecorder.mimeType || "audio/webm";
        const cleanType = actualType.split(";")[0];
        const ext = cleanType.includes("mp4") ? "m4a" : "webm";
        const audioBlob = new Blob(audioChunksRef.current, { type: cleanType });
        const file = new File([audioBlob], `voicenote-${Date.now()}.${ext}`, { type: cleanType });
        void uploadFile(file, "audio");
        stream.getTracks().forEach(t => t.stop());
      };

      mediaRecorder.start();
      setRecording(true);
      setRecordingTime(0);
      timerRef.current = window.setInterval(() => {
        setRecordingTime(t => t + 1);
      }, 1000);
    } catch (error) {
      const name = error instanceof DOMException ? error.name : "";
      if (name === "NotAllowedError" || name === "SecurityError") {
        setUploadError(
          "Izin mikrofon ditolak. Klik ikon 🔒 / mikrofon di address bar browser, pilih \"Izinkan\", lalu muat ulang halaman ini."
        );
      } else if (name === "NotFoundError" || name === "OverconstrainedError") {
        setUploadError("Mikrofon tidak ditemukan. Pastikan perangkat memiliki mikrofon yang aktif.");
      } else {
        setUploadError("Tidak dapat mengakses mikrofon browser. Pastikan izin mikrofon telah aktif.");
      }
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && recording) {
      mediaRecorderRef.current.stop();
      setRecording(false);
      if (timerRef.current) clearInterval(timerRef.current);
    }
  };

  const inferMediaMime = (file: File, type: "photo" | "audio" | "video"): string => {
    const rawType = (file.type || "").toLowerCase().trim();
    if (rawType && rawType !== "application/octet-stream") return rawType;

    const ext = file.name.slice(file.name.lastIndexOf(".") + 1).toLowerCase();
    const map: Record<string, string> = {
      mp4: "video/mp4",
      mov: "video/quicktime",
      webm: "video/webm",
      m4v: "video/x-m4v",
      "3gp": "video/3gpp",
      mp3: "audio/mpeg",
      m4a: "audio/mp4",
      wav: "audio/wav",
      ogg: "audio/ogg",
      aac: "audio/aac",
      jpg: "image/jpeg",
      jpeg: "image/jpeg",
      png: "image/png",
      webp: "image/webp",
    };
    if (map[ext]) return map[ext];
    if (type === "video") return "video/mp4";
    if (type === "audio") return "audio/mpeg";
    return "image/jpeg";
  };

  const resolveStoragePhotoSlot = (targetSlot: number, reserved?: Set<number>): number => {
    const usedByOthers = new Set<number>(reserved);
    photoSlots.forEach((item, idx) => {
      if (idx === targetSlot - 1 || !item.url) return;
      const match = item.url.match(/polaroid-(\d+)\./i);
      if (match) usedByOthers.add(Number(match[1]));
    });
    if (!usedByOthers.has(targetSlot)) {
      reserved?.add(targetSlot);
      return targetSlot;
    }
    for (let candidate = 1; candidate <= MAX_VAULT_PHOTOS; candidate++) {
      if (!usedByOthers.has(candidate)) {
        reserved?.add(candidate);
        return candidate;
      }
    }
    reserved?.add(targetSlot);
    return targetSlot;
  };

  const uploadFile = async (
    file: File,
    type: "photo" | "audio" | "video",
    slot = 1,
    reservedStorageSlots?: Set<number>
  ) => {
    const isPhoto = type === "photo";
    const isAudio = type === "audio";
    const isVideo = type === "video";
    const clearUploading = isPhoto
      ? () => setUploadingPhotoSlots(prev => ({ ...prev, [slot]: false }))
      : () => undefined;
    const setPreview = isPhoto ? null : isAudio ? setAudioPreview : setVideoPreview;
    const setUrl = isPhoto ? null : isAudio ? setAudioUrl : setVideoUrl;
    const maxSize = isPhoto ? 10 * 1024 * 1024 : isAudio ? 25 * 1024 * 1024 : 50 * 1024 * 1024;
    const resolvedType = inferMediaMime(file, type);
    const ext = file.name.slice(file.name.lastIndexOf(".") + 1).toLowerCase();

    const allowedPhotoTypes = ["image/jpeg", "image/png", "image/webp"];
    const allowedAudioTypes = ["audio/mpeg", "audio/mp4", "audio/x-m4a", "audio/ogg", "audio/wav", "audio/webm", "audio/aac"];
    const allowedVideoTypes = ["video/mp4", "video/webm", "video/quicktime", "video/x-m4v", "video/3gpp"];

    const isFormatValid = isPhoto
      ? allowedPhotoTypes.includes(resolvedType) || file.type.startsWith("image/") || ["jpg", "jpeg", "png", "webp"].includes(ext)
      : isAudio
        ? allowedAudioTypes.includes(resolvedType) || file.type.startsWith("audio/") || ["mp3", "m4a", "wav", "ogg", "aac", "webm"].includes(ext)
        : allowedVideoTypes.includes(resolvedType) || file.type.startsWith("video/") || ["mp4", "mov", "webm", "m4v", "3gp"].includes(ext);

    setUploadError("");
    if (!isFormatValid) {
      setUploadError(
        isPhoto
          ? "Gunakan foto JPG, PNG, atau WebP."
          : isAudio
            ? "Format audio belum didukung (.mp3, .m4a, .wav, .webm)."
            : "Format video belum didukung (.mp4, .mov, .webm, .m4v)."
      );
      return;
    }
    if (file.size > maxSize) {
      setUploadError(
        isVideo
          ? "Ukuran video maksimal 50 MB. Disarankan video kenangan durasi 15–60 detik atau kompres terlebih dahulu."
          : `Ukuran file maksimal ${isPhoto ? "10 MB" : "25 MB"}.`
      );
      return;
    }
    if (!orderId) return;

    let fileToUpload = file;
    if (!file.type || file.type === "application/octet-stream") {
      try {
        fileToUpload = new File([file], file.name, { type: resolvedType });
      } catch {
        // Abaikan jika konstruktor File tidak didukung
      }
    }
    if (isPhoto) {
      setCompressingSlots(prev => ({ ...prev, [slot]: true }));
      try {
        const compressed = await compressVaultPhoto(file);
        fileToUpload = compressed.file;
        if (compressed.didCompress) setPhotoCompression(compressed);
      } finally {
        setCompressingSlots(prev => ({ ...prev, [slot]: false }));
      }
      if (fileToUpload.size > maxSize) {
        setUploadError("Foto masih terlalu besar setelah dioptimalkan. Gunakan foto dengan ukuran lebih kecil.");
        return;
      }
    }

    const localPreview = URL.createObjectURL(file);
    if (isPhoto) {
      setPhotoSlots(prev =>
        prev.map((item, index) => (index === slot - 1 ? { ...item, preview: localPreview } : item))
      );
    } else if (setPreview) {
      setPreview(localPreview);
    }

    if (isPhoto) setUploadingPhotoSlots(prev => ({ ...prev, [slot]: true }));
    else if (isAudio) setUploadingAudio(true);
    else setUploadingVideo(true);
    const progressSetter = isPhoto
      ? (info: SlotProgress) => setSlotProgress(prev => ({ ...prev, [slot]: info }))
      : isAudio
        ? setAudioProgress
        : setVideoProgress;
    progressSetter({ percent: 0, loaded: 0, total: fileToUpload.size });

    const storageSlot = isPhoto ? resolveStoragePhotoSlot(slot, reservedStorageSlots) : 1;
    try {
      const url = await uploadVaultMedia(
        orderId,
        type,
        fileToUpload,
        (progress) => {
          progressSetter({
            percent: progress.percent,
            loaded: progress.loadedBytes,
            total: progress.totalBytes,
          });
        },
        storageSlot
      );
      // Cache-buster: path storage bersifat tetap (polaroid-1.webp, dst).
      // Tanpa parameter unik, browser/CDN akan menampilkan berkas lama saat pelanggan mengganti media.
      const freshUrl = /^https?:/i.test(url)
        ? `${url}${url.includes("?") ? "&" : "?"}v=${Date.now()}`
        : url;
      if (isPhoto) {
        setPhotoSlots(prev =>
          prev.map((item, index) => (index === slot - 1 ? { url: freshUrl, preview: freshUrl } : item))
        );
      } else if (setUrl) {
        setUrl(freshUrl);
        if (setPreview) setPreview(freshUrl);
      }
      if (isAudio) {
        const audio = new Audio(freshUrl);
        audio.addEventListener("loadedmetadata", () => {
          if (Number.isFinite(audio.duration)) setAudioDuration(Math.round(audio.duration));
        }, { once: true });
      }
    } catch (error) {
      if (isPhoto) {
        setPhotoSlots(prev =>
          prev.map((item, index) => (index === slot - 1 ? { ...item, preview: item.url } : item))
        );
      } else if (setPreview) {
        setPreview(isAudio ? audioUrl : videoUrl);
      }
      setUploadError(error instanceof Error ? error.message : "Gagal mengunggah file.");
    } finally {
      clearUploading();
      if (!isPhoto) {
        if (isAudio) setUploadingAudio(false);
        else setUploadingVideo(false);
      }
    }
  };

  const handlePhotoChange = (slot: number) => (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) void uploadFile(file, "photo", slot);
    event.target.value = "";
  };

  const handleBatchPhotoUpload = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    if (files.length === 0) return;

    const maxSlots = activeLayoutMeta.slots;
    const emptySlots: number[] = [];
    for (let i = 1; i <= maxSlots; i++) {
      if (!photoSlots[i - 1]?.url && !photoSlots[i - 1]?.preview) {
        emptySlots.push(i);
      }
    }
    const targetOrder =
      emptySlots.length > 0
        ? emptySlots
        : Array.from({ length: maxSlots }, (_, idx) => idx + 1);

    const reserved = new Set<number>();
    files.slice(0, targetOrder.length).forEach((file, idx) => {
      void uploadFile(file, "photo", targetOrder[idx], reserved);
    });
  };

  const swapPhotoSlots = (slotA: number, slotB: number) => {
    if (slotA < 1 || slotB < 1 || slotA > MAX_VAULT_PHOTOS || slotB > MAX_VAULT_PHOTOS) return;
    setPhotoSlots(prev => {
      const next = [...prev];
      const temp = next[slotA - 1];
      next[slotA - 1] = next[slotB - 1];
      next[slotB - 1] = temp;
      return next;
    });
  };

  const openCameraAtSlot = (slot?: number) => {
    const firstEmpty =
      Array.from({ length: activeLayoutMeta.slots }, (_, idx) => idx + 1).find(
        s => !photoSlots[s - 1]?.preview && !photoSlots[s - 1]?.url
      ) || 1;
    setCameraInitialSlot(slot ?? firstEmpty);
    setCameraModalOpen(true);
  };

  const updatePhotoboothConfig = <K extends keyof VaultPhotoboothConfig>(
    key: K,
    value: VaultPhotoboothConfig[K]
  ) => {
    setPhotoboothConfig(prev => ({ ...prev, [key]: value }));
  };

  const handleDropPhoto = (slot: number) => (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    setPhotoDragSlot(null);
    const file = event.dataTransfer.files[0];
    if (file) void uploadFile(file, "photo", slot);
  };

  const removePhotoSlot = (slot: number) => {
    setPhotoSlots(prev =>
      prev.map((item, index) => (index === slot - 1 ? { url: "", preview: "" } : item))
    );
  };

  const handleAudioChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) void uploadFile(file, "audio");
    event.target.value = "";
  };

  const handleVideoChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) void uploadFile(file, "video");
    event.target.value = "";
  };

  const handleDropVideo = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    const file = event.dataTransfer.files[0];
    if (file) void uploadFile(file, "video");
  };

  const updateLetterStyle = <K extends keyof VaultLetterStyle>(key: K, value: VaultLetterStyle[K]) => {
    setLetterStyle(prev => ({ ...prev, [key]: value }));
  };

  const normalizedSecretWord = secretWord.trim().toLowerCase().replace(/\s+/g, " ");
  const secretWordCount = normalizedSecretWord ? normalizedSecretWord.split(" ").filter(Boolean).length : 0;
  const normalizedSecretConfirm = secretWordConfirm.trim().toLowerCase().replace(/\s+/g, " ");

  const validateForLock = (): boolean => {
    if (photos.length === 0) {
      setUploadError("Unggah minimal satu foto untuk kolase kenangan Anda.");
      return false;
    }
    if (vaultMoment === "custom" && !momentLabel.trim()) {
      setUploadError("Tuliskan nama momen custom, misalnya “Perpisahan SMA”.");
      return false;
    }
    if (secretClue.trim().length < 3) {
      setUploadError("Tuliskan pertanyaan petunjuk (clue) minimal 3 karakter agar penerima tahu jawabannya.");
      return false;
    }
    const mustValidateSecretWord = !hasExistingSecretWord || normalizedSecretWord.length > 0 || normalizedSecretConfirm.length > 0;
    if (mustValidateSecretWord) {
      if (normalizedSecretWord.length < 4 || normalizedSecretWord.length > 60) {
        setUploadError("Kata unik wajib terdiri dari 4–60 karakter.");
        return false;
      }
      if (secretWordCount > 3) {
        setUploadError("Kata unik maksimal 3 kata agar mudah diingat dan diketik penerima.");
        return false;
      }
      if (normalizedSecretConfirm !== normalizedSecretWord) {
        setUploadError("Ulangi kata unik belum sama. Periksa kembali kedua kolom.");
        return false;
      }
    }
    if (audioSource === "spotify" && spotifyUrl.trim() && !parseSpotifyEmbedUrl(spotifyUrl)) {
      setUploadError("Periksa kembali link Spotify. Gunakan tautan track, album, atau playlist yang valid.");
      return false;
    }
    setUploadError("");
    return true;
  };

  const handleSave = (event: FormEvent) => {
    event.preventDefault();
    if (!orderId || isBusy) return;
    if (!validateForLock()) return;
    setLockConfirmOpen(true);
  };

  const performSave = async () => {
    if (!orderId || saving) return;
    setSaving(true);
    setUploadError("");
    try {
      const result = await saveVaultSetup(orderId, {
        recipient_name: recipientName.trim(),
        sender_name: senderName.trim(),
        vault_opening_note: openingNote.trim(),
        personal_message: personalMessage,
        foto_vault: photos[0] || "",
        vault_photos: photos,
        vault_photobooth_theme: photoboothTheme,
        vault_photobooth_config: photoboothConfig as unknown as Record<string, unknown>,
        vault_letter_style: letterStyle as unknown as Record<string, unknown>,
        vault_moment: vaultMoment,
        vault_moment_label: vaultMoment === "custom" ? momentLabel.trim() : "",
        vault_skin: vaultSkin,
        vault_hook_id: vaultHook,
        audio_url: audioSource === "spotify" ? spotifyUrl.trim() : audioUrl,
        audio_durasi: audioSource === "spotify" ? 0 : audioDuration,
        vault_audio_message: audioMessage,
        video_url: order?.video_addon ? videoUrl.trim() : "",
        vault_secret_clue: secretClue.trim(),
        vault_secret_word: normalizedSecretWord,
      });
      if (!result.ok) {
        if (result.expired) {
          setLockConfirmOpen(false);
          setVaultExpired(true);
          setPageError(result.message);
          return;
        }
        if (result.locked) {
          setLockConfirmOpen(false);
          setVaultLocked(true);
          return;
        }
        if (result.dpRequired) {
          setLockConfirmOpen(false);
          setDpRequired(true);
          return;
        }
        throw new Error(result.message);
      }
      setLockConfirmOpen(false);
      setVaultLocked(true);
      setSaved(true);
      if (result.authMode === "passphrase" || normalizedSecretWord) {
        setHasExistingSecretWord(true);
      }
      setSecretWord("");
      setSecretWordConfirm("");
      setOrder(prev =>
        prev
          ? {
              ...prev,
              recipient_name: recipientName.trim() || prev.recipient_name,
              sender_name: senderName.trim() || prev.sender_name,
              vault_opening_note: openingNote.trim(),
              vault_secret_clue: result.secretClue || secretClue.trim(),
            }
          : prev
      );
      setGroupItems(prev =>
        prev.map(item =>
          item.id === order?.id || item.vault_setup_token === orderId
            ? { ...item, vault_locked: true, vault_submitted_at: new Date().toISOString() }
            : item
        )
      );
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : "Gagal menyimpan Memory Vault.");
    } finally {
      setSaving(false);
    }
  };

  const chooseMoment = (id: VaultMomentId) => {
    setVaultMoment(id);
    const option = VAULT_MOMENTS.find(moment => moment.id === id);
    if (option) setVaultHook(option.defaultHook);
  };

  const momentOption = getVaultMoment(vaultMoment) || VAULT_MOMENTS[0];
  const skinOption = getVaultSkin(vaultSkin);
  const hookOption = VAULT_HOOKS.find(hook => hook.id === vaultHook) || VAULT_HOOKS[0];
  const HookEmblem = HOOK_ICONS[vaultHook] || Gift;

  const orderLabel = order?.order_number || order?.id || orderId;
  const spotifyEmbedPreviewUrl = parseSpotifyEmbedUrl(spotifyUrl);
  const isBusy =
    saving ||
    uploadingAudio ||
    uploadingVideo ||
    Object.values(uploadingPhotoSlots).some(Boolean) ||
    Object.values(compressingSlots).some(Boolean);

  const whatsappHelpUrl = `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(
    `Halo A Chapter Concierge, saya ingin menanyakan status konfirmasi DP 50% manual untuk pesanan #${orderLabel}.`
  )}`;

  const lockedGroupCount = groupItems.filter(item => item.vault_locked).length;
  const nextPendingGroupItem = groupItems.find(
    item => !item.vault_locked && item.id !== order?.id && item.vault_setup_token !== orderId
  );

  const renderGroupSwitcher = () => {
    if (groupItems.length <= 1) return null;
    return (
      <section
        aria-label="Daftar karya dalam pesanan ini"
        style={{
          marginBottom: "1.25rem",
          padding: "1rem 1.15rem",
          borderRadius: "16px",
          border: "1px solid rgba(107, 31, 42, 0.22)",
          background: "linear-gradient(180deg, rgba(255, 252, 247, 0.96), rgba(249, 241, 231, 0.94))",
          boxShadow: "0 10px 26px rgba(58, 22, 27, 0.06)",
        }}
      >
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "0.5rem",
            marginBottom: "0.75rem",
          }}
        >
          <div>
            <span
              style={{
                display: "block",
                fontSize: "0.68rem",
                fontWeight: 700,
                letterSpacing: "0.14em",
                textTransform: "uppercase",
                color: "#7a2c38",
              }}
            >
              PESANAN MULTI-KARYA {order?.group_number ? `· #${order.group_number}` : ""}
            </span>
            <strong style={{ fontSize: "0.95rem", color: "#2d161a" }}>
              {groupItems.length} Karya = {groupItems.length} QR Memory Vault Terpisah
            </strong>
          </div>
          <span
            style={{
              fontSize: "0.78rem",
              fontWeight: 600,
              padding: "0.28rem 0.7rem",
              borderRadius: "999px",
              background: lockedGroupCount === groupItems.length ? "#e7f5ec" : "#f5e9e2",
              color: lockedGroupCount === groupItems.length ? "#1f6a3c" : "#6b1f2a",
            }}
          >
            {lockedGroupCount} / {groupItems.length} Vault Selesai
          </span>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(185px, 1fr))",
            gap: "0.55rem",
          }}
        >
          {groupItems.map((item) => {
            const isCurrent = item.id === order?.id || item.vault_setup_token === orderId;
            return (
              <button
                key={item.id}
                type="button"
                disabled={loading || saving || isCurrent}
                onClick={() => void switchToGroupItem(item.vault_setup_token)}
                style={{
                  textAlign: "left",
                  padding: "0.68rem 0.85rem",
                  borderRadius: "12px",
                  border: isCurrent
                    ? "1.8px solid #6b1f2a"
                    : item.vault_locked
                      ? "1px solid rgba(31, 106, 60, 0.35)"
                      : "1px solid rgba(107, 31, 42, 0.18)",
                  background: isCurrent
                    ? "#6b1f2a"
                    : item.vault_locked
                      ? "rgba(231, 245, 236, 0.7)"
                      : "#ffffff",
                  color: isCurrent ? "#fbf1e4" : "#2d161a",
                  cursor: isCurrent ? "default" : "pointer",
                  display: "flex",
                  flexDirection: "column",
                  gap: "0.2rem",
                  transition: "transform 0.15s ease, border-color 0.15s ease",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.4rem" }}>
                  <span style={{ fontSize: "0.72rem", fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", opacity: isCurrent ? 0.9 : 0.72 }}>
                    Karya {item.group_item_index} / {groupItems.length}
                  </span>
                  <span
                    style={{
                      fontSize: "0.68rem",
                      fontWeight: 700,
                      padding: "0.12rem 0.45rem",
                      borderRadius: "999px",
                      background: isCurrent
                        ? "rgba(251, 241, 228, 0.18)"
                        : item.vault_locked
                          ? "rgba(31, 106, 60, 0.15)"
                          : "rgba(107, 31, 42, 0.1)",
                      color: isCurrent ? "#fbf1e4" : item.vault_locked ? "#1f6a3c" : "#6b1f2a",
                    }}
                  >
                    {item.vault_locked ? "✓ Selesai" : isCurrent ? "Sedang diisi" : "Belum diisi"}
                  </span>
                </div>
                <strong style={{ fontSize: "0.84rem", lineHeight: 1.25 }}>
                  {item.product_name || "Karya A Chapter"}
                </strong>
                {(item.nuansa || item.inisial) && (
                  <span style={{ fontSize: "0.72rem", opacity: isCurrent ? 0.86 : 0.68 }}>
                    {[item.nuansa, item.inisial ? `Inisial ${item.inisial}` : ""].filter(Boolean).join(" · ")}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </section>
    );
  };

  return (
    <main className="vault-setup-page public-v2">
      <div className="vault-setup-container">
        {/* Atelier Header */}
        <header className="vault-setup-header">
          <a href={pageUrl("/")} aria-label="A Chapter" className="logo-link">
            <BrandLogo />
          </a>
          <span className="vault-setup-kicker">ATELIER PRIVATE SENDER CONSOLE</span>
          <h1 className="vault-setup-main-title">Configure Memory Vault</h1>
          <p className="vault-setup-lead">
            Siapkan konten kenangan rahasia yang akan terbuka saat penerima kado memindai Smart-QR pada karya botani Anda.
          </p>
        </header>

        {loading ? (
          <div className="vault-setup-skeleton" aria-live="polite" aria-busy="true">
            <span className="sr-only">Membuka ruang konfigurasi kenangan atelier...</span>
            {[0, 1, 2].map(card => (
              <section className="vault-skeleton-card" key={card} aria-hidden="true">
                <span className="vault-skeleton-line is-title" />
                <span className="vault-skeleton-line" />
                <span className="vault-skeleton-line is-short" />
                <span className="vault-skeleton-block" />
              </section>
            ))}
          </div>
        ) : pageError || !order ? (
          <section className="vault-setup-card text-center" role="alert">
            <div className="vault-setup-empty-icon" aria-hidden="true">🌿</div>
            <h2 className="vault-setup-card-title">
              {vaultExpired ? "Link Konfigurasi Kedaluwarsa" : "Link Tidak Valid atau Pesanan Dibatalkan"}
            </h2>
            <p className="vault-setup-hint">
              {vaultExpired
                ? "Masa berlaku tautan ini sudah habis. Hubungi kurator A Chapter melalui WhatsApp untuk mendapatkan tautan baru."
                : "Periksa kembali tautan yang dikirimkan oleh atelier A Chapter atau hubungi kurator WhatsApp kami."}
            </p>
            <div style={{ marginTop: "1.5rem" }}>
              <a
                href={`https://wa.me/${whatsappNumber}`}
                target="_blank"
                rel="noopener noreferrer"
                className="hero-cta hero-cta-primary"
              >
                Hubungi Concierge WhatsApp →
              </a>
            </div>
          </section>
        ) : dpRequired ? (
          /* ── DP 50% GATE: konsol terkunci sampai admin mengonfirmasi DP manual ── */
          <section className="vault-setup-card vault-dp-card" role="status">
            <div className="vault-dp-seal" aria-hidden="true">
              <span className="wax-seal-circle">
                <img src="/a-chapter-logo-light.png" alt="" className="wax-seal-logo-img" />
              </span>
            </div>
            <span className="vault-dp-kicker">MEMORY VAULT · MENUNGGU KONFIRMASI DP</span>
            <h2 className="vault-setup-card-title vault-dp-title">
              Konsol Kenangan Terkunci Sementara
            </h2>
            <p className="vault-dp-lead">
              Terima kasih, <strong>{order.customer_name || "Sahabat A Chapter"}</strong>. Konsol pengisian
              foto, suara, dan surat rahasia terbuka otomatis setelah atelier mengonfirmasi{" "}
              <strong>pembayaran DP 50% manual</strong> pesanan Anda melalui WhatsApp.
            </p>

            <div className="vault-dp-meta">
              <div>
                <span className="vault-dp-meta-label">NOMOR PESANAN</span>
                <strong>#{orderLabel}</strong>
              </div>
              <div>
                <span className="vault-dp-meta-label">PENERIMA</span>
                <strong>{order.recipient_name || "Penerima Kado"}</strong>
              </div>
              <div>
                <span className="vault-dp-meta-label">STATUS</span>
                <strong>{dpStatusLabel(order.status)}</strong>
              </div>
            </div>

            <ol className="vault-dp-steps">
              <li className="is-done">
                <span className="vault-dp-step-dot" aria-hidden="true">✓</span>
                <div>
                  <strong>Pesanan diterima</strong>
                  <span>Lembar komisi Anda sudah tercatat di arsip atelier.</span>
                </div>
              </li>
              <li className="is-active">
                <span className="vault-dp-step-dot" aria-hidden="true">2</span>
                <div>
                  <strong>Konfirmasi DP 50% manual</strong>
                  <span>Concierge mengonfirmasi pembayaran DP manual Anda melalui WhatsApp (biasanya &lt; 1 × 24 jam).</span>
                </div>
              </li>
              <li>
                <span className="vault-dp-step-dot" aria-hidden="true">3</span>
                <div>
                  <strong>Racik Memory Vault</strong>
                  <span>Photobooth 4-cut, surat renda, suara, dan video memoir.</span>
                </div>
              </li>
              <li>
                <span className="vault-dp-step-dot" aria-hidden="true">4</span>
                <div>
                  <strong>Produksi karya botani</strong>
                  <span>Bunga didehidrasi, QR code dicetak, lalu dikirim ke penerima.</span>
                </div>
              </li>
            </ol>

            <p className="vault-dp-note">
              Simpan tautan halaman ini. Begitu DP diverifikasi, halaman akan terbuka otomatis
              tanpa perlu tautan baru.
            </p>

            {uploadError && (
              <div className="vault-setup-error" role="alert">
                {uploadError}
              </div>
            )}

            <div className="vault-dp-actions">
              <button
                type="button"
                className="hero-cta hero-cta-primary"
                onClick={refreshDpStatus}
                disabled={refreshing}
              >
                {refreshing ? "Memeriksa status..." : "Cek Status Konfirmasi"}
              </button>
              <a
                href={whatsappHelpUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="hero-cta hero-cta-outline vault-dp-wa"
              >
                Konfirmasi DP via WhatsApp
              </a>
            </div>
          </section>
        ) : saved || vaultLocked ? (
          <>
          {renderGroupSwitcher()}
          <section className="vault-setup-card vault-setup-success-card" role="status">
            {/* Logo Resmi A Chapter */}
            <div className="vault-logo" aria-label="A Chapter Botanical Atelier">
              <span className="logo-flourish">A</span> CHAPTER
            </div>

            {/* Segel Lingkaran Maroon Berisi Ikon Gembok (Animasi 400ms) */}
            <div className="vault-seal" role="img" aria-label="Ikon Brankas Terkunci">
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                <path d="M7 11V7a5 5 0 0 1 10 0v4" />
              </svg>
            </div>

            <span className="vault-kicker">Memory Vault · Terkunci</span>
            <h2 className="vault-setup-card-title vault-success-title">Kenangan berhasil dikunci</h2>
            <p className="vault-success-lead">
              Memoir digital Anda tersimpan aman di arsip A Chapter dan dijaga oleh{" "}
              <strong>Kata Unik</strong> pribadi Anda. Privasi terjaga — hanya Anda yang dapat membuka
              kembali atau mereset Kata Unik melalui verifikasi <strong>OTP Email</strong>.
            </p>

            {lockedActionNotice && (
              <div
                role="status"
                style={{
                  margin: "0.75rem 0 1rem",
                  padding: "0.8rem 1rem",
                  borderRadius: "12px",
                  background: "rgba(31, 106, 60, 0.1)",
                  border: "1px solid rgba(31, 106, 60, 0.28)",
                  color: "#1f6a3c",
                  fontSize: "0.88rem",
                  fontWeight: 600,
                }}
              >
                ✓ {lockedActionNotice}
              </div>
            )}

            {secretClue && (
              <div
                style={{
                  margin: "0.75rem 0 1rem",
                  padding: "0.85rem 1rem",
                  borderRadius: "12px",
                  background: "rgba(197, 168, 128, 0.14)",
                  border: "1px solid rgba(197, 168, 128, 0.4)",
                  textAlign: "center",
                }}
              >
                <span
                  style={{
                    display: "block",
                    fontSize: "0.68rem",
                    fontWeight: 700,
                    letterSpacing: "0.14em",
                    textTransform: "uppercase",
                    color: "#7a2c38",
                    marginBottom: "0.2rem",
                  }}
                >
                  PERTANYAAN PETUNJUK (CLUE) AKTIF
                </span>
                <strong style={{ fontSize: "0.94rem", color: "#2d161a" }}>“{secretClue}”</strong>
              </div>
            )}

            {/* Kartu Putih Isi Vault Anda */}
            <div className="vault-content-card" aria-label="Daftar Isi Memory Vault Anda">
              <span className="vault-card-label">Isi Vault Anda</span>
              <ul className="vault-items-list">
                <li className="vault-item-row">
                  <div className="vault-item-icon-wrap" aria-hidden="true">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                      <circle cx="12" cy="13" r="4" />
                    </svg>
                  </div>
                  <span>{photos.length || 1} foto</span>
                </li>

                <li className="vault-item-row">
                  <div className="vault-item-icon-wrap" aria-hidden="true">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M12 2l2.6 6.3L21 9l-5 4.4L17.6 21 12 17.3 6.4 21 8 13.4 3 9l6.4-.7z" />
                    </svg>
                  </div>
                  <span>
                    {momentOption.name}
                    {vaultMoment === "custom" && momentLabel.trim() ? ` — ${momentLabel.trim()}` : ""}
                    {" · "}
                    {skinOption.name}
                  </span>
                </li>

                <li className="vault-item-row">
                  <div className="vault-item-icon-wrap" aria-hidden="true">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" />
                      <polyline points="22,6 12,13 2,6" />
                    </svg>
                  </div>
                  <span>Surat kenangan</span>
                </li>

                <li className="vault-item-row">
                  <div className="vault-item-icon-wrap" aria-hidden="true">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M9 18V5l12-2v13" />
                      <circle cx="6" cy="18" r="3" />
                      <circle cx="18" cy="16" r="3" />
                    </svg>
                  </div>
                  <span>{audioSource === "spotify" || spotifyUrl.trim() ? "Lagu Spotify" : "Pesan suara"}</span>
                </li>

                <li className="vault-item-row">
                  <div className="vault-item-icon-wrap" aria-hidden="true">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <polygon points="23 7 16 12 23 17 23 7" />
                      <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
                    </svg>
                  </div>
                  <span>Video memoar</span>
                </li>
              </ul>
            </div>

            {/* Langkah Berikutnya */}
            <div className="vault-next-steps-block">
              <span className="steps-heading">Langkah Berikutnya</span>
              <ol className="steps-numbered-list">
                <li>Atelier mencetak QR Memory Vault pada karya botani Anda.</li>
                <li>Kado dikemas dan dikirim ke penerima.</li>
                <li>Penerima memindai QR dan menjawab Kata Unik untuk membuka kenangan.</li>
              </ol>
            </div>

            {/* Panel Edit & Reset via OTP Email */}
            <div
              style={{
                margin: "1.25rem 0 0.5rem",
                padding: "1.05rem 1.15rem",
                borderRadius: "14px",
                border: "1px solid rgba(107, 31, 42, 0.2)",
                background: "rgba(255, 252, 247, 0.92)",
                textAlign: "left",
              }}
            >
              <span
                style={{
                  display: "block",
                  fontSize: "0.68rem",
                  fontWeight: 700,
                  letterSpacing: "0.14em",
                  textTransform: "uppercase",
                  color: "#7a2c38",
                  marginBottom: "0.3rem",
                }}
              >
                KEAMANAN &amp; PEMULIHAN (OTP EMAIL)
              </span>
              <p style={{ margin: "0 0 0.85rem", fontSize: "0.84rem", color: "#5e4a4e", lineHeight: 1.5 }}>
                {canEditVault
                  ? "Ingin mengubah tulisan, foto, atau lupa Kata Unik? Verifikasi OTP akan dikirim ke email terdaftar Anda agar privasi tetap aman."
                  : "Pesanan sudah berstatus Selesai / Terkirim sehingga isi Memory Vault sudah final. Anda tetap dapat mengubah Kata Unik kapan saja melalui OTP Email."}
                {hasCustomerEmail && maskedEmail ? (
                  <>
                    {" "}
                    Email terdaftar: <strong>{maskedEmail}</strong>.
                  </>
                ) : null}
              </p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "0.6rem" }}>
                {canEditVault && (
                  <button
                    type="button"
                    className="btn-pill btn-pill-secondary"
                    onClick={() => openOtpModal("unlock_vault")}
                  >
                    Ubah Isi Memory Vault (OTP Email)
                  </button>
                )}
                <button
                  type="button"
                  className="btn-pill btn-pill-secondary"
                  onClick={() => openOtpModal("reset_secret_word")}
                >
                  Lupa / Ubah Kata Unik (OTP Email)
                </button>
              </div>
            </div>

            {nextPendingGroupItem && (
              <div
                style={{
                  margin: "1.25rem 0 0.5rem",
                  padding: "1rem 1.1rem",
                  borderRadius: "14px",
                  border: "1.5px solid rgba(107, 31, 42, 0.28)",
                  background: "rgba(107, 31, 42, 0.05)",
                  textAlign: "center",
                }}
              >
                <p style={{ margin: "0 0 0.7rem", fontSize: "0.88rem", color: "#3a161b", lineHeight: 1.5 }}>
                  Masih ada <strong>{groupItems.filter(item => !item.vault_locked).length} karya</strong> lagi dalam pesanan ini yang belum diisi Memory Vault-nya.
                </p>
                <button
                  type="button"
                  className="btn-pill btn-pill-primary"
                  onClick={() => void switchToGroupItem(nextPendingGroupItem.vault_setup_token)}
                >
                  Lanjut Isi Karya {nextPendingGroupItem.group_item_index} ({nextPendingGroupItem.product_name || "Karya Berikutnya"}) →
                </button>
              </div>
            )}

            <div className="vault-actions-group">
              <button
                type="button"
                className="btn-pill btn-pill-primary"
                onClick={() => setPreviewModalOpen(true)}
              >
                Pratinjau tampilan penerima
              </button>
              <a className="btn-pill btn-pill-secondary" href={pageUrl("/")}>
                Kembali ke beranda
              </a>
            </div>
          </section>
          </>
        ) : (
          <>
            {renderGroupSwitcher()}
            {/* Order Info Strip */}
            <div className="vault-setup-meta-bar">
              <div>
                <span className="meta-bar-tag">ORDER SPECIMEN</span>
                <strong className="meta-bar-id">#{orderLabel}</strong>
              </div>
              <div>
                <span className="meta-bar-tag">RECIPIENT</span>
                <strong className="meta-bar-name">{order.recipient_name || "Penerima Kado"}</strong>
              </div>
              <div>
                <span className="meta-bar-tag">DP STATUS</span>
                <strong className="meta-bar-name vault-meta-dp">✓ {dpStatusLabel(order.status)}</strong>
              </div>
            </div>

            <form onSubmit={handleSave} className="vault-setup-form">
              <div className="vault-setup-columns">
                {/* KOLOM KIRI: MEDIA (FOTO, SUARA, VIDEO) */}
                <div className="vault-setup-col-media">
                  {/* CARD 1: A CHAPTER MEMORY BOOTH */}
              <section className="vault-setup-card">
                <div className="card-step-badge">STEP 01</div>
                <h2 className="vault-setup-card-title">Memory Photo Booth</h2>
                <p className="vault-setup-card-sub">
                  Ambil foto langsung lewat kamera atau unggah dari galeri (hingga 4 foto), lalu racik layout,
                  filter, motif border, stiker, dan catatan kaki personal untuk penerima.
                </p>

                <div className="vault-booth-action-bar">
                  <button
                    type="button"
                    className="vault-booth-cam-btn"
                    onClick={() => openCameraAtSlot()}
                  >
                    <Camera size={16} aria-hidden="true" />
                    <span>Ambil Foto Kamera</span>
                  </button>

                  <label className="vault-booth-upload-btn" htmlFor="vault-photo-batch-input">
                    <ImagePlus size={16} aria-hidden="true" />
                    <span>Unggah Sekaligus (Galeri)</span>
                    <input
                      id="vault-photo-batch-input"
                      type="file"
                      multiple
                      accept="image/*,.jpg,.jpeg,.png,.webp"
                      onChange={handleBatchPhotoUpload}
                      style={{ position: "absolute", width: 1, height: 1, opacity: 0 }}
                    />
                  </label>
                </div>

                <div className="vault-photobooth">
                  <div className="vault-photobooth-editor">
                    <div className="vault-photobooth-slots" data-active-slots={activeLayoutMeta.slots}>
                      {Array.from({ length: activeLayoutMeta.slots }, (_, index) => {
                        const slot = index + 1;
                        const current = photoSlots[index];
                        const isUploading = Boolean(uploadingPhotoSlots[slot]);
                        const isCompressing = Boolean(compressingSlots[slot]);
                        const progress = slotProgress[slot];
                        return (
                          <div className="vault-photo-slot-wrap" key={slot}>
                            <label
                              htmlFor={`vault-photo-input-${slot}`}
                              onDragOver={e => {
                                e.preventDefault();
                                if (!isUploading && !isCompressing) setPhotoDragSlot(slot);
                              }}
                              onDragEnter={e => {
                                e.preventDefault();
                                if (!isUploading && !isCompressing) setPhotoDragSlot(slot);
                              }}
                              onDragLeave={e => {
                                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                                  setPhotoDragSlot(null);
                                }
                              }}
                              onDrop={handleDropPhoto(slot)}
                              className={`vault-photo-slot${photoDragSlot === slot ? " is-dragging" : ""}${current.preview ? " has-photo" : ""}`}
                            >
                              {current.preview ? (
                                <img
                                  src={current.preview}
                                  alt={`Foto photobooth ${slot}`}
                                  className="vault-photo-slot-img"
                                  style={activeFilterCss !== "none" ? { filter: activeFilterCss } : undefined}
                                />
                              ) : (
                                <span className="vault-photo-slot-empty">
                                  <span className="vault-photo-slot-plus" aria-hidden="true">＋</span>
                                  <span>Cut 0{slot}</span>
                                </span>
                              )}

                              {isCompressing && <span className="vault-photo-slot-overlay">Mengoptimalkan…</span>}
                              {isUploading && (
                                <span className="vault-photo-slot-overlay">
                                  {progress ? `${progress.percent}%` : "Mengunggah…"}
                                </span>
                              )}

                              <span className="vault-photo-slot-badge">0{slot}</span>
                              <input
                                id={`vault-photo-input-${slot}`}
                                type="file"
                                accept="image/*,.jpg,.jpeg,.png,.webp"
                                onChange={handlePhotoChange(slot)}
                                disabled={isUploading || isCompressing}
                                style={{ position: "absolute", width: 1, height: 1, opacity: 0 }}
                              />
                            </label>

                            <div className="vault-slot-mini-actions">
                              <button
                                type="button"
                                className="vault-slot-mini-btn"
                                onClick={() => openCameraAtSlot(slot)}
                                title={`Ambil Cut 0${slot} dari kamera`}
                                aria-label={`Ambil Cut 0${slot} dari kamera`}
                              >
                                <Camera size={12} />
                              </button>
                              {current.preview && index > 0 && (
                                <button
                                  type="button"
                                  className="vault-slot-mini-btn"
                                  onClick={() => swapPhotoSlots(slot, slot - 1)}
                                  title="Geser ke kiri"
                                  aria-label={`Geser Cut 0${slot} ke kiri`}
                                >
                                  <ArrowLeft size={12} />
                                </button>
                              )}
                              {current.preview && index < activeLayoutMeta.slots - 1 && (
                                <button
                                  type="button"
                                  className="vault-slot-mini-btn"
                                  onClick={() => swapPhotoSlots(slot, slot + 1)}
                                  title="Geser ke kanan"
                                  aria-label={`Geser Cut 0${slot} ke kanan`}
                                >
                                  <ArrowRight size={12} />
                                </button>
                              )}
                              {current.url && !isUploading && (
                                <button
                                  type="button"
                                  className="vault-photo-slot-remove"
                                  onClick={() => removePhotoSlot(slot)}
                                  aria-label={`Hapus foto cut ${slot}`}
                                >
                                  Hapus
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="vault-photo-hint-row">
                      <span className="drop-hint">JPG, PNG, atau WebP · Maks. 10 MB per foto · otomatis dioptimalkan</span>
                      {photoCompression && (
                        <span className="vault-compress-savings">
                          {formatBytes(photoCompression.originalBytes)} → {formatBytes(photoCompression.compressedBytes)}
                        </span>
                      )}
                    </div>

                    {/* Studio Tabs */}
                    <div className="vault-studio-panel">
                      <div className="vault-studio-tabs" role="tablist" aria-label="Kustomisasi Photobooth">
                        <button
                          type="button"
                          role="tab"
                          aria-selected={studioTab === "layout"}
                          className={`vault-studio-tab${studioTab === "layout" ? " is-active" : ""}`}
                          onClick={() => setStudioTab("layout")}
                        >
                          <LayoutGrid size={14} />
                          <span>Layout</span>
                        </button>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={studioTab === "filter"}
                          className={`vault-studio-tab${studioTab === "filter" ? " is-active" : ""}`}
                          onClick={() => setStudioTab("filter")}
                        >
                          <Sparkles size={14} />
                          <span>Filter</span>
                        </button>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={studioTab === "frame"}
                          className={`vault-studio-tab${studioTab === "frame" ? " is-active" : ""}`}
                          onClick={() => setStudioTab("frame")}
                        >
                          <Palette size={14} />
                          <span>Frame</span>
                        </button>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={studioTab === "stickers"}
                          className={`vault-studio-tab${studioTab === "stickers" ? " is-active" : ""}`}
                          onClick={() => setStudioTab("stickers")}
                        >
                          <Sticker size={14} />
                          <span>Stiker</span>
                        </button>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={studioTab === "footer"}
                          className={`vault-studio-tab${studioTab === "footer" ? " is-active" : ""}`}
                          onClick={() => setStudioTab("footer")}
                        >
                          <Type size={14} />
                          <span>Teks</span>
                        </button>
                      </div>

                      {studioTab === "layout" && (
                        <div className="vault-studio-body">
                          <span className="vault-toolbar-label">PILIH KISI / LAYOUT STRIP</span>
                          <div className="vault-studio-grid-2" role="radiogroup" aria-label="Pilih layout strip">
                            {PHOTOBOOTH_LAYOUTS.map(layout => {
                              const isSelected = photoboothConfig.layout === layout.id;
                              return (
                                <button
                                  key={layout.id}
                                  type="button"
                                  role="radio"
                                  aria-checked={isSelected}
                                  className={`vault-studio-card${isSelected ? " is-active" : ""}`}
                                  onClick={() => updatePhotoboothConfig("layout", layout.id)}
                                >
                                  <strong>{layout.label}</strong>
                                  <span>{layout.note}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {studioTab === "filter" && (
                        <div className="vault-studio-body">
                          <span className="vault-toolbar-label">FILTER FOTO (BERLAKU UNTUK KAMERA &amp; UPLOAD)</span>
                          <div className="vault-studio-chips" role="radiogroup" aria-label="Pilih filter foto">
                            {PHOTOBOOTH_FILTERS.map(filter => {
                              const isSelected = photoboothConfig.filter === filter.id;
                              return (
                                <button
                                  key={filter.id}
                                  type="button"
                                  role="radio"
                                  aria-checked={isSelected}
                                  className={`vault-theme-chip${isSelected ? " is-active" : ""}`}
                                  onClick={() => updatePhotoboothConfig("filter", filter.id)}
                                >
                                  <span
                                    className="vault-swatch-circle"
                                    style={{
                                      backgroundColor: filter.swatchTint === "transparent" ? "#F7F3EC" : filter.swatchTint,
                                      borderColor: isSelected ? "#531B21" : "rgba(0,0,0,0.16)",
                                    }}
                                  >
                                    {isSelected && <span aria-hidden="true" className="swatch-check">✓</span>}
                                  </span>
                                  <span>{filter.label}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {studioTab === "frame" && (
                        <div className="vault-studio-body">
                          <span className="vault-toolbar-label">GAYA &amp; MOTIF FRAME</span>
                          <div className="vault-studio-chips" role="radiogroup" aria-label="Pilih motif frame">
                            {PHOTOBOOTH_PATTERNS.map(pattern => {
                              const isSelected = photoboothConfig.pattern === pattern.id;
                              return (
                                <button
                                  key={pattern.id}
                                  type="button"
                                  role="radio"
                                  aria-checked={isSelected}
                                  className={`vault-studio-pill${isSelected ? " is-active" : ""}`}
                                  onClick={() => updatePhotoboothConfig("pattern", pattern.id)}
                                >
                                  {pattern.label}
                                </button>
                              );
                            })}
                          </div>

                          <span className="vault-toolbar-label" style={{ marginTop: "1rem", display: "block" }}>
                            WARNA BORDER
                          </span>
                          <div className="vault-theme-chips" role="radiogroup" aria-label="Pilih warna border photobooth">
                            {PHOTOBOOTH_THEMES.map(theme => {
                              const isSelected =
                                !photoboothConfig.customColor &&
                                photoboothTheme === theme.id &&
                                (photoboothConfig.pattern === "solid" || photoboothConfig.pattern === "lace-atelier");
                              return (
                                <button
                                  key={theme.id}
                                  type="button"
                                  role="radio"
                                  aria-checked={isSelected}
                                  aria-label={`Tema ${theme.name}`}
                                  className={`vault-theme-chip${isSelected ? " is-active" : ""}`}
                                  onClick={() => {
                                    setPhotoboothTheme(theme.id);
                                    setPhotoboothConfig(prev => ({
                                      ...prev,
                                      customColor: undefined,
                                      pattern: prev.pattern === "lace-atelier" ? "lace-atelier" : "solid",
                                    }));
                                  }}
                                >
                                  <span
                                    className="vault-swatch-circle"
                                    style={{
                                      backgroundColor: theme.bg,
                                      borderColor: isSelected ? "#531B21" : theme.border,
                                      color: theme.text,
                                    }}
                                  >
                                    {isSelected && <span aria-hidden="true" className="swatch-check">✓</span>}
                                  </span>
                                  <span>{theme.name}</span>
                                </button>
                              );
                            })}

                            {PHOTOBOOTH_EXTRA_COLORS.map(extra => {
                              const isSelected = photoboothConfig.customColor === extra.color;
                              return (
                                <button
                                  key={extra.color}
                                  type="button"
                                  role="radio"
                                  aria-checked={isSelected}
                                  aria-label={`Warna ${extra.name}`}
                                  className={`vault-theme-chip${isSelected ? " is-active" : ""}`}
                                  onClick={() => {
                                    setPhotoboothConfig(prev => ({
                                      ...prev,
                                      customColor: extra.color,
                                      pattern: prev.pattern === "lace-atelier" ? "lace-atelier" : "solid",
                                    }));
                                  }}
                                >
                                  <span
                                    className="vault-swatch-circle"
                                    style={{
                                      backgroundColor: extra.color,
                                      borderColor: isSelected ? "#531B21" : "rgba(0,0,0,0.18)",
                                      color: extra.color === "#2D211E" ? "#FAF5EE" : "#531B21",
                                    }}
                                  >
                                    {isSelected && <span aria-hidden="true" className="swatch-check">✓</span>}
                                  </span>
                                  <span>{extra.name}</span>
                                </button>
                              );
                            })}

                            <label className="vault-theme-chip vault-custom-color-chip" title="Pilih warna bebas">
                              <input
                                type="color"
                                value={photoboothConfig.customColor || activeTheme.bg}
                                onChange={e => {
                                  const val = e.target.value.toUpperCase();
                                  setPhotoboothConfig(prev => ({
                                    ...prev,
                                    customColor: val,
                                    pattern: prev.pattern === "lace-atelier" ? "lace-atelier" : "solid",
                                  }));
                                }}
                                aria-label="Pilih warna border kustom"
                                className="vault-color-picker-input"
                              />
                              <span>Warna Bebas</span>
                            </label>
                          </div>
                        </div>
                      )}

                      {studioTab === "stickers" && (
                        <div className="vault-studio-body">
                          <span className="vault-toolbar-label">PAKET STIKER TEPI (RAPI DI LAYAR HP)</span>
                          <div className="vault-studio-chips" role="radiogroup" aria-label="Pilih paket stiker">
                            {PHOTOBOOTH_STICKER_PACKS.map(pack => {
                              const isSelected = photoboothConfig.stickerPack === pack.id;
                              return (
                                <button
                                  key={pack.id}
                                  type="button"
                                  role="radio"
                                  aria-checked={isSelected}
                                  className={`vault-studio-pill${isSelected ? " is-active" : ""}`}
                                  onClick={() => updatePhotoboothConfig("stickerPack", pack.id)}
                                >
                                  <span aria-hidden="true">{pack.previewGlyph}</span>
                                  <span>{pack.label}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {studioTab === "footer" && (
                        <div className="vault-studio-body">
                          <label htmlFor="vault-strip-footer-input" className="vault-toolbar-label">
                            TEKS FOOTER PERSONAL (DI BAWAH STRIP)
                          </label>
                          <input
                            id="vault-strip-footer-input"
                            type="text"
                            maxLength={48}
                            value={photoboothConfig.footerText}
                            onChange={e => updatePhotoboothConfig("footerText", e.target.value.slice(0, 48))}
                            placeholder="Contoh: Happy 23rd, Nadya · 12 Des 2026"
                            className="form-input"
                            style={{ marginTop: "0.45rem" }}
                          />
                          <div className="vault-photo-hint-row">
                            <span className="drop-hint">Logo A Chapter tampil di border atas, teks Anda tampil di border bawah.</span>
                            <span className="char-counter">{photoboothConfig.footerText.length} / 48</span>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Live strip preview */}
                  <div className="vault-strip-preview-wrap">
                    <PhotoboothStrip
                      mode="preview"
                      photos={photoSlots.map(slot => slot.preview || slot.url)}
                      theme={activeTheme}
                      config={photoboothConfig}
                      compact
                    />
                    <span className="vault-strip-caption">Live preview strip penerima</span>
                  </div>
                </div>
              </section>

              {/* CARD 2: RECORD OR UPLOAD VOICE MEMORY */}
              <section className="vault-setup-card">
                <div className="card-step-badge">STEP 02</div>
                <h2 className="vault-setup-card-title">Record or Upload Voice Memory</h2>
                <p className="vault-setup-card-sub">
                  Suara Anda adalah elemen paling personal. Rekam langsung melalui mikrofon atau unggah file suara.
                </p>

                <div className="vault-audio-toggle-row">
                  <button
                    type="button"
                    className={`audio-toggle-btn${audioSource === "file" ? " active" : ""}`}
                    onClick={() => setAudioSource("file")}
                  >
                    Unggah File Audio
                  </button>
                  <button
                    type="button"
                    className={`audio-toggle-btn${audioSource === "record" ? " active" : ""}`}
                    onClick={() => setAudioSource("record")}
                  >
                    Rekam Langsung di Browser
                  </button>
                  <button
                    type="button"
                    className={`audio-toggle-btn${audioSource === "spotify" ? " active" : ""}`}
                    onClick={() => { setAudioSource("spotify"); setAudioDuration(0); }}
                  >
                    Link Lagu Spotify
                  </button>
                </div>

                {!uploadingAudio && (audioPreview || audioUrl || spotifyUrl.trim()) && (
                  <span className="vault-upload-success-badge" role="status">
                    ✓ Memori suara siap
                  </span>
                )}

                {audioSource === "file" && (
                  <div className="vault-audio-file-box">
                    <label htmlFor="vault-audio-input" className="vault-file-label">
                      {uploadingAudio ? "Mengunggah audio..." : "Pilih Berkas Rekaman (.mp3, .m4a, .wav)"}
                    </label>
                    <input
                      id="vault-audio-input"
                      type="file"
                      accept="audio/*,.mp3,.m4a,.wav,.ogg,.aac,.webm"
                      onChange={handleAudioChange}
                      disabled={uploadingAudio}
                      className="form-input"
                    />
                    <span className="drop-hint">Format didukung: MP3, M4A, WAV · Maksimal 25 MB</span>

                    {uploadingAudio && (
                      <div className="vault-upload-progress-box">
                        <div className="vault-upload-progress-top">
                          <span>Mengunggah Audio Suara...</span>
                          <span>{audioProgress.percent}%</span>
                        </div>
                        <div className="vault-upload-progress-bar-bg">
                          <div
                            className="vault-upload-progress-bar-fill"
                            style={{ width: `${audioProgress.percent}%` }}
                          />
                        </div>
                        <div className="vault-upload-progress-sub">
                          <span>{(audioProgress.loaded / (1024 * 1024)).toFixed(1)} MB / {(audioProgress.total / (1024 * 1024)).toFixed(1)} MB</span>
                          <span>Mohon jangan tutup halaman...</span>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {audioSource === "record" && (
                  <div className="vault-browser-recorder">
                    {!recording ? (
                      <button
                        type="button"
                        className="recorder-btn record"
                        onClick={startRecording}
                      >
                        ● Mulai Rekam Suara
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="recorder-btn stop"
                        onClick={stopRecording}
                      >
                        ■ Hentikan &amp; Simpan ({recordingTime}s)
                      </button>
                    )}
                    <p className="drop-hint">
                      {recording ? "Sedang merekam suara Anda... Bicara dengan tenang di dekat mikrofon." : "Tekan tombol di atas untuk merekam langsung tanpa aplikasi tambahan."}
                    </p>
                  </div>
                )}

                {audioSource === "spotify" && (
                  <div className="vault-spotify-box">
                    <input
                      type="url"
                      value={spotifyUrl}
                      onChange={e => setSpotifyUrl(e.target.value)}
                      placeholder="https://open.spotify.com/track/..."
                      className="form-input"
                    />
                    {spotifyEmbedPreviewUrl ? (
                      <>
                        <iframe
                          title="Spotify Preview"
                          src={spotifyEmbedPreviewUrl}
                          width="100%"
                          height="352"
                          className="vault-spotify-embed"
                          allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
                          style={{ marginTop: "1rem", borderRadius: "8px", border: "none" }}
                        />
                        <a
                          className="spotify-open-link"
                          href={spotifyUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          Buka langsung di Spotify ↗
                        </a>
                        <p className="drop-hint" style={{ marginTop: "0.75rem" }}>
                          Judul dan nama artis muncul otomatis dari Spotify. Kutipan lirik atau alasan
                          memilih lagu ini akan tampil di bawah pemutar, diambil dari surat personal Anda
                          di bagian bawah halaman.
                        </p>
                      </>
                    ) : spotifyUrl.trim() ? (
                      <p className="drop-hint" style={{ marginTop: "0.75rem" }}>
                        Tautan belum dikenali. Gunakan tautan lagu/album/playlist yang diawali
                        <strong> https://open.spotify.com/</strong> (bukan tautan pendek spotify.link).
                      </p>
                    ) : null}
                  </div>
                )}

                {audioPreview && audioSource !== "spotify" && (
                  <div className="vault-audio-player-preview">
                    <audio
                      controls
                      src={audioPreview}
                      style={{ width: "100%", marginTop: "1rem" }}
                      onLoadedMetadata={e => {
                        const dur = e.currentTarget.duration;
                        if (Number.isFinite(dur)) setAudioDuration(Math.round(dur));
                      }}
                    />
                  </div>
                )}

                <div className="vault-audio-message-field">
                  <label htmlFor="vault-audio-message" className="vault-file-label">
                    Pesan Pengantar Audio
                  </label>
                  <textarea
                    id="vault-audio-message"
                    className="form-input vault-audio-message-input"
                    rows={3}
                    maxLength={600}
                    value={audioMessage}
                    onChange={e => setAudioMessage(e.target.value)}
                    placeholder="Contoh: “Dengarkan rekaman ini saat kamu merindukan suasana sore di rumah kita...”"
                  />
                  <span className="drop-hint">
                    Catatan ini tampil di bawah pemutar suara penerima, berdampingan dengan rekaman/Spotify Anda.
                  </span>
                  <span className="char-counter">{audioMessage.length} / 600 karakter</span>
                </div>
              </section>

              {/* CARD: VIDEO MEMOIR (EXCLUSIVE UPGRADE +Rp 10.000) */}
              {order?.video_addon ? (
              <section className="vault-setup-card">
                <div className="card-step-badge">UPGRADE EKSKLUSIF · AKTIF</div>
                <h2 className="vault-setup-card-title">Video Keepsake</h2>
                <p className="vault-setup-card-sub">
                  Fitur Video Memoir eksklusif aktif untuk pesanan Anda. Unggah berkas video (.mp4, .mov, .webm) atau tempel tautan YouTube/Shorts.
                </p>

                <div className="vault-audio-toggle-row">
                  <button
                    type="button"
                    className={`audio-toggle-btn${videoSource === "file" ? " active" : ""}`}
                    onClick={() => setVideoSource("file")}
                  >
                    Unggah Berkas Video
                  </button>
                  <button
                    type="button"
                    className={`audio-toggle-btn${videoSource === "youtube" ? " active" : ""}`}
                    onClick={() => setVideoSource("youtube")}
                  >
                    Link YouTube / Google Drive
                  </button>
                </div>

                {!uploadingVideo && (videoPreview || videoUrl) && (
                  <span className="vault-upload-success-badge" role="status">
                    ✓ Video memoir siap
                  </span>
                )}

                {videoSource === "file" && (
                  <div className="vault-audio-file-box">
                    <label htmlFor="vault-video-input" className="vault-file-label">
                      {uploadingVideo ? "Mengunggah video..." : "Pilih Berkas Video (.mp4, .mov, .webm)"}
                    </label>
                    <input
                      id="vault-video-input"
                      type="file"
                      accept="video/*,.mp4,.mov,.webm,.m4v,.3gp"
                      onChange={handleVideoChange}
                      disabled={uploadingVideo}
                      className="form-input"
                    />
                    <span className="drop-hint">Format didukung: MP4, MOV (iPhone), WebM · Maksimal 50 MB</span>

                    {uploadingVideo && (
                      <div className="vault-upload-progress-box">
                        <div className="vault-upload-progress-top">
                          <span>Mengunggah Video Kenangan...</span>
                          <span>{videoProgress.percent}%</span>
                        </div>
                        <div className="vault-upload-progress-bar-bg">
                          <div
                            className="vault-upload-progress-bar-fill"
                            style={{ width: `${videoProgress.percent}%` }}
                          />
                        </div>
                        <div className="vault-upload-progress-sub">
                          <span>{(videoProgress.loaded / (1024 * 1024)).toFixed(1)} MB / {(videoProgress.total / (1024 * 1024)).toFixed(1)} MB</span>
                          <span>Mohon jangan tutup halaman saat proses unggah...</span>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {videoSource === "youtube" && (
                  <div className="vault-spotify-box">
                    <input
                      type="url"
                      value={videoUrl}
                      onChange={e => setVideoUrl(e.target.value)}
                      placeholder="Link YouTube (https://youtu.be/...) atau Google Drive (https://drive.google.com/file/d/...)"
                      className="form-input"
                    />
                    {parseYouTubeEmbedUrl(videoUrl) && (
                      <div style={{ marginTop: "1rem", position: "relative", paddingBottom: "56.25%", height: 0, overflow: "hidden", borderRadius: "8px" }}>
                        <iframe
                          title="YouTube Video Preview"
                          src={parseYouTubeEmbedUrl(videoUrl)!}
                          style={{ position: "absolute", top: 0, left: 0, width: "100%", height: "100%", border: "none" }}
                          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                          allowFullScreen
                        />
                      </div>
                    )}
                    {parseGoogleDriveEmbedUrl(videoUrl) && (
                      <div style={{ marginTop: "1rem", position: "relative", paddingBottom: "56.25%", height: 0, overflow: "hidden", borderRadius: "8px" }}>
                        <iframe
                          title="Google Drive Video Preview"
                          src={parseGoogleDriveEmbedUrl(videoUrl)!}
                          style={{ position: "absolute", top: 0, left: 0, width: "100%", height: "100%", border: "none" }}
                          allow="accelerometer; autoplay; encrypted-media; picture-in-picture"
                          allowFullScreen
                        />
                      </div>
                    )}
                  </div>
                )}

                {(videoPreview || (videoUrl && videoSource === "file")) && (
                  <div className="vault-video-player-preview" style={{ marginTop: "1rem" }}>
                    <video
                      controls
                      playsInline
                      src={videoPreview || videoUrl}
                      style={{ width: "100%", maxHeight: "360px", borderRadius: "10px", background: "#000" }}
                    >
                      Browser Anda tidak mendukung pemutar video.
                    </video>
                  </div>
                )}
              </section>
              ) : (
              <section className="vault-setup-card" style={{ opacity: 0.92 }}>
                <div className="card-step-badge">FITUR EKSKLUSIF · +RP 10.000</div>
                <h2 className="vault-setup-card-title">Video Keepsake (Terkunci)</h2>
                <p className="vault-setup-card-sub">
                  Fitur Video Memoir hanya tersedia untuk pesanan yang memilih upgrade video (+Rp 10.000) saat checkout.
                  Anda tetap bisa mengisi foto photobooth, rekaman suara/Spotify, dan surat rahasia.
                </p>
                <a
                  href={`https://wa.me/${whatsappNumber}?text=${encodeURIComponent(
                    `Halo A Chapter Concierge, saya ingin menambah Upgrade Video Memoir (+Rp 10.000) untuk pesanan #${orderLabel}.`
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hero-cta hero-cta-secondary"
                  style={{ display: "inline-flex", marginTop: "0.75rem" }}
                >
                  Tambah Upgrade Video via WhatsApp →
                </a>
              </section>
              )}

                </div>

                {/* KOLOM KANAN: SURAT RAHASIA, PIN & SIMPAN */}
                <div className="vault-setup-col-letter">
                  {/* CARD 3: WRITE THE SECRET LETTER ON LACE BOARD */}
              <section className="vault-setup-card">
                <div className="card-step-badge">STEP 03</div>
                <h2 className="vault-setup-card-title">Write The Secret Letter</h2>
                <p className="vault-setup-card-sub">
                  Tulis surat langsung di atas papan renda. Atur font, ukuran, perataan, dan warna tinta
                  persis seperti di Word atau Google Docs.
                </p>

                <div className="vault-letter-toolbar" aria-label="Pengaturan gaya tulisan surat">
                  <div className="vault-toolbar-group">
                    <span className="vault-toolbar-label">FONT</span>
                    <div className="vault-toolbar-btn-group">
                      {LETTER_FONT_OPTIONS.map(option => (
                        <button
                          key={option.id}
                          type="button"
                          className={`vault-toolbar-btn${letterStyle.font === option.id ? " is-active" : ""}`}
                          onClick={() => updateLetterStyle("font", option.id as LetterFontId)}
                          style={{ fontFamily: option.stack, fontSize: option.sampleSize }}
                        >
                          {option.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="vault-toolbar-group">
                    <span className="vault-toolbar-label">UKURAN</span>
                    <div className="vault-toolbar-btn-group">
                      {LETTER_SIZE_OPTIONS.map(option => (
                        <button
                          key={option.id}
                          type="button"
                          className={`vault-toolbar-btn vault-toolbar-btn--size${letterStyle.size === option.id ? " is-active" : ""}`}
                          onClick={() => updateLetterStyle("size", option.id as LetterSizeId)}
                        >
                          {option.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="vault-toolbar-group">
                    <span className="vault-toolbar-label">GAYA</span>
                    <div className="vault-toolbar-btn-group">
                      <button
                        type="button"
                        className={`vault-toolbar-btn vault-toolbar-btn--icon${letterStyle.bold ? " is-active" : ""}`}
                        onClick={() => updateLetterStyle("bold", !letterStyle.bold)}
                        aria-pressed={letterStyle.bold}
                        title="Tebal"
                      >
                        <strong>B</strong>
                      </button>
                      <button
                        type="button"
                        className={`vault-toolbar-btn vault-toolbar-btn--icon${letterStyle.italic ? " is-active" : ""}`}
                        onClick={() => updateLetterStyle("italic", !letterStyle.italic)}
                        aria-pressed={letterStyle.italic}
                        title="Miring"
                      >
                        <em>I</em>
                      </button>
                      <button
                        type="button"
                        className={`vault-toolbar-btn vault-toolbar-btn--icon${letterStyle.underline ? " is-active" : ""}`}
                        onClick={() => updateLetterStyle("underline", !letterStyle.underline)}
                        aria-pressed={letterStyle.underline}
                        title="Garis bawah"
                      >
                        <u>U</u>
                      </button>
                    </div>
                  </div>

                  <div className="vault-toolbar-group">
                    <span className="vault-toolbar-label">POSISI</span>
                    <div className="vault-toolbar-btn-group">
                      {(["left", "center", "right"] as LetterAlignId[]).map(align => (
                        <button
                          key={align}
                          type="button"
                          className={`vault-toolbar-btn vault-toolbar-btn--icon${letterStyle.align === align ? " is-active" : ""}`}
                          onClick={() => updateLetterStyle("align", align)}
                          aria-pressed={letterStyle.align === align}
                          title={align === "left" ? "Rata kiri" : align === "center" ? "Rata tengah" : "Rata kanan"}
                        >
                          {align === "left" ? "≡" : align === "center" ? "⁞" : "≡"}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="vault-toolbar-group">
                    <span className="vault-toolbar-label">TINTA</span>
                    <div className="vault-toolbar-color-group">
                      {LETTER_INK_TONES.map(ink => (
                        <button
                          key={ink.color}
                          type="button"
                          className={`vault-toolbar-color-dot${letterStyle.color === ink.color ? " is-active" : ""}`}
                          style={{ backgroundColor: ink.color }}
                          onClick={() => updateLetterStyle("color", ink.color)}
                          aria-label={`Warna tinta ${ink.name}`}
                          aria-pressed={letterStyle.color === ink.color}
                          title={ink.name}
                        />
                      ))}
                    </div>
                  </div>
                </div>

                <div className="vault-lace-board">
                  <img
                    src="/landing/lace-letter-frame.webp"
                    alt="Kartu surat renda tempat menulis pesan"
                    className="vault-lace-mat"
                    loading="lazy"
                  />
                  <div className="vault-lace-parchment">
                    <textarea
                      id="vault-letter-input"
                      className="vault-lace-textarea"
                      value={personalMessage}
                      onChange={e => setPersonalMessage(e.target.value.slice(0, 2000))}
                      maxLength={2000}
                      placeholder="Tuliskan kata-kata tulus dari lubuk hati Anda..."
                      style={letterStyleToCss(letterStyle, "board")}
                    />
                  </div>
                </div>
                <div className="vault-letter-foot">
                  <span className="char-counter">{personalMessage.length} / 2000 karakter</span>
                  <span className="drop-hint">Ketik langsung di atas perkamen renda — hasilnya sama dengan yang dilihat penerima.</span>
                </div>
              </section>

              {/* CARD 4: CELEBRATION MOMENT, SKIN, AND HOOK */}
              <section className="vault-setup-card">
                <div className="card-step-badge">STEP 04</div>
                <h2 className="vault-setup-card-title">Celebration Moment</h2>
                <p className="vault-setup-card-sub">
                  Pilih momen yang dirayakan penerima. Pilihan ini menentukan judul pembuka,
                  skin penerima, dan animasi yang tampil sebelum isi brankas terbuka.
                </p>

                <div className="vault-moment-grid" role="radiogroup" aria-label="Pilih momen perayaan">
                  {VAULT_MOMENTS.map(option => {
                    const isActive = vaultMoment === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        role="radio"
                        aria-checked={isActive}
                        className={`vault-moment-card${isActive ? " is-active" : ""}`}
                        onClick={() => chooseMoment(option.id)}
                      >
                        <span className="vault-moment-card-kicker">{option.short}</span>
                        <strong>{option.name}</strong>
                        <em>{option.note}</em>
                        {isActive && <Check className="vault-option-check" aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>

                {vaultMoment === "custom" && (
                  <div className="vault-custom-moment-field">
                    <label htmlFor="vault-moment-label" className="vault-file-label">
                      Nama momen custom
                    </label>
                    <input
                      id="vault-moment-label"
                      type="text"
                      maxLength={40}
                      value={momentLabel}
                      onChange={e => setMomentLabel(e.target.value.slice(0, 40))}
                      placeholder="Contoh: Perpisahan SMA, Reuni 10 Tahun, Just Because..."
                      className="form-input"
                    />
                    <span className="char-counter">{momentLabel.length} / 40 karakter</span>
                  </div>
                )}

                <div
                  className="vault-option-block"
                  style={{ display: "grid", gap: "0.75rem", marginTop: "1rem" }}
                >
                  <span className="vault-toolbar-label">TULISAN LAYAR PEMBUKA PENERIMA</span>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: "0.75rem" }}>
                    <div>
                      <label htmlFor="vault-recipient-name" className="vault-file-label">
                        Nama Penerima (tampil di “UNTUK ...”)
                      </label>
                      <input
                        id="vault-recipient-name"
                        type="text"
                        maxLength={120}
                        value={recipientName}
                        onChange={e => setRecipientName(e.target.value)}
                        placeholder="Contoh: Nadia, Mama, Kak Raka..."
                        className="form-input"
                      />
                    </div>
                    <div>
                      <label htmlFor="vault-sender-name" className="vault-file-label">
                        Nama Pengirim (tampil di “Disimpan oleh ...”)
                      </label>
                      <input
                        id="vault-sender-name"
                        type="text"
                        maxLength={120}
                        value={senderName}
                        onChange={e => setSenderName(e.target.value)}
                        placeholder="Nama atau panggilan Anda"
                        className="form-input"
                      />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="vault-opening-note" className="vault-file-label">
                      Kalimat Pembuka Singkat <em>(opsional)</em>
                    </label>
                    <input
                      id="vault-opening-note"
                      type="text"
                      maxLength={160}
                      value={openingNote}
                      onChange={e => setOpeningNote(e.target.value.slice(0, 160))}
                      placeholder="Contoh: Terima kasih sudah menemani setiap langkahku sejauh ini."
                      className="form-input"
                    />
                    <span className="char-counter">{openingNote.length} / 160 karakter · Kosongkan jika hanya ingin menampilkan nama pengirim.</span>
                  </div>
                </div>

                <div className="vault-option-block">
                  <span className="vault-toolbar-label">SKIN PENERIMA</span>
                  <div className="vault-skin-grid" role="radiogroup" aria-label="Pilih skin penerima">
                    {VAULT_SKINS.map(option => {
                      const isActive = vaultSkin === option.id;
                      return (
                        <button
                          key={option.id}
                          type="button"
                          role="radio"
                          aria-checked={isActive}
                          className={`vault-skin-card${isActive ? " is-active" : ""}`}
                          onClick={() => setVaultSkin(option.id)}
                        >
                          <span className={`vault-skin-swatch skin-${option.id}`} aria-hidden="true">
                            <i />
                            <i />
                            <i />
                          </span>
                          <strong>{option.name}</strong>
                          <em>{option.tagline}</em>
                          {isActive && <Check className="vault-option-check" aria-hidden="true" />}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="vault-option-block">
                  <span className="vault-toolbar-label">HOOK ANIMASI</span>
                  <div className="vault-hook-stage" data-hook={vaultHook}>
                    <Suspense
                      fallback={
                        <span className="vault-hook-stage-fallback">
                          <HookEmblem aria-hidden="true" />
                        </span>
                      }
                    >
                      <CelebrationHook key={vaultHook} hookId={vaultHook} loop />
                    </Suspense>
                    <div className="vault-hook-stage-caption">
                      <strong>{hookOption.name}</strong>
                      <span>{hookOption.note}</span>
                    </div>
                  </div>

                  <div className="vault-hook-grid" role="radiogroup" aria-label="Pilih hook animasi">
                    {VAULT_HOOKS.map(hook => {
                      const isActive = vaultHook === hook.id;
                      const Icon = HOOK_ICONS[hook.id] || Gift;
                      return (
                        <button
                          key={hook.id}
                          type="button"
                          role="radio"
                          aria-checked={isActive}
                          className={`vault-hook-card${isActive ? " is-active" : ""}`}
                          onClick={() => setVaultHook(hook.id)}
                        >
                          <Icon aria-hidden="true" strokeWidth={1.4} />
                          <span>{hook.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </section>

              {/* MANDATORY SECRET WORD */}
              <section className="vault-setup-card vault-pin-mandatory-card">
                <div className="card-step-badge">WAJIB · KEAMANAN</div>
                <h2 className="vault-setup-card-title">Kata Unik Pembuka Brankas</h2>
                <p className="vault-setup-card-sub">
                  Buat pertanyaan petunjuk &amp; kata unik singkat (<strong>maksimal 3 kata</strong>)
                  yang hanya diketahui Anda dan penerima. Saat penerima memindai QR, mereka cukup menjawab
                  kata unik ini — tanpa kartu PIN gosok.
                </p>
                {hasExistingSecretWord && (
                  <p
                    style={{
                      margin: "0 0 0.85rem",
                      padding: "0.65rem 0.85rem",
                      borderRadius: "10px",
                      background: "rgba(31, 106, 60, 0.08)",
                      border: "1px solid rgba(31, 106, 60, 0.22)",
                      color: "#1f6a3c",
                      fontSize: "0.82rem",
                      lineHeight: 1.45,
                    }}
                  >
                    Kata unik sebelumnya sudah tersimpan aman. Kosongkan kolom Kata Unik di bawah bila
                    Anda hanya ingin mengubah isi kenangan tanpa mengganti kata unik.
                  </p>
                )}

                <div className="vault-pin-config-grid">
                  <label htmlFor="vault-secret-clue" className="vault-file-label">
                    Pertanyaan Petunjuk (Clue)
                  </label>
                  <input
                    id="vault-secret-clue"
                    type="text"
                    maxLength={120}
                    value={secretClue}
                    onChange={e => setSecretClue(e.target.value)}
                    placeholder="Contoh: Nama tempat pertama kali kita ketemu?"
                    className="form-input"
                  />

                  <label htmlFor="vault-secret-word" className="vault-file-label" style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span>{hasExistingSecretWord ? "Kata Unik Baru (Opsional, Maks. 3 Kata)" : "Kata Unik (Maks. 3 Kata)"}</span>
                    <span style={{ fontSize: "0.75rem", color: secretWordCount > 3 ? "#b91c1c" : "#6d5a52" }}>
                      {secretWordCount} / 3 kata
                    </span>
                  </label>
                  <input
                    id="vault-secret-word"
                    type="text"
                    autoComplete="off"
                    maxLength={60}
                    value={secretWord}
                    onChange={e => setSecretWord(e.target.value)}
                    placeholder={
                      hasExistingSecretWord
                        ? "Kosongkan jika tetap pakai kata unik sebelumnya"
                        : "Contoh: kopi kenangan (min. 4 karakter, maks. 3 kata)"
                    }
                    className="form-input"
                  />

                  <label htmlFor="vault-secret-word-confirm" className="vault-file-label">
                    {hasExistingSecretWord ? "Ulangi Kata Unik Baru" : "Ulangi Kata Unik"}
                  </label>
                  <input
                    id="vault-secret-word-confirm"
                    type="text"
                    autoComplete="off"
                    maxLength={60}
                    value={secretWordConfirm}
                    onChange={e => setSecretWordConfirm(e.target.value)}
                    placeholder={
                      hasExistingSecretWord
                        ? "Kosongkan jika tidak mengganti kata unik"
                        : "Ketik ulang kata unik yang sama"
                    }
                    className="form-input"
                  />
                </div>

                {secretWordCount > 3 && (
                  <p className="vault-pin-mismatch" role="alert">
                    Kata rahasia terlalu panjang ({secretWordCount} kata). Maksimal 3 kata saja.
                  </p>
                )}

                {normalizedSecretConfirm.length > 0 && normalizedSecretWord.length > 0 && normalizedSecretConfirm !== normalizedSecretWord && (
                  <p className="vault-pin-mismatch" role="alert">
                    Kata rahasia belum sama. Periksa kembali kedua kolom sebelum mengunci.
                  </p>
                )}

                <p className="drop-hint vault-pin-note">
                  <ShieldCheck aria-hidden="true" />
                  Huruf besar/kecil tidak berpengaruh saat penerima mengetik jawaban. Brankas akan
                  terkunci 15 menit jika salah menebak 5 kali.
                </p>
              </section>

              {/* ERRORS */}
              {uploadError && (
                <div className="vault-setup-error" role="alert">
                  {uploadError}
                </div>
              )}

              {/* ACTIONS: PREVIEW & SAVE */}
              <div className="vault-setup-action-group">
                <button
                  type="button"
                  className="vault-setup-preview-btn"
                  onClick={() => setPreviewModalOpen(true)}
                >
                  [ Preview What Recipient Will See ]
                </button>

                <button
                  type="submit"
                  disabled={isBusy}
                  className="hero-cta hero-cta-primary vault-setup-save-btn"
                >
                  {saving ? "Mengunci Kenangan..." : "KUNCI & SIMPAN BRANKAS MEMORI →"}
                </button>
              </div>

                </div>
              </div>

              <div className="vault-mobile-savebar">
                <span>Kenangan siap dikunci?</span>
                <button
                  type="submit"
                  aria-label="Kunci dan simpan brankas memori"
                  disabled={isBusy}
                >
                  {saving ? "Menyimpan..." : "Kunci & Simpan"}
                </button>
              </div>
            </form>
          </>
        )}
      </div>

      {/* RECIPIENT PREVIEW MODAL */}
      {previewModalOpen && (
        <div
          className="modal-overlay open"
          style={{ zIndex: 400 }}
          onClick={() => setPreviewModalOpen(false)}
        >
          <div
            className="vault-preview-modal-dialog"
            onClick={e => e.stopPropagation()}
          >
            <div className="vault-preview-modal-bar">
              <span>PREVIEW SIMULATION · WHAT RECIPIENT WILL SEE</span>
              <button
                type="button"
                className="vault-preview-close"
                onClick={() => setPreviewModalOpen(false)}
              >
                ✕ Close Preview
              </button>
            </div>
            <div className="vault-preview-content">
              <VaultExperience
                previewData={{
                  nama_pembeli: recipientName.trim() || order?.recipient_name || "Kamu",
                  dari: senderName.trim() || order?.sender_name || order?.customer_name || "Someone Special",
                  pesan_personal: personalMessage || "Pesan kenangan manis Anda...",
                  foto_vault: primaryPhotoPreview,
                  vault_photos: photos,
                  vault_photobooth_theme: photoboothTheme,
                  vault_photobooth_config: photoboothConfig as unknown as Record<string, unknown>,
                  vault_letter_style: letterStyle as unknown as Record<string, unknown>,
                  vault_moment: vaultMoment,
                  vault_moment_label: vaultMoment === "custom" ? momentLabel.trim() : "",
                  vault_opening_note: openingNote.trim(),
                  vault_skin: vaultSkin,
                  vault_hook_id: vaultHook,
                  audio_url:
                    audioSource === "spotify"
                      ? spotifyUrl.trim()
                      : audioPreview || audioUrl,
                  audio_durasi: audioDuration,
                  vault_audio_message: audioMessage.trim(),
                  video_url:
                    videoSource === "youtube"
                      ? videoUrl.trim()
                      : videoPreview || videoUrl,
                  bunga: order?.product_name || "Hydrangea macrophylla x Gypsophila paniculata",
                }}
              />
            </div>
          </div>
        </div>
      )}

      {/* FINAL LOCK CONFIRMATION */}
      {lockConfirmOpen && (
        <div
          className="modal-overlay open vault-lock-overlay"
          style={{ zIndex: 520 }}
          onClick={() => {
            if (!saving) setLockConfirmOpen(false);
          }}
        >
          <div
            className="vault-lock-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="vault-lock-title"
            onClick={e => e.stopPropagation()}
          >
            <span className="vault-lock-kicker">KONFIRMASI TERAKHIR</span>
            <h2 id="vault-lock-title" className="vault-lock-title">Kunci kenangan ini?</h2>
            <p className="vault-lock-lead">
              Setelah dikunci, brankas dijaga oleh Kata Unik Anda. Anda masih dapat membuka kembali
              untuk mengedit isi sebelum pesanan berstatus <strong>Selesai</strong> melalui verifikasi{" "}
              <strong>OTP Email</strong>.
            </p>

            <dl className="vault-lock-summary">
              <div>
                <dt>Penerima</dt>
                <dd>{recipientName.trim() || order?.recipient_name || "Kamu"}</dd>
              </div>
              <div>
                <dt>Momen</dt>
                <dd>
                  {momentOption.name}
                  {vaultMoment === "custom" && momentLabel.trim() ? ` — ${momentLabel.trim()}` : ""}
                </dd>
              </div>
              <div>
                <dt>Skin</dt>
                <dd>{skinOption.name}</dd>
              </div>
              <div>
                <dt>Foto</dt>
                <dd>{photos.length} foto</dd>
              </div>
              <div>
                <dt>Petunjuk</dt>
                <dd>{secretClue.trim() || "—"}</dd>
              </div>
              <div>
                <dt>Kata Unik</dt>
                <dd>{normalizedSecretWord || (hasExistingSecretWord ? "Tetap kata unik sebelumnya" : "—")}</dd>
              </div>
            </dl>

            {uploadError && (
              <div className="vault-setup-error" role="alert">
                {uploadError}
              </div>
            )}

            <div className="vault-lock-actions">
              <button
                type="button"
                className="btn-pill btn-pill-secondary"
                onClick={() => setLockConfirmOpen(false)}
                disabled={saving}
              >
                Kembali periksa
              </button>
              <button
                type="button"
                className="hero-cta hero-cta-primary vault-lock-submit"
                onClick={() => void performSave()}
                disabled={saving}
              >
                {saving ? "Mengunci..." : "Ya, kunci sekarang →"}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* EMAIL OTP VERIFICATION MODAL (UNLOCK VAULT / RESET SECRET WORD) */}
      {otpModalPurpose && (
        <div
          className="modal-overlay open vault-lock-overlay"
          style={{ zIndex: 530 }}
          onClick={() => {
            if (!otpBusy && !otpSending) setOtpModalPurpose(null);
          }}
        >
          <div
            className="vault-lock-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="vault-email-otp-title"
            onClick={e => e.stopPropagation()}
          >
            <span className="vault-lock-kicker">VERIFIKASI OTP EMAIL</span>
            <h2 id="vault-email-otp-title" className="vault-lock-title">
              {otpModalPurpose === "unlock_vault"
                ? "Buka Kunci Edit Memory Vault"
                : "Reset Kata Unik Memory Vault"}
            </h2>
            <p className="vault-lock-lead">
              {hasCustomerEmail ? (
                <>
                  Kode OTP 6 digit akan dikirim ke email terdaftar{" "}
                  <strong>{maskedEmail}</strong> untuk menjaga privasi Memory Vault Anda.
                </>
              ) : (
                <>
                  Alamat email pemulihan belum terdaftar pada pesanan ini. Hubungi Concierge WhatsApp A Chapter untuk mendaftarkan email Anda terlebih dahulu.
                </>
              )}
            </p>

            {hasCustomerEmail ? (
              <form onSubmit={handleConfirmEmailOtp} style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
                <button
                  type="button"
                  className="btn-pill btn-pill-secondary"
                  disabled={otpSending || otpCooldown > 0}
                  onClick={() => void handleRequestEmailOtp()}
                  style={{ width: "100%" }}
                >
                  {otpSending
                    ? "Mengirim kode OTP ke email..."
                    : otpCooldown > 0
                      ? `Kirim ulang OTP (${otpCooldown}d)`
                      : otpSent
                        ? "Kirim Ulang Kode OTP ke Email"
                        : "Kirim Kode OTP ke Email"}
                </button>

                {otpInfo && (
                  <p
                    role="status"
                    style={{
                      margin: 0,
                      padding: "0.65rem 0.85rem",
                      borderRadius: "10px",
                      background: "rgba(31, 106, 60, 0.1)",
                      color: "#1f6a3c",
                      fontSize: "0.84rem",
                    }}
                  >
                    {otpInfo}
                  </p>
                )}

                <div>
                  <label htmlFor="vault-setup-email-otp" className="vault-file-label">
                    Kode OTP 6 Digit dari Email
                  </label>
                  <input
                    id="vault-setup-email-otp"
                    type="tel"
                    inputMode="numeric"
                    maxLength={6}
                    value={otpCode}
                    onChange={e => setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    placeholder="000000"
                    className="form-input"
                    style={{ textAlign: "center", letterSpacing: "0.24em", fontWeight: 700, fontSize: "1.1rem" }}
                  />
                </div>

                {otpModalPurpose === "reset_secret_word" && (
                  <>
                    <div>
                      <label htmlFor="vault-reset-clue" className="vault-file-label">
                        Pertanyaan Petunjuk (Clue) Baru
                      </label>
                      <input
                        id="vault-reset-clue"
                        type="text"
                        maxLength={120}
                        value={resetClue}
                        onChange={e => setResetClue(e.target.value)}
                        placeholder="Contoh: Tempat pertama kali kita ketemu?"
                        className="form-input"
                      />
                    </div>
                    <div>
                      <label htmlFor="vault-reset-word" className="vault-file-label">
                        Kata Unik Baru (Min. 4 karakter, maks. 3 kata)
                      </label>
                      <input
                        id="vault-reset-word"
                        type="text"
                        autoComplete="off"
                        maxLength={60}
                        value={resetWord}
                        onChange={e => setResetWord(e.target.value)}
                        placeholder="Contoh: kopi kenangan"
                        className="form-input"
                      />
                    </div>
                    <div>
                      <label htmlFor="vault-reset-word-confirm" className="vault-file-label">
                        Ulangi Kata Unik Baru
                      </label>
                      <input
                        id="vault-reset-word-confirm"
                        type="text"
                        autoComplete="off"
                        maxLength={60}
                        value={resetWordConfirm}
                        onChange={e => setResetWordConfirm(e.target.value)}
                        placeholder="Ketik ulang kata unik baru"
                        className="form-input"
                      />
                    </div>
                  </>
                )}

                {otpError && (
                  <div className="vault-setup-error" role="alert">
                    {otpError}
                  </div>
                )}

                <div className="vault-lock-actions">
                  <button
                    type="button"
                    className="btn-pill btn-pill-secondary"
                    onClick={() => setOtpModalPurpose(null)}
                    disabled={otpBusy}
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    className="hero-cta hero-cta-primary vault-lock-submit"
                    disabled={otpBusy || otpCode.length !== 6}
                  >
                    {otpBusy
                      ? "Memverifikasi..."
                      : otpModalPurpose === "unlock_vault"
                        ? "Verifikasi & Buka Edit →"
                        : "Verifikasi & Simpan Kata Unik →"}
                  </button>
                </div>
              </form>
            ) : (
              <div className="vault-lock-actions">
                <button
                  type="button"
                  className="btn-pill btn-pill-secondary"
                  onClick={() => setOtpModalPurpose(null)}
                >
                  Tutup
                </button>
                <a
                  href={`https://wa.me/${whatsappNumber}?text=${encodeURIComponent(
                    `Halo A Chapter Concierge, saya ingin mendaftarkan email pemulihan untuk pesanan #${orderLabel} agar bisa memakai OTP Memory Vault.`
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hero-cta hero-cta-primary vault-lock-submit"
                >
                  Hubungi Concierge WA →
                </a>
              </div>
            )}
          </div>
        </div>
      )}

      <PhotoboothCameraModal
        open={cameraModalOpen}
        onClose={() => setCameraModalOpen(false)}
        slotPreviews={photoSlots.map(slot => slot.preview || slot.url)}
        layoutSlots={activeLayoutMeta.slots}
        initialSlot={cameraInitialSlot}
        activeFilter={photoboothConfig.filter}
        onChangeFilter={filter => updatePhotoboothConfig("filter", filter)}
        onCaptureSlot={async (slot, file) => {
          await uploadFile(file, "photo", slot);
        }}
      />
    </main>
  );
}
