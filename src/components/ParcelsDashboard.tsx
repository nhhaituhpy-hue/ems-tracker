"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  BookOpen,
  Camera,
  ChevronDown,
  Download,
  ExternalLink,
  Eye,
  Package,
  Plus,
  Printer,
  Search,
  Truck,
  X,
} from "lucide-react";
import { formatDateTimeVN, formatSenderDisplay } from "@/lib/format";
import type { ParcelSummaryDTO } from "@/lib/types";
import { saveShippingReceipt, ShippingLabelCapture } from "./ShippingLabelCapture";
import { DotsSpinner } from "./DotsSpinner";
import { MilestoneBadge, StatusBadge } from "./StatusBadge";
import { useToast } from "./ToastProvider";

interface ParcelCounts {
  all: number;
  draft: number;
  in_transit: number;
  tracking_only: number;
  overdue: number;
  confirmed: number;
  partial: number;
  cancelled: number;
}

export function ParcelsDashboard({
  initialTrackingWarnings,
  initialParcels,
  initialCounts,
  canViewAll = true,
  userUnit = "",
}: {
  initialTrackingWarnings: { total: number; accounts: number; quota: number } | null;
  initialParcels: ParcelSummaryDTO[];
  initialCounts: ParcelCounts;
  canViewAll?: boolean;
  userUnit?: string;
}) {
  const { showToast } = useToast();
  const [parcels, setParcels] = useState<ParcelSummaryDTO[]>(initialParcels);
  const [warning, setWarning] = useState(initialTrackingWarnings);
  const [counts, setCounts] = useState<ParcelCounts>(initialCounts);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [loading, setLoading] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);

  // Quick tracking entry modal
  const [trackingTarget, setTrackingTarget] = useState<ParcelSummaryDTO | null>(null);
  const [trackingInput, setTrackingInput] = useState("");
  const [carrierInput, setCarrierInput] = useState("EMS");
  const [feeInput, setFeeInput] = useState("");
  const [scannerOpen, setScannerOpen] = useState(false);
  const [savingTracking, setSavingTracking] = useState(false);

  const fetchParcels = useCallback(
    async (opts?: { status?: string; q?: string; from?: string; to?: string }) => {
      const st = opts?.status ?? statusFilter;
      const q = opts?.q ?? search;
      const from = opts?.from ?? fromDate;
      const to = opts?.to ?? toDate;
      const params = new URLSearchParams();
      if (st && st !== "all") params.set("status", st);
      if (q.trim()) params.set("q", q.trim());
      if (from) params.set("from", from);
      if (to) params.set("to", to);

      setLoading(true);
      try {
        const res = await fetch(`/api/parcels?${params.toString()}`);
        if (!res.ok) return;
        const data = await res.json();
        setParcels(data.parcels);
        setCounts(data.counts);
        setWarning(data.trackingWarnings ?? null);
      } finally {
        setLoading(false);
      }
    },
    [statusFilter, search, fromDate, toDate]
  );

  const didMountRef = useRef(false);

  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true;
      return;
    }
    const t = window.setTimeout(() => {
      fetchParcels();
    }, 220);
    return () => window.clearTimeout(t);
  }, [statusFilter, search, fromDate, toDate, fetchParcels]);

  // PWA/tab quay lại từ nền hoặc back-forward cache: tải lại danh sách để trạng thái không bị cũ.
  useEffect(() => {
    let lastRefresh = Date.now();
    const refreshIfStale = (force = false) => {
      if (document.visibilityState === "hidden") return;
      if (!force && Date.now() - lastRefresh < 3000) return;
      lastRefresh = Date.now();
      fetchParcels();
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") refreshIfStale();
    };
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) {
        lastRefresh = 0;
        refreshIfStale(true);
      }
    };
    const onFocus = () => refreshIfStale();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("focus", onFocus);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("focus", onFocus);
    };
  }, [fetchParcels]);

  function buildExportUrl(format: "xlsx" | "csv") {
    const params = new URLSearchParams({ format });
    if (statusFilter !== "all") params.set("status", statusFilter);
    if (search.trim()) params.set("q", search.trim());
    if (fromDate) params.set("from", fromDate);
    if (toDate) params.set("to", toDate);
    return `/api/parcels/export?${params.toString()}`;
  }

  function openTrackingModal(p: ParcelSummaryDTO) {
    setTrackingTarget(p);
    setTrackingInput(p.trackingNumber || "");
    setCarrierInput(p.carrier || "EMS");
    setFeeInput(p.shippingFee !== null ? String(p.shippingFee) : "");
  }

  async function submitQuickTracking(
    code: string,
    overrides?: { sentDate?: string | null; carrier?: string; shippingFee?: number | null },
    receipt?: File
  ) {
    if (!trackingTarget) return;
    const finalCode = code.trim();
    if (!finalCode) {
      showToast("Chưa có mã vận đơn. Anh nhập tay hoặc chụp lại ảnh rõ hơn.", "error");
      return;
    }
    setSavingTracking(true);
    try {
      const feeNum =
        overrides && overrides.shippingFee !== undefined
          ? overrides.shippingFee
          : feeInput.trim()
          ? Number.parseInt(feeInput.trim(), 10)
          : null;
      const finalCarrier =
        (overrides?.carrier && overrides.carrier.trim()) || carrierInput.trim() || "EMS";
      const res = await fetch(`/api/parcels/${trackingTarget.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          trackingNumber: finalCode,
          sentDate: overrides?.sentDate,
          carrier: finalCarrier,
          shippingFee:
            feeNum !== null && Number.isFinite(feeNum) ? feeNum : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || "Không thể cập nhật mã vận đơn", "error");
        return;
      }
      if (receipt && !(await saveShippingReceipt(trackingTarget.id, receipt))) {
        showToast("Đã lưu mã vận đơn nhưng chưa lưu được ảnh. Vui lòng đính kèm lại.", "error");
      } else {
        showToast(`Đã lưu mã vận đơn ${finalCode}`, "success");
      }
      setTrackingTarget(null);
      fetchParcels();
    } catch {
      showToast("Lỗi kết nối máy chủ", "error");
    } finally {
      setSavingTracking(false);
    }
  }

  async function saveQuickTracking(e: React.FormEvent) {
    e.preventDefault();
    await submitQuickTracking(trackingInput);
  }

  const chips: Array<{ key: string; label: string; value: number; tone?: string }> = [
    { key: "all", label: "Tất cả", value: counts.all },
    { key: "draft", label: "Chờ gửi", value: counts.draft },
    { key: "in_transit", label: "Đang vận chuyển", value: counts.in_transit },
    { key: "tracking_only", label: "Chỉ theo dõi", value: counts.tracking_only },
    { key: "overdue", label: "Quá hạn", value: counts.overdue, tone: counts.overdue > 0 ? "warn" : "" },
    { key: "confirmed", label: "Đã nhận đủ", value: counts.confirmed, tone: "ok" },
    { key: "partial", label: "Nhận thiếu", value: counts.partial, tone: counts.partial > 0 ? "warn" : "" },
  ];

  return (
    <div>
      {warning && (
        <div role="alert" className="alert alert-error" style={{ marginBottom: 16 }}>
          <AlertTriangle size={18} style={{ flexShrink: 0 }} aria-hidden />
          <div>
            <strong>Ship24 chưa đồng bộ được {warning.total} vận đơn.</strong>{" "}
            {warning.accounts > 0 && "Kiểm tra khóa và quyền truy cập Ship24 trong n8n. "}
            {warning.quota > 0 && "Kiểm tra hạn mức đăng ký vận đơn. "}
            Hệ thống sẽ thử lại theo lịch. Các mã QR đã cấp vẫn hoạt động.
          </div>
        </div>
      )}
      <div className="page-header">
        <div>
          <h1>Quản lý bưu kiện EMS</h1>
          <p className="page-subtitle">
            {!canViewAll && userUnit ? `Đơn vị: ${userUnit} · ` : ""}
            Theo dõi hành trình vận đơn và tình trạng xác nhận hồ sơ gửi Đội Hành chính Tổng hợp.
          </p>
        </div>

        <div className="header-btn-group">
          <Link href="/logbook" className="btn btn-secondary">
            <BookOpen size={15} />
            <span>Sổ theo ngày</span>
          </Link>

          <div style={{ position: "relative" }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setExportOpen((o) => !o)}
            >
              <Download size={15} />
              <span>Xuất báo cáo</span>
              <ChevronDown size={14} className="muted" />
            </button>
            {exportOpen && (
              <div
                className="dropdown-panel"
                onMouseLeave={() => setExportOpen(false)}
              >
                <a
                  href={buildExportUrl("xlsx")}
                  className="dropdown-item"
                  onClick={() => setExportOpen(false)}
                >
                  Xuất Excel (.xlsx)
                </a>
                <a
                  href={buildExportUrl("csv")}
                  className="dropdown-item"
                  onClick={() => setExportOpen(false)}
                >
                  Xuất CSV (UTF-8)
                </a>
              </div>
            )}
          </div>

          <Link href="/parcels/new" className="btn btn-primary">
            <Plus size={16} />
            <span>Tạo bưu kiện mới</span>
          </Link>
        </div>
      </div>

      <div className="stats-strip parcel-filters" role="tablist" aria-label="Lọc nhanh theo trạng thái">
        {chips.map((c) => (
          <button
            key={c.key}
            type="button"
            role="tab"
            aria-selected={statusFilter === c.key}
            className={`stat-chip${statusFilter === c.key ? " active" : ""}${c.tone ? ` ${c.tone}` : ""}`}
            onClick={() => setStatusFilter(c.key)}
          >
            <span className="stat-chip-label">{c.label}</span>
            <span className="stat-chip-value">{c.value}</span>
          </button>
        ))}
      </div>

      <section className="card">
        <div className="toolbar">
          <div className="search-box">
            <Search size={15} />
            <input
              type="search"
              className="input"
              placeholder="Tìm mã bưu kiện, tiêu đề, mã vận đơn, người nhận…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="filter-group">
            <input
              type="date"
              className="input filter-date"
              aria-label="Từ ngày"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
            />
            <span className="muted" style={{ fontSize: "0.82rem" }}>
              →
            </span>
            <input
              type="date"
              className="input filter-date"
              aria-label="Đến ngày"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
            />
            {(fromDate || toDate || search || statusFilter !== "all") && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  setSearch("");
                  setFromDate("");
                  setToDate("");
                  setStatusFilter("all");
                }}
              >
                Xóa lọc
              </button>
            )}
          </div>
        </div>

        {loading && parcels.length === 0 ? (
          <div className="empty-state">
            <DotsSpinner size="sm" />
          </div>
        ) : parcels.length === 0 ? (
          <div className="empty-state">
            <Package size={30} strokeWidth={1.3} />
            <div>
              <p style={{ color: "var(--text)", fontWeight: 400 }}>
                Chưa có bưu kiện nào khớp bộ lọc
              </p>
              <p className="field-hint" style={{ marginTop: 4 }}>
                {statusFilter === "tracking_only"
                  ? "Thử xóa bộ lọc hoặc tìm lại bằng mã vận đơn."
                  : "Bắt đầu bằng cách tạo bưu kiện mới để sinh mã QR kẹp vào phong bì hồ sơ."}
              </p>
            </div>
            <Link href="/parcels/new" className="btn btn-primary btn-sm" style={{ marginTop: 6 }}>
              <Plus size={14} />
              <span>Tạo bưu kiện mới</span>
            </Link>
          </div>
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Mã / Nội dung</th>
                    <th>Mã vận đơn</th>
                    <th>Nơi nhận</th>
                    <th>Trạng thái</th>
                    <th>Xác nhận</th>
                    <th style={{ textAlign: "right" }}>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {parcels.map((p) => (
                    <tr key={p.id}>
                      <td>
                        <Link href={`/parcels/${p.id}`} className="parcel-row-title" style={{ overflowWrap: "anywhere" }}>
                          {p.title}
                        </Link>
                        <div className="parcel-row-sub">
                          <span className="mono">{p.code}</span>{!p.trackingOnly && ` · ${p.itemCount} đầu mục`} · {formatDateTimeVN(p.createdAt)}
                        </div>
                      </td>
                      <td>
                        {p.trackingNumber ? (
                          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                            <a
                              href={p.trackingUrl || "#"}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="tracking-chip"
                              title="Tra cứu hành trình EMS"
                            >
                              {p.trackingNumber}
                              <ExternalLink size={11} />
                            </a>
                          </div>
                        ) : p.trackingOnly ? "—" : (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            style={{ paddingLeft: 6, paddingRight: 8, color: "var(--accent)" }}
                            onClick={() => openTrackingModal(p)}
                          >
                            <Truck size={13} />
                            <span>Nhập vận đơn</span>
                          </button>
                        )}
                        {p.trackingOnly && (
                          <div style={{ marginTop: 4 }}>
                            <MilestoneBadge milestone={p.trackingMilestone} />
                          </div>
                        )}
                      </td>
                      <td>
                        <div>{p.trackingOnly ? "—" : p.recipientDept}</div>
                        {!p.trackingOnly && formatSenderDisplay(p.senderName, p.senderUnit) && (
                          <div className="parcel-row-sub">
                            Gửi bởi {formatSenderDisplay(p.senderName, p.senderUnit)}
                          </div>
                        )}
                      </td>
                      <td>
                        <StatusBadge
                          status={p.status}
                          trackingOnly={p.trackingOnly}
                          isOverdue={p.isOverdue}
                          elapsedDays={p.elapsedDays}
                        />
                      </td>
                      <td>
                        {p.trackingOnly ? "—" : p.confirmedAt ? (
                          <div>
                            <div style={{ fontSize: "0.86rem" }}>{p.confirmedByName}</div>
                            <div className="parcel-row-sub">
                              {p.checkedCount}/{p.itemCount} mục · {formatDateTimeVN(p.confirmedAt)}
                            </div>
                          </div>
                        ) : (
                          <span className="muted" style={{ fontSize: "0.83rem" }}>
                            Chưa xác nhận
                          </span>
                        )}
                      </td>
                      <td>
                        <div className="row-actions">
                          {!p.trackingOnly && (p.status === "draft" || p.status === "in_transit") && (
                            <button
                              type="button"
                              className="btn btn-ghost btn-icon-sm"
                              title="Nhập / sửa mã vận đơn"
                              onClick={() => openTrackingModal(p)}
                            >
                              <Truck size={15} />
                            </button>
                          )}
                          {!p.trackingOnly && (
                            <Link
                              href={`/parcels/${p.id}/print`}
                              className="btn btn-ghost btn-icon-sm"
                              title="In phiếu QR"
                            >
                              <Printer size={15} />
                            </Link>
                          )}
                          <Link
                            href={`/parcels/${p.id}`}
                            className="btn btn-ghost btn-icon-sm"
                            title="Xem chi tiết"
                          >
                            <Eye size={15} />
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mobile-parcel-list">
              {parcels.map((p) => (
                <div key={p.id} className="mobile-parcel-card">
                  <div className="mobile-parcel-top">
                    <div style={{ minWidth: 0 }}>
                      <Link href={`/parcels/${p.id}`} className="parcel-row-title" style={{ overflowWrap: "anywhere" }}>
                        {p.title}
                      </Link>
                      <div className="parcel-row-sub">
                        <span className="mono">{p.code}</span>{!p.trackingOnly && ` · ${p.itemCount} mục`}
                      </div>
                    </div>
                    <StatusBadge
                      status={p.status}
                      trackingOnly={p.trackingOnly}
                      isOverdue={p.isOverdue}
                      elapsedDays={p.elapsedDays}
                    />
                  </div>
                  <div className="parcel-row-sub" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    {p.trackingOnly ? (
                      <MilestoneBadge milestone={p.trackingMilestone} />
                    ) : (
                      <span>{p.recipientDept}</span>
                    )}
                    {p.trackingNumber && <span className="mono" style={{ overflowWrap: "anywhere" }}>{p.trackingNumber}</span>}
                  </div>
                  {!p.trackingOnly && p.confirmedAt && (
                    <div style={{ fontSize: "0.82rem", color: "var(--st-confirmed-fg)" }}>
                      Đã nhận: {p.confirmedByName} ({p.checkedCount}/{p.itemCount}) · {formatDateTimeVN(p.confirmedAt)}
                    </div>
                  )}
                  <div style={{ display: "flex", gap: 8, marginTop: 2 }}>
                    <Link href={`/parcels/${p.id}`} className="btn btn-secondary btn-sm" style={{ flex: 1 }}>
                      Chi tiết
                    </Link>
                    {!p.trackingOnly && (
                      <Link href={`/parcels/${p.id}/print`} className="btn btn-secondary btn-sm">
                        <Printer size={13} />
                        <span>In QR</span>
                      </Link>
                    )}
                    {!p.trackingOnly && !p.trackingNumber && p.status === "draft" && (
                      <button
                        type="button"
                        className="btn btn-accent btn-sm"
                        onClick={() => openTrackingModal(p)}
                      >
                        Vận đơn
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </section>

      {trackingTarget && (
        <div
          className="modal-overlay"
          role="dialog"
          aria-modal="true"
          onClick={() => setTrackingTarget(null)}
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3>Cập nhật mã vận đơn</h3>
                <div className="field-hint">
                  <span className="mono">{trackingTarget.code}</span> — {trackingTarget.title}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-icon-sm"
                onClick={() => setTrackingTarget(null)}
              >
                <X size={18} />
              </button>
            </div>
            <form onSubmit={saveQuickTracking}>
              <div className="modal-body">
                <div className="field">
                  <label className="field-label" htmlFor="qt-code">
                    Mã vận đơn EMS
                  </label>
                  <div className="input-with-action">
                    <input
                      id="qt-code"
                      type="text"
                      className="input mono"
                      required
                      value={trackingInput}
                      onChange={(e) => setTrackingInput(e.target.value.toUpperCase())}
                      placeholder="EE123456789VN"
                    />
                    <button
                      type="button"
                      className="btn btn-secondary"
                      title="Chụp ảnh vận đơn để tự đọc mã và thông tin"
                      onClick={() => setScannerOpen(true)}
                    >
                      <Camera size={16} />
                      <span>Chụp ảnh</span>
                    </button>
                  </div>
                </div>
                <div className="form-grid">
                  <div className="field">
                    <label className="field-label" htmlFor="qt-carrier">
                      Đơn vị vận chuyển
                    </label>
                    <input
                      id="qt-carrier"
                      type="text"
                      className="input"
                      value={carrierInput}
                      onChange={(e) => setCarrierInput(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label className="field-label" htmlFor="qt-fee">
                      Cước phí (VND)
                    </label>
                    <input
                      id="qt-fee"
                      type="number"
                      min={0}
                      className="input"
                      value={feeInput}
                      onChange={(e) => setFeeInput(e.target.value)}
                      placeholder="25000"
                    />
                  </div>
                </div>
              </div>
              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setTrackingTarget(null)}
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={savingTracking}
                >
                  {savingTracking ? "Đang lưu…" : "Lưu mã vận đơn"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {scannerOpen && trackingTarget && (
        <ShippingLabelCapture
          onApply={async (fields, receipt) => {
            if (fields.trackingNumber) setTrackingInput(fields.trackingNumber);
            if (fields.carrier) setCarrierInput(fields.carrier);
            if (fields.shippingFee !== null) {
              setFeeInput(String(fields.shippingFee));
            }
            setScannerOpen(false);
            await submitQuickTracking(
              fields.trackingNumber,
              {
                sentDate: fields.sentDate,
                carrier: fields.carrier || undefined,
                shippingFee: fields.shippingFee,
              },
              receipt
            );
          }}
          onClose={() => setScannerOpen(false)}
        />
      )}
    </div>
  );
}
