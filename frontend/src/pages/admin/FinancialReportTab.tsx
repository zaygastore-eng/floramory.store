import { ClipboardList, DollarSign, Download, TrendingUp, Wallet } from "lucide-react";
import type { PreOrder, Product } from "@/lib/api";
import { formatCurrency } from "./constants";

export interface FinancialTransactionRow {
  order: PreOrder;
  product?: Product;
  amount: number;
  receivedAmount: number;
  remainingBalance: number;
  isFullySettled: boolean;
}

export interface FinancialReportTabProps {
  totalOmzet: number;
  totalCashIn: number;
  totalRemaining: number;
  averageTransaction: number;
  financialTransactionsCount: number;
  filteredFinancialTransactions: FinancialTransactionRow[];
  loadingOrders: boolean;
  financialSearch: string;
  onFinancialSearchChange: (value: string) => void;
  financialPeriod: "all" | "month" | "30days";
  onFinancialPeriodChange: (value: "all" | "month" | "30days") => void;
  onExportCsv: () => void;
}

export function FinancialReportTab({
  totalOmzet,
  totalCashIn,
  totalRemaining,
  averageTransaction,
  financialTransactionsCount,
  filteredFinancialTransactions,
  loadingOrders,
  financialSearch,
  onFinancialSearchChange,
  financialPeriod,
  onFinancialPeriodChange,
  onExportCsv,
}: FinancialReportTabProps) {
  return (
    <>
      <section className="admin-financial-stats">
        <article className="admin-financial-card">
          <span className="admin-financial-icon is-omzet"><DollarSign size={20} /></span>
          <div><p>Total Omzet</p><strong>{formatCurrency(totalOmzet)}</strong></div>
        </article>
        <article className="admin-financial-card">
          <span className="admin-financial-icon is-cash"><Wallet size={20} /></span>
          <div>
            <p>DP Manual Diterima</p>
            <strong>{formatCurrency(totalCashIn)}</strong>
            <small className="admin-financial-subtotal">Sisa piutang: {formatCurrency(totalRemaining)}</small>
          </div>
        </article>
        <article className="admin-financial-card">
          <span className="admin-financial-icon is-count"><ClipboardList size={20} /></span>
          <div><p>Total Transaksi</p><strong>{financialTransactionsCount}</strong></div>
        </article>
        <article className="admin-financial-card">
          <span className="admin-financial-icon is-average"><TrendingUp size={20} /></span>
          <div><p>Rata-rata Order</p><strong>{formatCurrency(averageTransaction)}</strong></div>
        </article>
      </section>
      <div className="admin-panel-card">
        <div className="admin-panel-head">
          <div>
            <h2>Daftar Transaksi</h2>
            <p>
              {loadingOrders
                ? "Memuat seluruh data pre-order..."
                : `${financialTransactionsCount} Pre-order terkonfirmasi (DP diterima atau lunas).`}
            </p>
          </div>
        </div>
        <div className="admin-financial-controls">
          <input
            className="admin-form-input"
            type="search"
            value={financialSearch}
            onChange={(event) => onFinancialSearchChange(event.target.value)}
            placeholder="Cari pelanggan, WhatsApp, atau produk"
            aria-label="Cari laporan keuangan"
          />
          <select
            className="admin-form-select"
            value={financialPeriod}
            onChange={(event) => {
              const value = event.target.value;
              onFinancialPeriodChange(value === "month" || value === "30days" ? value : "all");
            }}
            aria-label="Filter periode laporan keuangan"
          >
            <option value="all">Semua periode</option>
            <option value="month">Bulan ini</option>
            <option value="30days">30 hari terakhir</option>
          </select>
          <button
            className="admin-outline-btn"
            onClick={onExportCsv}
            disabled={loadingOrders || filteredFinancialTransactions.length === 0}
          >
            <Download size={16} /> Export Laporan Keuangan (CSV)
          </button>
        </div>
        {loadingOrders ? (
          <div className="manage-empty">Memuat laporan keuangan...</div>
        ) : financialTransactionsCount === 0 ? (
          <div className="manage-empty">Belum ada Pre-order terkonfirmasi (DP diterima atau lunas).</div>
        ) : filteredFinancialTransactions.length === 0 ? (
          <div className="manage-empty">Tidak ada transaksi yang cocok dengan pencarian atau periode ini.</div>
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table admin-financial-table">
              <thead>
                <tr>
                  <th>Tanggal</th>
                  <th>Pelanggan</th>
                  <th>Produk</th>
                  <th>Nilai Transaksi</th>
                  <th>Dibayar</th>
                  <th>Sisa</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {filteredFinancialTransactions.map(({ order, product, amount, receivedAmount, remainingBalance, isFullySettled }) => (
                  <tr key={order.id || `${order.whatsapp}-${order.created_at}`}>
                    <td>
                      {order.created_at
                        ? new Date(order.created_at).toLocaleDateString("id-ID", {
                            day: "numeric",
                            month: "short",
                            year: "numeric",
                          })
                        : "-"}
                    </td>
                    <td>{order.customer_name || "Tanpa nama"}</td>
                    <td>{product?.nama_produk || order.product_name || order.product_id || "Produk tidak ditemukan"}</td>
                    <td>{amount > 0 ? formatCurrency(amount) : "Harga tidak tersedia"}</td>
                    <td>{amount > 0 ? formatCurrency(receivedAmount) : "Harga tidak tersedia"}</td>
                    <td>{amount > 0 ? formatCurrency(remainingBalance) : "Harga tidak tersedia"}</td>
                    <td>
                      <span className={`status-badge ${isFullySettled ? "status-completed" : "status-waiting_dp"}`}>
                        {isFullySettled ? "Lunas (100%)" : "DP 50%"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th colSpan={3}>Total ({filteredFinancialTransactions.length} transaksi)</th>
                  <th>{formatCurrency(filteredFinancialTransactions.reduce((sum, tx) => sum + tx.amount, 0))}</th>
                  <th>{formatCurrency(filteredFinancialTransactions.reduce((sum, tx) => sum + tx.receivedAmount, 0))}</th>
                  <th>{formatCurrency(filteredFinancialTransactions.reduce((sum, tx) => sum + tx.remainingBalance, 0))}</th>
                  <th />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
