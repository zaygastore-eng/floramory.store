import type { PreOrder, VaultGroupItem } from "@/lib/api";

export interface GroupSwitcherProps {
  groupItems: VaultGroupItem[];
  lockedGroupCount: number;
  order: PreOrder | null;
  orderId: string;
  loading: boolean;
  saving: boolean;
  onSwitch: (token: string) => void;
}

export function GroupSwitcher({
  groupItems,
  lockedGroupCount,
  order,
  orderId,
  loading,
  saving,
  onSwitch,
}: GroupSwitcherProps) {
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
              onClick={() => onSwitch(item.vault_setup_token)}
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
}
