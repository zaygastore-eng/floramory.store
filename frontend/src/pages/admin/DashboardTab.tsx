import type { PreOrderStatusCounts, Product } from "@/lib/api";
import { formatHarga } from "@/lib/site";

export interface DashboardTabProps {
  activeProductsCount: number;
  tierCounts: Array<{ value: string; label: string; count: number }>;
  operationalCounts: PreOrderStatusCounts;
  recentProducts: Product[];
}

export function DashboardTab({
  activeProductsCount,
  tierCounts,
  operationalCounts,
  recentProducts,
}: DashboardTabProps) {
  return (
    <>
      <section className="admin-stats-grid">
        <div className="admin-stat-card"><span>{activeProductsCount}</span><p>Total produk</p></div>
        {tierCounts.map((tier) => (
          <div className="admin-stat-card" key={tier.value}><span>{tier.count}</span><p>{tier.label}</p></div>
        ))}
        <div className="admin-stat-card"><span>{operationalCounts.new ?? 0}</span><p>Permintaan Baru</p></div>
        <div className="admin-stat-card"><span>{operationalCounts.waiting_dp}</span><p>Menunggu DP Manual</p></div>
        <div className="admin-stat-card"><span>{operationalCounts.dp_verified || 0}</span><p>DP Diterima (50%)</p></div>
        <div className="admin-stat-card"><span>{operationalCounts.completed}</span><p>Selesai</p></div>
      </section>
      <div className="admin-panel-card">
        <div className="admin-panel-head">
          <div>
            <h2>Produk terbaru</h2>
            <p>5 entri terakhir dari sumber data.</p>
          </div>
        </div>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead><tr><th>Nama Produk</th><th>Tier</th><th>Harga</th><th>Bunga</th></tr></thead>
            <tbody>
              {recentProducts.length === 0 ? (
                <tr><td colSpan={4}>Belum ada produk aktif.</td></tr>
              ) : recentProducts.map((product) => (
                <tr key={product.id}>
                  <td>{product.nama_produk}</td>
                  <td>{product.tier}</td>
                  <td>{formatHarga(product.harga)}</td>
                  <td>{product.bunga || "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
