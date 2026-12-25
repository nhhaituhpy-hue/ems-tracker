"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  ImagePlus,
  Printer,
  RefreshCw,
  ShieldCheck,
  Square,
  CheckSquare,
  Trash2,
  Truck,
  X,
  XCircle,
} from "lucide-react";
import { compressImageFile } from "@/lib/client-image";
import { formatCurrencyVND, formatDateTimeVN } from "@/lib/format";
import type { ParcelDetailDTO, UserRole } from "@/lib/types";
import { BarcodeScannerModal } from "./BarcodeScannerModal";
import { StatusBadge } from "./StatusBadge";
import { ThumbnailStrip } from "./ThumbnailStrip";
import { useToast } from "./ToastProvider";

export function ParcelDetailView({
  initialParcel,
  userRole,
}: {
  initialParcel: ParcelDetailDTO;
  userRole: UserRole;
}) {
  const router = useRouter();
  const { showToast } = useToast();
  const [parcel, setParcel] = useState<ParcelDetailDTO>(initialParcel);

  // Modals
  const [trackingModal, setTrackingModal] = useState(false);
  const [trackingNumber, setTrackingNumber] = useState(parcel.trackingNumber);
  const [carrier, setCarrier] = useState(parcel.carrier);
  const [shippingFee, setShippingFee] = useState(
    parcel.shippingFee !== null ? String(parcel.shippingFee) : ""
  );
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [savingTracking, setSavingTracking] = useState(false);

  const [manualModal, setManualModal] = useState(false);
  const [manualName, setManualName] = useState("");
  const [manualDept, setManualDept] = useState(parcel.recipientDept);
  const [manualChecked, setManualChecked] = useState<string[]>(
    parcel.items.map((i) => i.id)
  );
  const [manualNote, setManualNote] = useState("");
  const [manualNotify, setManualNotify] = useState(true);
  const [savingManual, setSavingManual] = useState(false);

  const isActive = parcel.status === "draft" || parcel.status === "in_transit";

  async function refreshParcel() {
    const res = await fetch(`/api/parcels/${parcel.id}`);
    if (res.ok) {
      const data = await res.json();
      setParcel(data.parcel);
    }
  }

  async function handleCopyLink() {
    try {
      await navigator.clipboard.writeText(parcel.confirmUrl);
      showToast("Đã sao chép liên kết xác nhận QR", "success");
    } catch {
      showToast("Không thể sao chép liên kết", "error");
    }
  }

  function handleDownloadQrPng() {
    const svgBlob = new Blob([parcel.qrSvg], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = 900;
      canvas.height = 900;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, 900, 900);
        ctx.drawImage(img, 40, 40, 820, 820);
        const link = document.createElement("a");
        link.download = `${parcel.code}-qr.png`;
        link.href = canvas.toDataURL("image/png");
        link.click();
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  }

  async function handleSaveTracking(e: React.FormEvent) {
    e.preventDefault();
    setSavingTracking(true);
    try {
      const feeNum = shippingFee.trim() ? Number.parseInt(shippingFee.trim(), 10) : null;
      const res = await fetch(`/api/parcels/${parcel.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          trackingNumber: trackingNumber.trim(),
          carrier: carrier.trim() || "EMS",
          shippingFee: feeNum !== null && Number.isFinite(feeNum) ? feeNum : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || "Không thể cập nhật mã vận đơn", "error");
        return;
      }

      if (receiptFile) {
        const compressed = await compressImageFile(receiptFile);
        const fd = new FormData();
        fd.append("kind", "shipping_receipt");
        fd.append("files", compressed, compressed.name);
        await fetch(`/api/parcels/${parcel.id}/attachments`, {
          method: "POST",
          body: fd,
        });
        setReceiptFile(null);
      }

      await refreshParcel();
      setTrackingModal(false);
      showToast("Đã cập nhật thông tin vận đơn", "success");
    } finally {
      setSavingTracking(false);
    }
  }

  async function handleRegenerateQr() {
    if (!window.confirm("Tạo mã QR mới sẽ vô hiệu hóa ngay mã QR đã in trước đó. Tiếp tục?")) {
      return;
    }
    const res = await fetch(`/api/parcels/${parcel.id}/regenerate-qr`, {
      method: "POST",
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || "Không thể tạo lại mã QR", "error");
      return;
    }
    setParcel(data.parcel);
    showToast("Đã tạo mã QR mới", "success");
  }

  async function handleManualConfirm(e: React.FormEvent) {
    e.preventDefault();
    setSavingManual(true);
    try {
      const res = await fetch(`/api/parcels/${parcel.id}/manual-confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          confirmedByName: manualName,
          confirmedByDept: manualDept,
          checkedItemIds: manualChecked,
          note: manualNote,
          notifyWebhook: manualNotify,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || "Không thể xác nhận thủ công", "error");
        return;
      }
      setParcel(data.parcel);
      setManualModal(false);
      showToast("Đã ghi nhận xác nhận thủ công và khóa mã QR", "success");
    } finally {
      setSavingManual(false);
    }
  }

  async function handleCancelParcel() {
    const note = window.prompt("Lý do hủy bưu kiện (có thể để trống):");
    if (note === null) return;
    const res = await fetch(`/api/parcels/${parcel.id}/cancel`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ note }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || "Không thể hủy bưu kiện", "error");
      return;
    }
    setParcel(data.parcel);
    showToast("Đã hủy bưu kiện", "info");
  }

  async function handleDeleteParcel() {
    if (!window.confirm(`Xóa vĩnh viễn bưu kiện ${parcel.code} và toàn bộ ảnh đính kèm?`)) {
      return;
    }
    const res = await fetch(`/api/parcels/${parcel.id}`, { method: "DELETE" });
    if (!res.ok) {
      const data = await res.json();
      showToast(data.error || "Không thể xóa bưu kiện", "error");
      return;
    }
    showToast("Đã xóa bưu kiện", "success");
    router.push("/");
    router.refresh();
  }

  async function handleAddOverviewImage(files: FileList) {
    const fd = new FormData();
    fd.append("kind", "parcel_overview");
    for (const f of Array.from(files).slice(0, 5)) {
      const compressed = await compressImageFile(f);
      fd.append("files", compressed, compressed.name);
    }
    const res = await fetch(`/api/parcels/${parcel.id}/attachments`, {
      method: "POST",
      body: fd,
    });
    if (res.ok) {
      showToast("Đã thêm ảnh tổng thể", "success");
      refreshParcel();
    } else {
      showToast("Không thể tải ảnh lên", "error");
    }
  }

  async function handleAddItemImage(itemId: string, files: FileList) {
    const fd = new FormData();
    fd.append("kind", "item_reference");
    fd.append("parcelItemId", itemId);
    for (const f of Array.from(files).slice(0, 3)) {
      const compressed = await compressImageFile(f);
      fd.append("files", compressed, compressed.name);
    }
    const res = await fetch(`/api/parcels/${parcel.id}/attachments`, {
      method: "POST",
      body: fd,
    });
    if (res.ok) {
      showToast("Đã gắn ảnh cho đầu mục", "success");
      refreshParcel();
    } else {
      showToast("Không thể tải ảnh lên", "error");
    }
  }

  async function handleDeleteAttachment(attId: string) {
    if (!window.confirm("Xóa ảnh đính kèm này?")) return;
    const res = await fetch(`/api/attachments/${attId}`, { method: "DELETE" });
    if (res.ok) {
      showToast("Đã xóa ảnh", "info");
      refreshParcel();
    }
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <Link
            href="/"
            className="btn btn-ghost btn-sm"
            style={{ marginLeft: -8, marginBottom: 6 }}
          >
            <ArrowLeft size={14} />
            <span>Danh sách bưu kiện</span>
          </Link>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <h1>{parcel.title}</h1>
            <StatusBadge
              status={parcel.status}
              isOverdue={parcel.isOverdue}
              elapsedDays={parcel.elapsedDays}
            />
          </div>
          <p className="page-subtitle">
            <span className="mono">{parcel.code}</span> · Tạo lúc {formatDateTimeVN(parcel.createdAt)}
            {parcel.createdByName ? ` bởi ${parcel.createdByName}` : ""}
          </p>
        </div>

        <div className="header-btn-group">
          <Link href={`/parcels/${parcel.id}/print`} className="btn btn-secondary">
            <Printer size={15} />
            <span>In phiếu QR</span>
          </Link>

          {isActive && (
            <>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setTrackingNumber(parcel.trackingNumber);
                  setCarrier(parcel.carrier);
                  setShippingFee(parcel.shippingFee !== null ? String(parcel.shippingFee) : "");
                  setTrackingModal(true);
                }}
              >
                <Truck size={15} />
                <span>{parcel.trackingNumber ? "Sửa vận đơn" : "Nhập mã vận đơn"}</span>
              </button>

              <button
                type="button"
                className="btn btn-accent"
                onClick={() => {
                  setManualChecked(parcel.items.map((i) => i.id));
                  setManualModal(true);
                }}
              >
                <ShieldCheck size={15} />
                <span>Xác nhận thủ công</span>
              </button>
            </>
          )}
        </div>
      </div>

      <div className="detail-grid">
        {/* MAIN COLUMN */}
        <div className="detail-stack">
          {/* Shipping Info */}
          <section className="card">
            <div className="card-header">
              <h2>Thông tin gửi EMS</h2>
              {parcel.trackingUrl && (
                <a
                  href={parcel.trackingUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-secondary btn-sm"
                >
                  <span>Tra cứu hành trình</span>
                  <ExternalLink size={13} />
                </a>
              )}
            </div>
            <div className="card-body detail-stack">
              <div className="info-kv">
                <div>
                  <div className="info-k">Mã vận đơn</div>
                  <div className="info-v mono">{parcel.trackingNumber || "Chưa nhập"}</div>
                </div>
                <div>
                  <div className="info-k">Đơn vị / Cước phí</div>
                  <div className="info-v">
                    {parcel.carrier}
                    {parcel.shippingFee !== null ? ` · ${formatCurrencyVND(parcel.shippingFee)}` : ""}
                  </div>
                </div>
                <div>
                  <div className="info-k">Ngày gửi bưu điện</div>
                  <div className="info-v">{formatDateTimeVN(parcel.sentAt)}</div>
                </div>
                <div>
                  <div className="info-k">Ngưỡng nhắc quá hạn</div>
                  <div className="info-v">
                    {parcel.overdueDays} ngày
                    {parcel.overdueNotifiedAt ? ` (đã cảnh báo ${formatDateTimeVN(parcel.overdueNotifiedAt)})` : ""}
                  </div>
                </div>
                <div>
                  <div className="info-k">Người gửi</div>
                  <div className="info-v">
                    {parcel.senderName || "—"}
                    {parcel.senderPhone ? ` · ${parcel.senderPhone}` : ""}
                  </div>
                </div>
                <div>
                  <div className="info-k">Đơn vị nhận</div>
                  <div className="info-v">
                    {parcel.recipientDept}
                    {parcel.recipientContact ? ` (${parcel.recipientContact})` : ""}
                  </div>
                </div>
              </div>

              {parcel.notes && (
                <div style={{ paddingTop: 6, borderTop: "1px solid var(--border)" }}>
                  <div className="info-k">Ghi chú kèm theo</div>
                  <div className="info-v" style={{ marginTop: 2 }}>{parcel.notes}</div>
                </div>
              )}

              {parcel.receiptAttachments.length > 0 && (
                <div style={{ paddingTop: 6, borderTop: "1px solid var(--border)" }}>
                  <div className="info-k" style={{ marginBottom: 6 }}>Ảnh biên lai EMS</div>
                  <ThumbnailStrip
                    size="md"
                    items={parcel.receiptAttachments.map((a) => ({
                      id: a.id,
                      url: a.url,
                      label: a.originalFilename,
                    }))}
                    onRemove={isActive ? handleDeleteAttachment : undefined}
                  />
                </div>
              )}
            </div>
          </section>

          {/* Checklist with compact 44x44 thumbnails */}
          <section className="card">
            <div className="card-header">
              <h2>
                Danh mục hồ sơ ({parcel.checkedCount}/{parcel.itemCount} đã nhận)
              </h2>
            </div>
            <div className="card-body" style={{ paddingTop: 6, paddingBottom: 6 }}>
              <div className="checklist-list">
                {parcel.items.map((item) => (
                  <div key={item.id} className="checklist-row">
                    <div className="checklist-row-left">
                      {item.isChecked ? (
                        <CheckSquare size={18} color="var(--st-confirmed-fg)" style={{ flexShrink: 0 }} />
                      ) : (
                        <Square size={18} color="var(--border-strong)" style={{ flexShrink: 0 }} />
                      )}
                      <div style={{ minWidth: 0 }}>
                        <div className="checklist-row-title">{item.title}</div>
                        <div className="checklist-row-meta">
                          Số lượng: {item.quantity}
                          {item.note ? ` · ${item.note}` : ""}
                        </div>
                      </div>
                    </div>

                    <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                      <ThumbnailStrip
                        size="sm"
                        items={item.attachments.map((a) => ({
                          id: a.id,
                          url: a.url,
                          label: item.title,
                        }))}
                        onRemove={isActive ? handleDeleteAttachment : undefined}
                      />
                      {isActive && item.attachments.length < 3 && (
                        <label
                          className="thumb-upload-btn"
                          title="Gắn thêm ảnh thumbnail"
                        >
                          <ImagePlus size={15} strokeWidth={1.6} />
                          <input
                            type="file"
                            accept="image/*"
                            multiple
                            className="sr-only"
                            onChange={(e) => {
                              if (e.target.files) handleAddItemImage(item.id, e.target.files);
                              e.target.value = "";
                            }}
                          />
                        </label>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* Overview Photos */}
          {(parcel.overviewAttachments.length > 0 || isActive) && (
            <section className="card">
              <div className="card-header">
                <h2>Ảnh tổng thể bưu kiện</h2>
                {isActive && parcel.overviewAttachments.length < 5 && (
                  <label className="btn btn-secondary btn-sm" style={{ cursor: "pointer" }}>
                    <ImagePlus size={14} />
                    <span>Thêm ảnh</span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      className="sr-only"
                      onChange={(e) => {
                        if (e.target.files) handleAddOverviewImage(e.target.files);
                        e.target.value = "";
                      }}
                    />
                  </label>
                )}
              </div>
              <div className="card-body">
                {parcel.overviewAttachments.length > 0 ? (
                  <ThumbnailStrip
                    size="md"
                    items={parcel.overviewAttachments.map((a, i) => ({
                      id: a.id,
                      url: a.url,
                      label: `Ảnh tổng thể ${i + 1}`,
                    }))}
                    onRemove={isActive ? handleDeleteAttachment : undefined}
                  />
                ) : (
                  <p className="field-hint">Chưa có ảnh tổng thể phong bì/xấp hồ sơ.</p>
                )}
              </div>
            </section>
          )}

          {/* Confirmation Proof Photos (if partial or uploaded) */}
          {parcel.proofAttachments.length > 0 && (
            <section className="card">
              <div className="card-header">
                <h2>Ảnh minh chứng từ người nhận</h2>
              </div>
              <div className="card-body">
                <ThumbnailStrip
                  size="md"
                  items={parcel.proofAttachments.map((a, i) => ({
                    id: a.id,
                    url: a.url,
                    label: `Ảnh minh chứng ${i + 1}`,
                  }))}
                />
              </div>
            </section>
          )}

          {/* Audit Timeline */}
          <section className="card">
            <div className="card-header">
              <h2>Nhật ký sự kiện</h2>
            </div>
            <div className="card-body">
              <div className="timeline">
                {parcel.events.map((ev) => (
                  <div
                    key={ev.id}
                    className={`timeline-item${
                      ev.eventType.startsWith("confirmed") || ev.eventType === "shipped"
                        ? " highlight"
                        : ""
                    }`}
                  >
                    <span className="timeline-dot" />
                    <div className="timeline-summary">{ev.summary}</div>
                    <div className="timeline-meta">
                      {formatDateTimeVN(ev.createdAt)}
                      {ev.actorName ? ` · ${ev.actorName}` : ""}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>
        </div>

        {/* ASIDE COLUMN: QR & Confirmation Summary */}
        <aside className="detail-stack">
          <section className="card card-pad detail-stack">
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <span className="section-label">Mã QR xác nhận</span>
              <span className={`badge ${isActive ? "badge-confirmed" : "badge-cancelled"}`}>
                {isActive ? "Đang hiệu lực" : "Đã khóa"}
              </span>
            </div>

            <div
              className={`qr-preview-box${!isActive ? " revoked" : ""}`}
              aria-label="Mã QR xác nhận nhận bưu kiện"
              dangerouslySetInnerHTML={{ __html: parcel.qrSvg }}
            />

            <p className="field-hint" style={{ textAlign: "center" }}>
              {isActive
                ? "In phiếu này kẹp vào phong bì. Khi người nhận bấm Submit, mã QR & ảnh sẽ tự khóa."
                : "Mã QR đã hết hiệu lực và toàn bộ thông tin/ảnh đã bị ẩn trên liên kết công khai."}
            </p>

            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <Link
                href={`/parcels/${parcel.id}/print`}
                className="btn btn-primary btn-full"
              >
                <Printer size={15} />
                <span>In phiếu kẹp A6 / Nhãn</span>
              </Link>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleCopyLink}
                >
                  <Copy size={13} />
                  <span>Chép link</span>
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleDownloadQrPng}
                >
                  <Download size={13} />
                  <span>Tải PNG</span>
                </button>
              </div>
              {isActive && (
                <a
                  href={`/c/${parcel.confirmToken}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-ghost btn-sm"
                  style={{ justifyContent: "center" }}
                >
                  <span>Mở thử trang quét QR</span>
                  <ExternalLink size={12} />
                </a>
              )}
            </div>
          </section>

          {parcel.confirmedAt && (
            <section className="card card-pad detail-stack" style={{ gap: 10 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <CheckCircle2
                  size={18}
                  color={
                    parcel.status === "confirmed"
                      ? "var(--st-confirmed-fg)"
                      : "var(--st-partial-fg)"
                  }
                />
                <h3>Biên nhận xác nhận</h3>
              </div>
              <div>
                <div className="info-k">Người xác nhận</div>
                <div className="info-v" style={{ fontWeight: 500 }}>
                  {parcel.confirmedByName}
                </div>
              </div>
              <div>
                <div className="info-k">Đơn vị</div>
                <div className="info-v">{parcel.confirmedByDept || parcel.recipientDept}</div>
              </div>
              <div>
                <div className="info-k">Thời gian & phương thức</div>
                <div className="info-v">
                  {formatDateTimeVN(parcel.confirmedAt)} ·{" "}
                  {parcel.confirmMethod === "qr" ? "Quét QR" : "Thủ công"}
                </div>
              </div>
              {parcel.confirmNote && (
                <div>
                  <div className="info-k">Ghi chú người nhận</div>
                  <div className="info-v">{parcel.confirmNote}</div>
                </div>
              )}
            </section>
          )}

          <section className="card card-pad detail-stack" style={{ gap: 8 }}>
            <span className="section-label">Quản lý bưu kiện</span>
            {isActive && (
              <>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm btn-full"
                  onClick={handleRegenerateQr}
                >
                  <RefreshCw size={14} />
                  <span>Tạo lại mã QR mới</span>
                </button>
                <button
                  type="button"
                  className="btn btn-danger btn-sm btn-full"
                  onClick={handleCancelParcel}
                >
                  <XCircle size={14} />
                  <span>Hủy bưu kiện</span>
                </button>
              </>
            )}
            {(userRole === "admin" || parcel.status === "draft") && (
              <button
                type="button"
                className="btn btn-ghost btn-sm btn-full"
                style={{ color: "var(--danger)" }}
                onClick={handleDeleteParcel}
              >
                <Trash2 size={14} />
                <span>Xóa vĩnh viễn</span>
              </button>
            )}
          </section>
        </aside>
      </div>

      {/* TRACKING MODAL */}
      {trackingModal && (
        <div
          className="modal-overlay"
          role="dialog"
          aria-modal="true"
          onClick={() => setTrackingModal(false)}
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Cập nhật thông tin vận đơn</h3>
              <button
                type="button"
                className="btn btn-ghost btn-icon-sm"
                onClick={() => setTrackingModal(false)}
              >
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleSaveTracking}>
              <div className="modal-body">
                <div className="field">
                  <label className="field-label" htmlFor="dt-track">Mã vận đơn EMS *</label>
                  <div className="input-with-action">
                    <input
                      id="dt-track"
                      className="input mono"
                      required
                      value={trackingNumber}
                      onChange={(e) => setTrackingNumber(e.target.value.toUpperCase())}
                      placeholder="EE123456789VN"
                    />
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => setScannerOpen(true)}
                    >
                      <Camera size={16} />
                      <span>Quét</span>
                    </button>
                  </div>
                </div>
                <div className="form-grid">
                  <div className="field">
                    <label className="field-label" htmlFor="dt-carrier">Đơn vị</label>
                    <input
                      id="dt-carrier"
                      className="input"
                      value={carrier}
                      onChange={(e) => setCarrier(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label className="field-label" htmlFor="dt-fee">Cước phí (VND)</label>
                    <input
                      id="dt-fee"
                      type="number"
                      min={0}
                      className="input"
                      value={shippingFee}
                      onChange={(e) => setShippingFee(e.target.value)}
                    />
                  </div>
                </div>
                <div className="field">
                  <label className="field-label" htmlFor="dt-receipt">
                    Chụp / đính kèm ảnh hóa đơn EMS (tùy chọn)
                  </label>
                  <input
                    id="dt-receipt"
                    type="file"
                    accept="image/*"
                    className="input"
                    style={{ paddingTop: 6 }}
                    onChange={(e) => setReceiptFile(e.target.files?.[0] || null)}
                  />
                </div>
              </div>
              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setTrackingModal(false)}
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={savingTracking}
                >
                  {savingTracking ? "Đang lưu…" : "Lưu vận đơn"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MANUAL CONFIRM MODAL */}
      {manualModal && (
        <div
          className="modal-overlay"
          role="dialog"
          aria-modal="true"
          onClick={() => setManualModal(false)}
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Xác nhận thủ công</h3>
              <button
                type="button"
                className="btn btn-ghost btn-icon-sm"
                onClick={() => setManualModal(false)}
              >
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleManualConfirm}>
              <div className="modal-body">
                <p className="field-hint">
                  Dùng khi bạn gọi điện xác nhận trực tiếp với Đội HCTH. Hệ thống sẽ khóa ngay mã QR này.
                </p>
                <div className="form-grid">
                  <div className="field">
                    <label className="field-label" htmlFor="mc-name">Người nhận *</label>
                    <input
                      id="mc-name"
                      className="input"
                      required
                      value={manualName}
                      onChange={(e) => setManualName(e.target.value)}
                      placeholder="VD: Chị Hương"
                    />
                  </div>
                  <div className="field">
                    <label className="field-label" htmlFor="mc-dept">Bộ phận</label>
                    <input
                      id="mc-dept"
                      className="input"
                      value={manualDept}
                      onChange={(e) => setManualDept(e.target.value)}
                    />
                  </div>
                </div>
                <div className="field">
                  <span className="field-label">Đầu mục đã nhận</span>
                  <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 180, overflowY: "auto" }}>
                    {parcel.items.map((it) => (
                      <label key={it.id} className="checkbox-row">
                        <input
                          type="checkbox"
                          checked={manualChecked.includes(it.id)}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setManualChecked((prev) => [...prev, it.id]);
                            } else {
                              setManualChecked((prev) => prev.filter((id) => id !== it.id));
                            }
                          }}
                        />
                        <span>{it.title} (SL: {it.quantity})</span>
                      </label>
                    ))}
                  </div>
                </div>
                <div className="field">
                  <label className="field-label" htmlFor="mc-note">
                    Ghi chú {manualChecked.length < parcel.items.length ? "*" : "(tùy chọn)"}
                  </label>
                  <textarea
                    id="mc-note"
                    className="textarea"
                    style={{ minHeight: 68 }}
                    required={manualChecked.length < parcel.items.length}
                    value={manualNote}
                    onChange={(e) => setManualNote(e.target.value)}
                    placeholder="VD: Xác nhận qua điện thoại lúc 14h30"
                  />
                </div>
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={manualNotify}
                    onChange={(e) => setManualNotify(e.target.checked)}
                  />
                  <span>Gửi thông báo webhook đến n8n / Zalo Bot</span>
                </label>
              </div>
              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setManualModal(false)}
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="btn btn-accent"
                  disabled={savingManual}
                >
                  {savingManual ? "Đang xác nhận…" : "Hoàn tất xác nhận"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {scannerOpen && (
        <BarcodeScannerModal
          onDetected={(code) => {
            setTrackingNumber(code);
            setScannerOpen(false);
            showToast(`Đã quét mã: ${code}`, "success");
          }}
          onClose={() => setScannerOpen(false)}
        />
      )}
    </div>
  );
}
