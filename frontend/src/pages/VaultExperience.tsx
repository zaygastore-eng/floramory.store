import React, { useEffect, useMemo, useState } from "react";
import { useRoute } from "wouter";
import {
  confirmVaultSecretReset,
  fetchVaultPreview,
  fetchWhatsAppNumber,
  openVault,
  requestVaultSecretResetOtp,
  getVaultAudioUrl,
  type Product,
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

const WA_FALLBACK = "62818575645";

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

  // Kata Unik Unlock & Email OTP Recovery state
  const [vaultUnlocked, setVaultUnlocked] = useState(Boolean(previewData));
  const [secretClue, setSecretClue] = useState("");
  const [secretWordInput, setSecretWordInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [gateMessage, setGateMessage] = useState("");
  const [gateLocked, setGateLocked] = useState(false);

  const [hasRecoveryEmail, setHasRecoveryEmail] = useState(false);
  const [maskedRecoveryEmail, setMaskedRecoveryEmail] = useState("");
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [recoveryOtpSent, setRecoveryOtpSent] = useState(false);
  const [recoverySending, setRecoverySending] = useState(false);
  const [recoveryCooldown, setRecoveryCooldown] = useState(0);
  const [recoveryOtpCode, setRecoveryOtpCode] = useState("");
  const [recoveryNewClue, setRecoveryNewClue] = useState("");
  const [recoveryNewWord, setRecoveryNewWord] = useState("");
  const [recoveryNewWordConfirm, setRecoveryNewWordConfirm] = useState("");
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [recoveryMessage, setRecoveryMessage] = useState("");
  const [recoverySuccessNotice, setRecoverySuccessNotice] = useState("");

  useEffect(() => {
    if (recoveryCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setRecoveryCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [recoveryCooldown]);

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
        vault_opening_note: previewData.vault_opening_note || "",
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
      setSecretClue("");
      setSecretWordInput("");
      setGateMessage("");
      setRecoveryOpen(false);

      const preview = await fetchVaultPreview(vaultId);
      if (!active) return;
      if (!preview) {
        setError(true);
        return;
      }

      let current = preview.product;
      setProduct(current);
      setSecretClue(preview.secretClue || "");
      setHasRecoveryEmail(Boolean(preview.hasRecoveryEmail));
      setMaskedRecoveryEmail(preview.maskedRecoveryEmail || "");
      if (preview.recoveryCooldownSeconds && preview.recoveryCooldownSeconds > 0) {
        setRecoveryCooldown(preview.recoveryCooldownSeconds);
      }
      setGateLocked(preview.locked);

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

  const handleRequestSecretResetOtp = async () => {
    if (!product || recoverySending || recoveryCooldown > 0) return;
    setRecoverySending(true);
    setRecoveryMessage("");
    try {
      const res = await requestVaultSecretResetOtp(product.id);
      if (!res.ok) {
        setRecoveryMessage(res.message || "Gagal mengirim kode OTP ke email.");
        if (res.cooldownSeconds && res.cooldownSeconds > 0) {
          setRecoveryCooldown(res.cooldownSeconds);
        }
        return;
      }
      setRecoveryOtpSent(true);
      if (res.maskedEmail) setMaskedRecoveryEmail(res.maskedEmail);
      setRecoveryCooldown(res.cooldownSeconds || 60);
      setRecoveryMessage(
        res.message || `Kode OTP 6 digit telah dikirim ke email pengirim (${res.maskedEmail || maskedRecoveryEmail}).`
      );
    } catch (err) {
      setRecoveryMessage(err instanceof Error ? err.message : "Gagal mengirim kode OTP ke email.");
    } finally {
      setRecoverySending(false);
    }
  };

  const handleConfirmSecretReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!product || recoveryBusy) return;
    const cleanOtp = recoveryOtpCode.replace(/\D/g, "");
    const cleanClue = recoveryNewClue.trim();
    const normWord = recoveryNewWord.trim().toLowerCase().replace(/\s+/g, " ");
    const normConfirm = recoveryNewWordConfirm.trim().toLowerCase().replace(/\s+/g, " ");
    const wordCount = normWord ? normWord.split(" ").filter(Boolean).length : 0;

    if (!/^\d{6}$/.test(cleanOtp)) {
      setRecoveryMessage("Masukkan 6 digit kode OTP dari email pengirim.");
      return;
    }
    if (cleanClue.length < 3) {
      setRecoveryMessage("Tuliskan pertanyaan petunjuk (clue) minimal 3 karakter.");
      return;
    }
    if (normWord.length < 4 || normWord.length > 60 || wordCount > 3) {
      setRecoveryMessage("Kata unik baru harus 4–60 karakter dan maksimal 3 kata.");
      return;
    }
    if (normWord !== normConfirm) {
      setRecoveryMessage("Konfirmasi kata unik baru belum sama.");
      return;
    }

    setRecoveryBusy(true);
    setRecoveryMessage("");
    try {
      const res = await confirmVaultSecretReset(product.id, {
        otp_code: cleanOtp,
        secret_clue: cleanClue,
        secret_word: normWord,
      });
      if (!res.ok) {
        setRecoveryMessage(res.message || "Gagal memperbarui Kata Unik.");
        return;
      }
      setSecretClue(res.secretClue || cleanClue);
      setSecretWordInput("");
      setGateLocked(false);
      setGateMessage("");
      setRecoveryOpen(false);
      setRecoveryOtpCode("");
      setRecoveryNewWord("");
      setRecoveryNewWordConfirm("");
      setRecoverySuccessNotice("Kata unik berhasil diperbarui! Masukkan Kata Unik baru untuk membuka brankas.");
    } catch (err) {
      setRecoveryMessage(err instanceof Error ? err.message : "Terjadi kesalahan saat mereset Kata Unik.");
    } finally {
      setRecoveryBusy(false);
    }
  };

  const handleVerifyPassphrase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!product) return;

    const normalizedPassphrase = secretWordInput.trim().toLowerCase().replace(/\s+/g, " ");
    const passphraseWords = normalizedPassphrase ? normalizedPassphrase.split(" ").filter(Boolean).length : 0;

    if (!normalizedPassphrase || passphraseWords > 3) {
      setGateMessage("Masukkan kata unik (maksimal 3 kata).");
      return;
    }

    setBusy(true);
    setGateMessage("");
    setGateLocked(false);

    try {
      const res = await openVault(product.id, { passphrase: normalizedPassphrase });
      if (!res.ok || !res.verified) {
        setGateMessage(
          res.message || "Kata unik tidak cocok. Periksa petunjuk di atas lalu coba lagi."
        );
        setGateLocked(Boolean(res.locked));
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
      setGateMessage(
        err instanceof Error ? err.message : "Terjadi kesalahan saat memeriksa kata unik."
      );
    } finally {
      setBusy(false);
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

  const secretWordCount = secretWordInput.trim()
    ? secretWordInput.trim().split(/\s+/).filter(Boolean).length
    : 0;

  const gateCard = (
    <div
      className={`vault-pin-card${isCelebration ? " celebration-pin-card" : ""}`}
      role="dialog"
      aria-label="Verifikasi Kata Unik Brankas"
    >
      <div className="vault-pin-icon" aria-hidden="true">🔒</div>
      <h2 className="vault-pin-heading">Masukkan Kata Unik</h2>
      <p className="vault-pin-desc">
        Brankas kenangan dari {sender} dijaga dengan kata unik pribadi.
      </p>

      {recoverySuccessNotice && (
        <p
          role="status"
          className="vault-pin-message"
          style={{ width: "100%", marginBottom: "0.85rem", color: "#1f6a3c", background: "rgba(31, 106, 60, 0.1)" }}
        >
          {recoverySuccessNotice}
        </p>
      )}

      {secretClue && (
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

      <form onSubmit={handleVerifyPassphrase} className="vault-pin-form">
        <div style={{ width: "100%", marginBottom: "0.85rem" }}>
          <input
            type="text"
            autoComplete="off"
            maxLength={60}
            value={secretWordInput}
            onChange={(e) => {
              setSecretWordInput(e.target.value);
              setGateMessage("");
            }}
            placeholder="Ketik kata unik (maks. 3 kata)..."
            aria-label="Kata unik pembuka brankas"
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

        {gateMessage && (
          <p role="alert" className={`vault-pin-message${gateLocked ? " locked" : ""}`}>
            {gateMessage}
          </p>
        )}

        <button
          type="submit"
          disabled={busy || gateLocked || !secretWordInput.trim() || secretWordCount > 3}
          className="hero-cta hero-cta-primary vault-pin-submit"
        >
          {busy ? "Memverifikasi..." : "BUKA BRANKAS MEMORI →"}
        </button>

        <div style={{ width: "100%", marginTop: "0.65rem", textAlign: "center" }}>
          <button
            type="button"
            className="vault-pin-help-link"
            style={{ background: "none", border: "none", cursor: "pointer", padding: "0.25rem 0" }}
            onClick={() => {
              setRecoveryOpen((prev) => !prev);
              setRecoveryMessage("");
              setRecoveryNewClue((prev) => prev || secretClue);
            }}
          >
            {recoveryOpen ? "Tutup form lupa kata unik" : "Lupa kata unik? Reset via OTP Email pengirim"}
          </button>

          {recoveryOpen && (
            <div
              style={{
                marginTop: "0.85rem",
                padding: "1rem",
                borderRadius: "14px",
                background: "rgba(255, 252, 247, 0.94)",
                border: "1px solid rgba(197, 168, 128, 0.45)",
                textAlign: "left",
                color: "#2d161a",
              }}
            >
              <p style={{ margin: "0 0 0.65rem", fontSize: "0.82rem", lineHeight: 1.5, color: "#5e4a4e" }}>
                {hasRecoveryEmail ? (
                  <>
                    Demi privasi, kode OTP 6 digit hanya dikirim ke email pemesan/pengirim{" "}
                    <strong>{maskedRecoveryEmail}</strong>.
                  </>
                ) : (
                  <>
                    Email pemulihan belum terdaftar untuk pesanan ini. Hubungi Concierge WhatsApp A Chapter untuk mendaftarkan email pengirim.
                  </>
                )}
              </p>

              {hasRecoveryEmail ? (
                <>
                  <button
                    type="button"
                    disabled={recoverySending || recoveryCooldown > 0}
                    onClick={() => void handleRequestSecretResetOtp()}
                    className="hero-cta hero-cta-secondary vault-pin-submit"
                    style={{ width: "100%", marginBottom: "0.75rem" }}
                  >
                    {recoverySending
                      ? "Mengirim OTP ke Email..."
                      : recoveryCooldown > 0
                        ? `Kirim ulang OTP (${recoveryCooldown}d)`
                        : recoveryOtpSent
                          ? "Kirim Ulang Kode OTP ke Email"
                          : "KIRIM KODE OTP KE EMAIL PENGIRIM"}
                  </button>

                  <div style={{ display: "flex", flexDirection: "column", gap: "0.55rem" }}>
                    <input
                      type="tel"
                      inputMode="numeric"
                      maxLength={6}
                      value={recoveryOtpCode}
                      onChange={(e) => setRecoveryOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                      placeholder="Masukkan 6 digit kode OTP dari email"
                      className="form-input"
                      style={{ width: "100%", textAlign: "center", letterSpacing: "0.22em", fontWeight: 700 }}
                    />
                    <input
                      type="text"
                      maxLength={120}
                      value={recoveryNewClue}
                      onChange={(e) => setRecoveryNewClue(e.target.value)}
                      placeholder="Pertanyaan petunjuk (clue) baru"
                      className="form-input"
                      style={{ width: "100%" }}
                    />
                    <input
                      type="text"
                      autoComplete="off"
                      maxLength={60}
                      value={recoveryNewWord}
                      onChange={(e) => setRecoveryNewWord(e.target.value)}
                      placeholder="Kata unik baru (min. 4 huruf, maks. 3 kata)"
                      className="form-input"
                      style={{ width: "100%" }}
                    />
                    <input
                      type="text"
                      autoComplete="off"
                      maxLength={60}
                      value={recoveryNewWordConfirm}
                      onChange={(e) => setRecoveryNewWordConfirm(e.target.value)}
                      placeholder="Ulangi kata unik baru"
                      className="form-input"
                      style={{ width: "100%" }}
                    />
                  </div>

                  {recoveryMessage && (
                    <p
                      role="status"
                      className="vault-pin-message"
                      style={{ marginTop: "0.6rem" }}
                    >
                      {recoveryMessage}
                    </p>
                  )}

                  <button
                    type="button"
                    disabled={recoveryBusy || recoveryOtpCode.length !== 6}
                    onClick={(e) => void handleConfirmSecretReset(e)}
                    className="hero-cta hero-cta-primary vault-pin-submit"
                    style={{ width: "100%", marginTop: "0.75rem" }}
                  >
                    {recoveryBusy ? "Memverifikasi OTP..." : "VERIFIKASI OTP & SIMPAN KATA UNIK BARU"}
                  </button>
                </>
              ) : (
                <a
                  href={`https://wa.me/${waNumber}?text=${encodeURIComponent(
                    `Halo A Chapter, saya butuh bantuan mendaftarkan email pemulihan untuk Memory Vault produk ID ${product.id}.`
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hero-cta hero-cta-primary vault-pin-submit"
                  style={{ width: "100%", display: "inline-flex", justifyContent: "center" }}
                >
                  Hubungi Concierge WhatsApp →
                </a>
              )}
            </div>
          )}
        </div>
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
          {gateCard}
          <p className="celebration-footnote">
            A Chapter Botanical Atelier · Dilindungi Kata Unik &amp; pemulihan OTP Email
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
          product.vault_opening_note?.trim()
            ? `${product.vault_opening_note.trim()} — Disimpan oleh ${sender}.`
            : isCelebration && moment && moment.id !== "custom" && moment.note
              ? `${moment.note} Disimpan oleh ${sender}.`
              : `Disimpan khusus oleh ${sender}.`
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
