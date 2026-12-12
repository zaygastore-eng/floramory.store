import React, { useEffect, useMemo, useRef, useState } from "react";
import { useRoute } from "wouter";
import {
  fetchVaultPreview,
  fetchWhatsAppNumber,
  openVault,
  requestVaultOtp,
  getVaultAudioUrl,
  type Product,
  type VaultAuthMode,
} from "@/lib/api";
import { resolveVaultMedia } from "@/lib/media";
import { normalizeWhatsApp } from "@/lib/site";
import { applyProductMeta, applyNoIndexMeta } from "@/lib/seo";
import {
  getPhotoboothTheme,
  normalizeLetterStyle,
  normalizePhotoboothConfig,
  resolveVaultCelebration,
  vaultMomentTitle,
} from "@/lib/vaultDesign";
import VaultStoryExperience, { type VaultStorySkin } from "@/components/VaultStoryExperience";

const WA_FALLBACK = "6281380046150";

export default function VaultExperience({
  params,
  productIdOverride,
  previewData,
}: {
  params?: { id?: string };
  productIdOverride?: string;
  previewData?: Partial<Product>;
}) {
  const [, matchVault] = useRoute("/vault/:id");
  const [, matchV] = useRoute("/v/:id");
  const queryParamId = typeof window !== "undefined"
    ? new URLSearchParams(window.location.search).get("id") || ""
    : "";

  const vaultId = productIdOverride || params?.id || matchVault?.id || matchV?.id || queryParamId;

  const [product, setProduct] = useState<Product | null>(null);
  const [loading, setLoading] = useState(!previewData);
  const [error, setError] = useState(false);
  const [waNumber, setWaNumber] = useState(WA_FALLBACK);

  // OTP / PIN Unlock state
  const [vaultUnlocked, setVaultUnlocked] = useState(Boolean(previewData));
  const [authMode, setAuthMode] = useState<VaultAuthMode>("pin");
  const [secretClue, setSecretClue] = useState("");
  const [secretWordInput, setSecretWordInput] = useState("");
  const [maskedWhatsapp, setMaskedWhatsapp] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otpSending, setOtpSending] = useState(false);
  const [otpCooldown, setOtpCooldown] = useState(0);
  const [otpInfo, setOtpInfo] = useState("");
  const [pinDigits, setPinDigits] = useState<string[]>(() => Array(6).fill(""));
  const [pinBusy, setPinBusy] = useState(false);
  const [pinMessage, setPinMessage] = useState("");
  const [pinLocked, setPinLocked] = useState(false);
  const pinInputRefs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    if (otpCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setOtpCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [otpCooldown]);

  const celebration = resolveVaultCelebration(product);
  const isCelebration = celebration.isCelebration;

  useEffect(() => {
    if (previewData) {
      setProduct({
        id: "preview",
        nama_produk: previewData.nama_produk || "The Botanical Keepsake",
        tier: previewData.tier || "classic",
        harga: previewData.harga || "350000",
        deskripsi: previewData.deskripsi || "",
        foto_produk: previewData.foto_produk || "",
        bunga: previewData.bunga || "Hydrangea macrophylla × Gypsophila paniculata",
        bahan: previewData.bahan || "UV Bio-Epoxy",
        ukuran: previewData.ukuran || "15x20 cm",
        nama_pembeli: previewData.nama_pembeli || "You",
        dari: previewData.dari || "Someone Special",
        pesan_personal: previewData.pesan_personal || "",
        foto_qr: previewData.foto_qr || "",
        audio_url: previewData.audio_url || "",
        audio_durasi: previewData.audio_durasi || 0,
        video_url: previewData.video_url || "",
        foto_vault: previewData.foto_vault || "",
        vault_photos: previewData.vault_photos || [],
        vault_photobooth_theme: previewData.vault_photobooth_theme || "",
        vault_photobooth_config: previewData.vault_photobooth_config || {},
        vault_letter_style: previewData.vault_letter_style || {},
        vault_moment: previewData.vault_moment || null,
        vault_moment_label: previewData.vault_moment_label || "",
        vault_skin: previewData.vault_skin || "",
        vault_hook_id: previewData.vault_hook_id || "",
        vault_audio_message: previewData.vault_audio_message || "",
        is_catalog: false,
      });
      setVaultUnlocked(true);
      setLoading(false);
      return;
    }

    if (!vaultId) {
      setError(true);
      setLoading(false);
      return;
    }

    let active = true;

    fetchWhatsAppNumber().then((num) => {
      if (active) setWaNumber(normalizeWhatsApp(num) || WA_FALLBACK);
    });

    const tokenKey = (id: string) => `fm_vault_token_${id}`;

    const loadVault = async () => {
      setLoading(true);
      setError(false);
      setVaultUnlocked(false);
      setPinDigits(["", "", "", "", "", ""]);
      setSecretClue("");
      setSecretWordInput("");
      setPinMessage("");
      setOtpSent(false);
      setOtpCooldown(0);
      const preview = await fetchVaultPreview(vaultId);
      if (!active) return;
      if (!preview) {
        setError(true);
        return;
      }

      let current = preview.product;
      setProduct(current);
      setAuthMode(preview.authMode);
      setSecretClue(preview.secretClue || "");
      setMaskedWhatsapp(preview.maskedWhatsapp || "");
      setPinLocked(preview.locked);
      if (preview.cooldownSeconds && preview.cooldownSeconds > 0) {
        setOtpCooldown(preview.cooldownSeconds);
        setOtpSent(true);
      }

      applyProductMeta({
        id: current.id,
        nama_produk: `${current.nama_pembeli ? `Memoir untuk ${current.nama_pembeli}` : current.nama_produk} — A Chapter Memory Vault`,
        deskripsi: "A secret digital chapter preserved in eternal botanical form.",
        imageUrl: current.foto_vault || current.foto_produk,
      });
      applyNoIndexMeta(document.title);

      if (preview.unlocked) {
        setVaultUnlocked(true);
        return;
      }

      let savedToken = "";
      try {
        savedToken =
          localStorage.getItem(tokenKey(current.id)) ||
          sessionStorage.getItem(tokenKey(current.id)) ||
          "";
      } catch {
        savedToken = "";
      }
      if (!savedToken) return;

      const opened = await openVault(current.id, { token: savedToken });
      if (!active) return;
      if (opened.ok && opened.product) {
        current = opened.product;
        setProduct(current);
        setVaultUnlocked(true);
        if (opened.token) {
          try {
            localStorage.setItem(tokenKey(current.id), opened.token);
          } catch {
            // storage tidak tersedia: tetap tampilkan konten sesi ini
          }
        }
        return;
      }
      try {
        localStorage.removeItem(tokenKey(current.id));
        sessionStorage.removeItem(tokenKey(current.id));
      } catch {
        // ignore
      }
    };

    loadVault()
      .catch(() => {
        if (active) setError(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [vaultId, previewData]);

  const handlePinDigitChange = (index: number, val: string) => {
    const digitsOnly = val.replace(/\D/g, "");
    const digit = digitsOnly.slice(-1);
    const updated = [...pinDigits];
    updated[index] = digit;
    setPinDigits(updated);
    setPinMessage("");

    if (digit && index < 5) {
      pinInputRefs.current[index + 1]?.focus();
    }
  };

  const handlePinPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
    if (!pasted) return;
    const updated = [...pinDigits];
    for (let i = 0; i < pasted.length; i++) {
      updated[i] = pasted[i];
    }
    setPinDigits(updated);
    pinInputRefs.current[Math.min(pasted.length, 5)]?.focus();
  };

  const handleRequestOtp = async () => {
    if (!product || otpSending || otpCooldown > 0) return;
    setOtpSending(true);
    setPinMessage("");
    setOtpInfo("");
    try {
      const res = await requestVaultOtp(product.id);
      if (!res.ok) {
        setPinMessage(res.message || "Gagal mengirim kode OTP ke WhatsApp.");
        setPinLocked(Boolean(res.locked));
        if (res.cooldownSeconds && res.cooldownSeconds > 0) {
          setOtpCooldown(res.cooldownSeconds);
        }
        return;
      }
      setOtpSent(true);
      if (res.maskedWhatsapp) setMaskedWhatsapp(res.maskedWhatsapp);
      setOtpCooldown(res.cooldownSeconds || 60);
      setOtpInfo(
        res.message ||
          `Kode OTP 6 digit telah dikirim ke WhatsApp ${res.maskedWhatsapp || maskedWhatsapp}. Berlaku 5 menit.`
      );
      window.setTimeout(() => pinInputRefs.current[0]?.focus(), 80);
    } catch (err) {
      setPinMessage(err instanceof Error ? err.message : "Gagal mengirim kode OTP.");
    } finally {
      setOtpSending(false);
    }
  };

  const handleVerifyPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!product) return;

    const isPassphrase = authMode === "passphrase";
    const normalizedPassphrase = secretWordInput.trim().toLowerCase().replace(/\s+/g, " ");
    const passphraseWords = normalizedPassphrase ? normalizedPassphrase.split(" ").filter(Boolean).length : 0;
    const pin = pinDigits.join("");

    if (isPassphrase) {
      if (!normalizedPassphrase || passphraseWords > 3) {
        setPinMessage("Masukkan kata rahasia (maksimal 3 kata).");
        return;
      }
    } else if (authMode === "whatsapp_otp" ? !/^\d{6}$/.test(pin) : !/^\d{4,6}$/.test(pin)) {
      return;
    }

    setPinBusy(true);
    setPinMessage("");
    setPinLocked(false);

    try {
      const res = await openVault(
        product.id,
        isPassphrase ? { passphrase: normalizedPassphrase } : { pin }
      );
      if (!res.ok || !res.verified) {
        setPinMessage(
          res.message ||
            (isPassphrase
              ? "Kata rahasia tidak cocok. Periksa petunjuk di atas lalu coba lagi."
              : authMode === "whatsapp_otp"
                ? "Kode OTP tidak sesuai. Periksa kembali pesan WhatsApp Anda."
                : "PIN rahasia tidak sesuai. Periksa kartu ucapan.")
        );
        setPinLocked(Boolean(res.locked));
        return;
      }
      if (res.product) setProduct(res.product);
      if (res.token) {
        try {
          localStorage.setItem(`fm_vault_token_${product.id}`, res.token);
        } catch {
          // storage tidak tersedia: konten tetap tampil untuk sesi ini
        }
      }
      setVaultUnlocked(true);
    } catch (err) {
      setPinMessage(
        err instanceof Error
          ? err.message
          : isPassphrase
            ? "Terjadi kesalahan saat memeriksa kata rahasia."
            : authMode === "whatsapp_otp"
              ? "Terjadi kesalahan saat memverifikasi OTP."
              : "Terjadi kesalahan saat memeriksa PIN."
      );
    } finally {
      setPinBusy(false);
    }
  };

  const photos = useMemo(() => {
    const savedVaultPhotos = (product?.vault_photos || []).filter(
      (url) => Boolean(url && url.trim())
    );
    const list: string[] = [];
    if (savedVaultPhotos.length > 0) {
      list.push(...savedVaultPhotos);
    } else if (product?.foto_vault && product.foto_vault.trim()) {
      list.push(product.foto_vault.trim());
    }
    if (list.length === 0 && product?.foto_produk && product.foto_produk.trim()) {
      list.push(product.foto_produk.trim());
    }
    if (list.length === 0) {
      list.push("/opengraph.jpg");
    }
    return list;
  }, [product]);

  if (loading) {
    return (
      <div className="vault-memoir-loading public-v2">
        <div className="vault-wax-seal-hero pulse" aria-hidden="true">
          <span className="wax-seal-circle">
            <img src="/a-chapter-logo-light.png" alt="" className="wax-seal-logo-img" />
          </span>
        </div>
        <p className="vault-loading-text">Membuka Brankas Memoar Rahasia...</p>
      </div>
    );
  }

  if (error || !product) {
    return (
      <div className="vault-memoir-wrapper public-v2">
        <div className="vault-memoir-container" style={{ textAlign: "center" }}>
          <div className="vault-wax-seal-hero" aria-hidden="true">
            <span className="wax-seal-circle">✦</span>
          </div>
          <h1 className="vault-hero-error-title" style={{ marginTop: "1.25rem" }}>Brankas Tidak Ditemukan</h1>
          <p className="vault-hero-dedication" style={{ margin: "1rem auto 2rem" }}>
            Kode QR ini mungkin sudah kedaluwarsa atau belum dikonfigurasi oleh pengirim.
          </p>
          <a
            href={`https://wa.me/${waNumber}?text=${encodeURIComponent("Halo A Chapter Concierge, saya membutuhkan bantuan terkait QR Memory Vault.")}`}
            target="_blank"
            rel="noopener noreferrer"
            className="hero-cta hero-cta-primary"
          >
            Hubungi Concierge WhatsApp →
          </a>
        </div>
      </div>
    );
  }

  const { audioMedia, videoMedia } = resolveVaultMedia(product.audio_url, product.video_url);
  const hasCustomLetter = Boolean(product.pesan_personal && product.pesan_personal.trim());
  const letterBody = hasCustomLetter
    ? product.pesan_personal
    : "Setiap bunga A Chapter dirangkai untuk menyimpan kenangan abadi. Karya seni botani ini diawetkan dengan cermat di laboratorium agar keindahan dan ketulusan momen istimewa Anda tetap mekar selamanya.";

  const recipient = product.nama_pembeli || "kamu";
  const sender = product.dari || "seseorang yang menyayangi kamu";
  const moment = celebration.moment;
  const storySkin: VaultStorySkin = isCelebration ? celebration.skin.id : "atelier";
  const storyEyebrow = isCelebration
    ? moment?.eyebrow || "SEBUAH MOMEN SPESIAL"
    : "A SECRET CHAPTER PRESERVED";
  const storyTitle = isCelebration && moment
    ? vaultMomentTitle(moment, recipient, celebration.label)
    : product.nama_pembeli
      ? `Memoar untuk ${product.nama_pembeli}`
      : "Babak Kenangan Abadi";

  const stripTheme = getPhotoboothTheme(product.vault_photobooth_theme);
  const stripConfig = normalizePhotoboothConfig(product.vault_photobooth_config);
  const letterStyle = normalizeLetterStyle(product.vault_letter_style);

  const audioSrcResolved =
    audioMedia.type !== "spotify" && audioMedia.isAudio && audioMedia.url
      ? getVaultAudioUrl(audioMedia.url)
      : "";

  const audioQuote = product.vault_audio_message?.trim()
    ? product.vault_audio_message.trim()
    : audioMedia.type === "spotify"
      ? product.pesan_personal?.trim() || "Lagu yang dipilih khusus untuk mewakili setiap rasa yang tak sempat terucap."
      : "Dengarkan dengan saksama suara yang dirangkai untuk menemani babak terindah hidupmu.";

  const isWhatsappOtp = authMode === "whatsapp_otp";
  const isPassphrase = authMode === "passphrase";
  const secretWordCount = secretWordInput.trim()
    ? secretWordInput.trim().split(/\s+/).filter(Boolean).length
    : 0;

  const pinCard = (
    <div
      className={`vault-pin-card${isCelebration ? " celebration-pin-card" : ""}`}
      role="dialog"
      aria-label={
        isPassphrase
          ? "Verifikasi Kata Rahasia Brankas"
          : isWhatsappOtp
            ? "Verifikasi OTP WhatsApp Brankas"
            : "Verifikasi PIN Brankas"
      }
    >
      <div className="vault-pin-icon" aria-hidden="true">🔒</div>
      <h2 className="vault-pin-heading">
        {isPassphrase
          ? "Masukkan Kata Rahasia"
          : isWhatsappOtp
            ? "Verifikasi WhatsApp Penerima"
            : "Brankas Memori Terkunci"}
      </h2>
      <p className="vault-pin-desc">
        {isPassphrase
          ? `Brankas kenangan dari ${sender} dijaga dengan kata rahasia pribadi.`
          : isWhatsappOtp
            ? `Untuk menjaga privasi kenangan dari ${sender}, kirim kode OTP 6 digit ke WhatsApp penerima (${maskedWhatsapp || "terdaftar"}).`
            : isCelebration
              ? `Masukkan 6 digit PIN dari kartu ucapan fisik untuk membuka ${moment?.name.toLowerCase() || "momen"} yang disiapkan ${sender}.`
              : "Karya botani ini membawa pesan pribadi rahasia. Masukkan 6 digit PIN dari kartu ucapan fisik untuk membuka memori Anda."}
      </p>

      {isPassphrase && secretClue && (
        <div
          style={{
            width: "100%",
            margin: "0 0 1rem",
            padding: "0.85rem 1rem",
            borderRadius: "12px",
            background: "rgba(197, 168, 128, 0.14)",
            border: "1px solid rgba(197, 168, 128, 0.42)",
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
              opacity: 0.72,
              marginBottom: "0.28rem",
            }}
          >
            Petunjuk dari {sender}
          </span>
          <strong style={{ fontSize: "0.96rem", lineHeight: 1.45 }}>
            “{secretClue}”
          </strong>
        </div>
      )}

      {isWhatsappOtp && (
        <div style={{ width: "100%", marginBottom: "1rem" }}>
          <button
            type="button"
            disabled={otpSending || otpCooldown > 0 || pinLocked}
            onClick={handleRequestOtp}
            className={`hero-cta ${otpSent ? "hero-cta-secondary" : "hero-cta-primary"} vault-pin-submit`}
            style={{ width: "100%" }}
          >
            {otpSending
              ? "Mengirim OTP ke WhatsApp..."
              : otpCooldown > 0
                ? `Kirim ulang OTP (${otpCooldown}d)`
                : otpSent
                  ? "Kirim Ulang Kode OTP"
                  : "KIRIM KODE OTP KE WHATSAPP"}
          </button>
          {otpInfo && (
            <p
              role="status"
              className="vault-pin-message"
              style={{ marginTop: "0.55rem", color: "#2d6a4f", background: "rgba(45, 106, 79, 0.08)" }}
            >
              {otpInfo}
            </p>
          )}
        </div>
      )}

      <form onSubmit={handleVerifyPin} className="vault-pin-form">
        {isPassphrase ? (
          <div style={{ width: "100%", marginBottom: "0.85rem" }}>
            <input
              type="text"
              autoComplete="off"
              maxLength={60}
              value={secretWordInput}
              onChange={(e) => {
                setSecretWordInput(e.target.value);
                setPinMessage("");
              }}
              placeholder="Ketik kata rahasia (maks. 3 kata)..."
              aria-label="Kata rahasia pembuka brankas"
              className="form-input"
              style={{
                width: "100%",
                textAlign: "center",
                fontSize: "1rem",
                padding: "0.8rem 1rem",
                borderRadius: "12px",
              }}
            />
            <span
              style={{
                display: "block",
                marginTop: "0.35rem",
                fontSize: "0.74rem",
                textAlign: "center",
                color: secretWordCount > 3 ? "#b91c1c" : "rgba(117, 108, 100, 0.9)",
              }}
            >
              {secretWordCount > 3
                ? `Maksimal 3 kata (${secretWordCount}/3)`
                : "Huruf besar/kecil tidak berpengaruh"}
            </span>
          </div>
        ) : (
          <div className="vault-pin-inputs">
            {Array.from({ length: 6 }, (_, i) => (
              <input
                key={i}
                ref={el => { pinInputRefs.current[i] = el; }}
                type="tel"
                inputMode="numeric"
                autoComplete={i === 0 ? "one-time-code" : "off"}
                maxLength={1}
                className="vault-pin-digit"
                value={pinDigits[i]}
                onChange={e => handlePinDigitChange(i, e.target.value)}
                onKeyDown={e => {
                  if (e.key === "Backspace" && !pinDigits[i] && i > 0) {
                    pinInputRefs.current[i - 1]?.focus();
                  }
                }}
                onPaste={handlePinPaste}
                aria-label={isWhatsappOtp ? `Digit OTP ke-${i + 1}` : `Digit PIN ke-${i + 1}`}
              />
            ))}
          </div>
        )}

        {pinMessage && (
          <p role="alert" className={`vault-pin-message${pinLocked ? " locked" : ""}`}>
            {pinMessage}
          </p>
        )}

        <button
          type="submit"
          disabled={
            pinBusy ||
            pinLocked ||
            (isPassphrase
              ? !secretWordInput.trim() || secretWordCount > 3
              : pinDigits.filter(Boolean).length < (isWhatsappOtp || isCelebration ? 6 : 4))
          }
          className="hero-cta hero-cta-primary vault-pin-submit"
        >
          {pinBusy
            ? "Memverifikasi..."
            : isPassphrase
              ? "BUKA BRANKAS MEMORI →"
              : isWhatsappOtp
                ? "VERIFIKASI & BUKA BRANKAS →"
                : "BUKA BRANKAS MEMORI →"}
        </button>

        <a
          href={`https://wa.me/${waNumber}?text=${encodeURIComponent(
            isPassphrase
              ? `Halo A Chapter, saya butuh bantuan membuka Memory Vault produk ID ${product.id}.`
              : isWhatsappOtp
                ? `Halo A Chapter, saya butuh bantuan OTP WhatsApp untuk membuka Memory Vault produk ID ${product.id}.`
                : `Halo A Chapter, kartu kado saya untuk produk ID ${product.id} tidak terbaca. Mohon bantuan PIN.`
          )}`}
          target="_blank"
          rel="noopener noreferrer"
          className="vault-pin-help-link"
        >
          {isPassphrase
            ? "Lupa kata rahasia? Tanyakan ke pengirim atau hubungi Concierge"
            : isWhatsappOtp
              ? "Nomor WhatsApp berubah atau kode tidak masuk? Bantuan Concierge"
              : "PIN tidak terbaca atau hilang? Bantuan WhatsApp"}
        </a>
      </form>
    </div>
  );

  if (!vaultUnlocked) {
    return (
      <div
        className={`vault-memoir-wrapper public-v2 vault-experience${isCelebration ? " is-celebration" : " is-archive"}`}
        data-skin={isCelebration ? celebration.skin.id : undefined}
        data-moment={moment?.id}
        data-hook={isCelebration ? celebration.hook.id : undefined}
      >
        <div className="vault-celebration-shell">
          <header className="celebration-hero">
            <span className="celebration-eyebrow">{storyEyebrow}</span>
            <h1 className="celebration-script">{storyTitle}</h1>
            <p className="celebration-for">UNTUK {recipient}</p>
            <p className="celebration-from">Disiapkan oleh {sender}</p>
          </header>
          {pinCard}
          <p className="celebration-footnote">
            {isWhatsappOtp
              ? "A Chapter Botanical Atelier · Dilindungi verifikasi OTP WhatsApp resmi"
              : "A Chapter Botanical Atelier · PIN fisik ada di dalam boks kado"}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`vault-memoir-wrapper public-v2 vault-experience is-story-mode${isCelebration ? " is-celebration" : " is-archive"}`}
      data-skin={isCelebration ? celebration.skin.id : undefined}
      data-moment={moment?.id}
      data-hook={isCelebration ? celebration.hook.id : undefined}
    >
      <VaultStoryExperience
        mode="vault"
        recipient={recipient}
        sender={sender}
        eyebrow={storyEyebrow}
        title={storyTitle}
        subtitle={
          isCelebration && moment?.note
            ? `${moment.note} Disimpan oleh ${sender}.`
            : `Disimpan selamanya oleh ${sender} bersama karya botani abadi ini.`
        }
        skin={storySkin}
        hookId={isCelebration ? celebration.hook.id : null}
        audioMedia={audioMedia}
        audioSrcResolved={audioSrcResolved}
        audioDuration={product.audio_durasi}
        audioQuote={audioQuote}
        letterBody={letterBody}
        letterStyle={letterStyle}
        hasCustomLetter={hasCustomLetter}
        photos={photos}
        photoboothTheme={stripTheme}
        photoboothConfig={stripConfig}
        videoMedia={videoMedia}
        initialStage="opening"
      />
    </div>
  );
}
