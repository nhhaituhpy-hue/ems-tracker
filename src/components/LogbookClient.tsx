"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  BookOpen,
  Calendar,
  Check,
  ChevronDown,
  Download,
  ExternalLink,
  Plus,
  Printer,
  Search,
} from "lucide-react";
import { formatDateTimeVN } from "@/lib/format";
import type { LogbookResponse } from "@/lib/types";
import { DotsSpinner } from "./DotsSpinner";
import { StatusBadge } from "./StatusBadge";

export function LogbookClient({
  initialData,
  canViewAll,
}: {
  initialData: LogbookResponse;
  canViewAll: boolean;
}) {
  const [data, setData] = useState<LogbookResponse>(initialData);
  const [dateField, setDateField] = useState<"activity" | "confirmed">(
    initialData.dateField
  );
  const [selectedUnit, setSelectedUnit] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [loading, setLoading] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);

  const fetchLogbook = useCallback(async () => {
    const params = new URLSearchParams();
    params.set("dateField", dateField);
    if (selectedUnit && selectedUnit !== "all") params.set("unit", selectedUnit);
    if (statusFilter && statusFilter !== "all") params.set("status", statusFilter);
    if (search.trim()) params.set("q", search.trim());
    if (fromDate) params.set("from", fromDate);
    if (toDate) params.set("to", toDate);

    setLoading(true);
    try {
      const res = await fetch(`/api/parcels/logbook?${params.toString()}`, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const json: LogbookResponse = await res.json();
      setData(json);
    } finally {
      setLoading(false);
    }
  }, [dateField, selectedUnit, statusFilter, search, fromDate, toDate]);

  const didMountRef = useRef(false);

  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true;
      return;
    }
    const t = window.setTimeout(() => {
      fetchLogbook();
    }, 180);
    return () => window.clearTimeout(t);
  }, [fetchLogbook]);

  function buildExportUrl(format: "xlsx" | "csv") {
    const params = new URLSearchParams({ format, dateField, scope: "logbook" });
    if (selectedUnit && selectedUnit !== "all") params.set("unit", selectedUnit);
    if (statusFilter && statusFilter !== "all") params.set("status", statusFilter);
    if (search.trim()) params.set("q", search.trim());
    if (fromDate) params.set("from", fromDate);
    if (toDate) params.set("to", toDate);
    return `/api/parcels/export?${params.toString()}`;
  }

  const pendingTotal = data.summary.draftCount + data.summary.inTransitCount;

  return (
    <div className="logbook-page">
      <div className="page-header no-print">
        <div>
          <h1>{canViewAll ? "Sổ nhận theo ngày" : "Thống kê gửi theo ngày"}</h1>
          <p className="page-subtitle">
            {data.scopeLabel} · Gom nhóm theo ngày và từng đài gửi về, không gồm vận đơn chỉ theo dõi.
          </p>
        </div>

        <div className="header-btn-group">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => window.print()}
          >
            <Printer size={15} />
            <span>In sổ</span>
          </button>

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
            <span>Tạo bưu kiện</span>
          </Link>
        </div>
      </div>

      {/* Print-only title */}
      <div className="print-only logbook-print-header">
        <div className="logbook-print-title">
          {canViewAll ? "SỔ NHẬN BƯU KIỆN EMS THEO NGÀY" : "THỐNG KÊ GỬI BƯU KIỆN EMS THEO NGÀY"}
        </div>
        <div className="logbook-print-sub">
          {data.scopeLabel} · Chế độ:{" "}
          {dateField === "confirmed" ? "Theo ngày xác nhận nhận" : "Theo ngày gửi"}
          {selectedUnit !== "all" ? ` · Lọc đài: ${selectedUnit}` : ""}
          {fromDate || toDate ? ` · Từ ${fromDate || "..."} đến ${toDate || "..."}` : ""}
        </div>
      </div>

      {/* Summary metrics */}
      <div className="stats-strip no-print">
        <div className="stat-chip">
          <span className="stat-chip-label">Tổng CPN</span>
          <span className="stat-chip-value">{data.summary.totalParcels}</span>
        </div>
        <div className="stat-chip">
          <span className="stat-chip-label">Số ngày có phát sinh</span>
          <span className="stat-chip-value">{data.summary.totalDays}</span>
        </div>
        <div className="stat-chip">
          <span className="stat-chip-label">{canViewAll ? "Số đài gửi về" : "Chờ gửi"}</span>
          <span className="stat-chip-value">
            {canViewAll ? data.summary.totalUnits : data.summary.draftCount}
          </span>
        </div>
        <div className="stat-chip ok">
          <span className="stat-chip-label">Đã nhận đủ</span>
          <span className="stat-chip-value">{data.summary.confirmedCount}</span>
        </div>
        <div className={`stat-chip${data.summary.overdueCount > 0 ? " warn" : ""}`}>
          <span className="stat-chip-label">Đang gửi / Chờ</span>
          <span className="stat-chip-value">{pendingTotal}</span>
        </div>
        <div className={`stat-chip${data.summary.partialCount > 0 ? " warn" : ""}`}>
          <span className="stat-chip-label">Nhận thiếu</span>
          <span className="stat-chip-value">{data.summary.partialCount}</span>
        </div>
      </div>

      {/* Station breakdown switcher (especially useful for Đội Tổng hợp / Admin) */}
      {canViewAll && data.unitBreakdown.length > 0 && (
        <div className="logbook-unit-bar no-print" aria-label="Lọc theo đài / đơn vị gửi">
          <button
            type="button"
            className={`unit-pill${selectedUnit === "all" ? " active" : ""}`}
            onClick={() => setSelectedUnit("all")}
          >
            <span>Tất cả các đài</span>
            <span className="unit-pill-count">{data.unitBreakdown.reduce((s, u) => s + u.total, 0)}</span>
          </button>
          {data.unitBreakdown.map((u) => (
            <button
              key={u.unitName}
              type="button"
              className={`unit-pill${selectedUnit === u.unitName ? " active" : ""}`}
              onClick={() =>
                setSelectedUnit(selectedUnit === u.unitName ? "all" : u.unitName)
              }
            >
              <span>{u.unitName}</span>
              <span className="unit-pill-count">{u.total}</span>
            </button>
          ))}
        </div>
      )}

      {/* Filter toolbar */}
      <section className="card no-print" style={{ marginBottom: 16 }}>
        <div className="toolbar">
          <div className="segmented-toggle" role="tablist" aria-label="Tiêu chí gom nhóm ngày">
            <button
              type="button"
              role="tab"
              aria-selected={dateField === "activity"}
              className={`seg-btn${dateField === "activity" ? " active" : ""}`}
              onClick={() => setDateField("activity")}
            >
              Theo ngày gửi
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={dateField === "confirmed"}
              className={`seg-btn${dateField === "confirmed" ? " active" : ""}`}
              onClick={() => setDateField("confirmed")}
            >
              Theo ngày nhận
            </button>
          </div>

          <div className="search-box">
            <Search size={15} />
            <input
              type="search"
              className="input"
              placeholder="Tìm mã CPN, hồ sơ, vận đơn, người gửi…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div className="filter-group">
            <select
              className="select"
              style={{ width: 152, height: 36, fontSize: "0.84rem" }}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Lọc trạng thái"
            >
              <option value="all">Mọi trạng thái</option>
              <option value="draft">Chờ gửi</option>
              <option value="in_transit">Đang vận chuyển</option>
              <option value="overdue">Quá hạn</option>
              <option value="confirmed">Đã nhận đủ</option>
              <option value="partial">Nhận thiếu</option>
              <option value="cancelled">Đã hủy</option>
            </select>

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

            {(search || fromDate || toDate || statusFilter !== "all" || selectedUnit !== "all") && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  setSearch("");
                  setFromDate("");
                  setToDate("");
                  setStatusFilter("all");
                  setSelectedUnit("all");
                }}
              >
                Xóa lọc
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Daily grouped logbook entries */}
      {loading && data.days.length === 0 ? (
        <section className="card empty-state">
          <DotsSpinner size="sm" />
        </section>
      ) : data.days.length === 0 ? (
        <section className="card empty-state">
          <BookOpen size={30} strokeWidth={1.3} />
          <div>
            <p style={{ color: "var(--text)" }}>
              Chưa có bưu kiện nào trong sổ theo bộ lọc hiện tại
            </p>
            <p className="field-hint" style={{ marginTop: 4 }}>
              {dateField === "confirmed"
                ? "Chuyển sang tab “Theo ngày gửi” để xem cả bưu kiện đang vận chuyển."
                : "Thử xóa bộ lọc ngày hoặc tạo bưu kiện mới."}
            </p>
          </div>
        </section>
      ) : (
        <div className="logbook-days-stack">
          {data.days.map((day) => (
            <section key={day.dateKey} className="card logbook-day-card">
              <div className="logbook-day-header">
                <div className="logbook-day-title-wrap">
                  <Calendar size={16} strokeWidth={1.6} className="muted no-print" />
                  <h2 className="logbook-day-date mono">{day.dateLabel}</h2>
                  <span className="logbook-day-weekday">{day.weekdayLabel}</span>
                </div>

                <div className="logbook-day-meta">
                  <span className="badge badge-neutral">{day.totalParcels} CPN</span>
                  {canViewAll && (
                    <span className="badge badge-neutral">{day.unitCount} đài</span>
                  )}
                  {day.confirmedCount > 0 && (
                    <span className="badge badge-confirmed">
                      {day.confirmedCount} đã nhận đủ
                    </span>
                  )}
                  {day.partialCount > 0 && (
                    <span className="badge badge-partial">
                      {day.partialCount} nhận thiếu
                    </span>
                  )}
                  {day.pendingCount > 0 && (
                    <span className="badge badge-in_transit">
                      {day.pendingCount} chờ nhận
                    </span>
                  )}
                </div>
              </div>

              <div className="logbook-units-list">
                {day.units.map((unitGroup) => (
                  <div key={unitGroup.unitName} className="logbook-unit-block">
                    <div className="logbook-unit-header">
                      <span className="logbook-unit-name">{unitGroup.unitName}</span>
                      <span className="logbook-unit-count mono">
                        {unitGroup.parcelCount} CPN
                      </span>
                    </div>

                    <div className="logbook-parcel-list">
                      {unitGroup.parcels.map((p) => (
                        <div key={p.id} className="logbook-parcel-row">
                          <div className="logbook-parcel-main">
                            <div className="logbook-parcel-title-line">
                              <Link
                                href={`/parcels/${p.id}`}
                                className="logbook-parcel-title"
                              >
                                {p.title}
                              </Link>
                              <span className="mono muted" style={{ fontSize: "0.78rem" }}>
                                {p.code}
                              </span>
                            </div>

                            <div className="logbook-parcel-sub">
                              {p.senderName && <span>Người gửi: {p.senderName}</span>}
                              {p.trackingNumber && (
                                <>
                                  <span>·</span>
                                  {p.trackingUrl ? (
                                    <a
                                      href={p.trackingUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="tracking-chip"
                                    >
                                      {p.trackingNumber}
                                      <ExternalLink size={10} className="no-print" />
                                    </a>
                                  ) : (
                                    <span className="mono">{p.trackingNumber}</span>
                                  )}
                                </>
                              )}
                            </div>

                            {p.items.length > 0 && (
                              <div className="logbook-items-preview">
                                {p.items.map((it, idx) => (
                                  <span
                                    key={idx}
                                    className={`logbook-item-chip${it.isChecked ? " checked" : ""}`}
                                  >
                                    {it.isChecked && <Check size={10} strokeWidth={2.5} />}
                                    <span>
                                      {it.title}
                                      {it.quantity > 1 ? ` ×${it.quantity}` : ""}
                                    </span>
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>

                          <div className="logbook-parcel-confirm">
                            <StatusBadge
                              status={p.status}
                              isOverdue={p.isOverdue}
                              elapsedDays={p.elapsedDays}
                            />
                            {p.confirmedAt ? (
                              <div className="logbook-confirm-info">
                                <span style={{ fontWeight: 500, color: "var(--text)" }}>
                                  {p.confirmedByName}
                                </span>
                                <span className="muted">
                                  {p.checkedCount}/{p.itemCount} mục · {formatDateTimeVN(p.confirmedAt)}
                                </span>
                              </div>
                            ) : (
                              <span className="logbook-confirm-info muted">
                                Chưa xác nhận ({p.itemCount} mục)
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
