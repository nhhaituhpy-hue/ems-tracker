"use client";

import React, { useRef, useState } from "react";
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
  Pencil,
  Plus,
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
import { formatCurrencyVND, formatDateVN, formatDateTimeVN, formatMilestone, formatSenderDisplay } from "@/lib/format";
import type { ParcelDetailDTO, UserRole } from "@/lib/types";
import { type LabelOcrFields, saveShippingReceipt, ShippingLabelCapture } from "./ShippingLabelCapture";
import { MilestoneBadge, StatusBadge } from "./StatusBadge";
import { ThumbnailStrip } from "./ThumbnailStrip";
import { useToast } from "./ToastProvider";

const ship24Labels = {
  primary: "Chính",
  backup: "Dự phòng 1",
  backup2: "Dự phòng 2",
};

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

  const [editModal, setEditModal] = useState(false);
  const [editTitle, setEditTitle] = useState(parcel.title);
  const [editSenderName, setEditSenderName] = useState(parcel.senderName);
  const [editSenderUnit, setEditSenderUnit] = useState(parcel.senderUnit);
  const [editRecipientDept, setEditRecipientDept] = useState(parcel.recipientDept);
  const [editRecipientContact, setEditRecipientContact] = useState(parcel.recipientContact);
  const [editOverdueDays, setEditOverdueDays] = useState(parcel.overdueDays);
  const [editNotes, setEditNotes] = useState(parcel.notes);
  const [editItems, setEditItems] = useState<
    Array<{ id?: string; localKey: string; title: string; quantity: number; note: string }>
  >([]);
  const [savingEdit, setSavingEdit] = useState(false);
  const editPending = useRef(false);
  const editButton = useRef<HTMLButtonElement>(null);

  const isActive = parcel.status === "draft" || parcel.status === "in_transit";

  const { trackingOnly } = parcel;
  const canEdit = isActive && !trackingOnly;
  const editHeading = trackingOnly ? "Nâng cấp thành hồ sơ" : "Sửa thông tin hồ sơ";
  const canDelete = userRole === "admin" || parcel.status === "draft";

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

  async function saveTrackingFromLabel(fields: LabelOcrFields, receipt: File) {
    const trackNo = fields.trackingNumber.trim();
    if (!trackNo) {
      showToast(
        "Không đọc được mã vận đơn từ ảnh. Anh nhập tay hoặc chụp lại rõ hơn.",
        "error"
      );
      return;
    }
    const finalCarrier = (fields.carrier || carrier).trim() || "EMS";
    const feeNum =
      fields.shippingFee !== null && fields.shippingFee !== undefined
        ? fields.shippingFee
        : shippingFee.trim()
        ? Number.parseInt(shippingFee.trim(), 10)
        : null;

    setSavingTracking(true);
    try {
      const res = await fetch(`/api/parcels/${parcel.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          trackingNumber: trackNo,
          sentDate: fields.sentDate,
          carrier: finalCarrier,
          shippingFee: feeNum !== null && Number.isFinite(feeNum) ? feeNum : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || "Không thể cập nhật mã vận đơn", "error");
        return;
      }
      const saved = await saveShippingReceipt(parcel.id, receipt);
      setTrackingNumber(trackNo);
      setCarrier(finalCarrier);
      if (feeNum !== null && Number.isFinite(feeNum)) {
        setShippingFee(String(feeNum));
      }
      await refreshParcel();
      setTrackingModal(false);
      router.refresh();
      if (saved) showToast(`Đã lưu vận đơn từ ảnh: ${trackNo}`, "success");
      else showToast("Đã lưu mã vận đơn nhưng chưa lưu được ảnh. Vui lòng đính kèm lại.", "error");
    } catch {
      showToast("Lỗi kết nối máy chủ", "error");
    } finally {
      setSavingTracking(false);
    }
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
      router.refresh();
      showToast("Đã cập nhật thông tin vận đơn", "success");
    } finally {
      setSavingTracking(false);
    }
  }

  function openEditModal() {
    setEditTitle(trackingOnly ? "" : parcel.title);
    setEditSenderName(parcel.senderName);
    setEditSenderUnit(parcel.senderUnit);
    setEditRecipientDept(parcel.recipientDept || (trackingOnly ? "Đội Hành chính Tổng hợp" : ""));
    setEditRecipientContact(parcel.recipientContact);
    setEditOverdueDays(parcel.overdueDays);
    setEditNotes(parcel.notes);
    setEditItems(
      trackingOnly
        ? [{ localKey: "first", title: "", quantity: 1, note: "" }]
        : parcel.items.map((it) => ({
            id: it.id,
            localKey: it.id,
            title: it.title,
            quantity: it.quantity,
            note: it.note,
          }))
    );
    setEditModal(true);
  }

  function closeEditModal() {
    if (editPending.current) return;
    setEditModal(false);
    editButton.current?.focus();
  }

  async function handleSaveEdit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!isActive || editPending.current) return;
    const trimmedTitle = editTitle.trim();
    const validItems = editItems
      .map((it) => ({
        id: it.id,
        title: it.title.trim(),
        quantity: Math.max(1, Math.min(999, Math.round(Number(it.quantity) || 1))),
        note: it.note.trim(),
      }))
      .filter((it) => it.title.length > 0);

    function isPlaceholder(value: string) {
      const key = value.replace(/\s+/g, "").toUpperCase();
      return !/[\p{L}\p{N}]/u.test(value) || key === parcel.trackingNumber.toUpperCase() ||
        key === parcel.title.replace(/\s+/g, "").toUpperCase();
    }
    if (!trimmedTitle || (trackingOnly && isPlaceholder(trimmedTitle))) {
      showToast("Vui lòng nhập tên hồ sơ / nội dung chính.", "error");
      e.currentTarget.querySelector<HTMLInputElement>("#ed-title")?.focus();
      return;
    }
    if (validItems.length === 0 || (trackingOnly && validItems.some((it) => isPlaceholder(it.title)))) {
      showToast("Hãy nhập tên tài liệu cần kiểm đếm cho ít nhất một đầu mục.", "error");
      e.currentTarget.querySelector<HTMLInputElement>("[data-item-title]")?.focus();
      return;
    }

    editPending.current = true;
    setSavingEdit(true);
    try {
      const res = await fetch(`/api/parcels/${parcel.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(trackingOnly ? { upgradeToFull: true, recipientContact: editRecipientContact.trim() } : {}),
          title: trimmedTitle,
          senderName: editSenderName.trim(),
          senderUnit: editSenderUnit.trim(),
          recipientDept: editRecipientDept.trim() || "Đội Hành chính Tổng hợp",
          overdueDays: Math.max(1, Math.min(90, Math.round(Number(editOverdueDays) || 3))),
          notes: editNotes.trim(),
          items: validItems,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || "Không thể cập nhật thông tin hồ sơ.", "error");
        return;
      }
      if (trackingOnly && (data.parcel?.id !== parcel.id || data.parcel.trackingOnly !== false)) {
        showToast("Chưa xác minh được kết quả nâng cấp. Hãy tải lại trang để kiểm tra.", "error");
        return;
      }
      setParcel(data.parcel);
      setManualDept(data.parcel.recipientDept);
      setEditModal(false);
      editButton.current?.focus();
      if (trackingOnly) router.refresh();
      showToast(trackingOnly ? "Đã nâng cấp hồ sơ và tạo mã QR" : "Đã cập nhật thông tin hồ sơ", "success");
    } catch {
      showToast(trackingOnly ? "Mất kết nối. Tải lại trang để kiểm tra trước khi nâng cấp lại." : "Lỗi kết nối máy chủ.", "error");
    } finally {
      editPending.current = false;
      setSavingEdit(false);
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
    const note = window.prompt(trackingOnly
      ? `Dừng theo dõi vận đơn ${parcel.trackingNumber}? Sau khi hủy, vận đơn không thể nâng cấp thành hồ sơ. Lý do (có thể để trống):`
      : "Lý do hủy bưu kiện (có thể để trống):");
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
    if (trackingOnly) router.refresh();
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
            <h1 style={{ overflowWrap: "anywhere" }}>{parcel.title}</h1>
            <StatusBadge
              status={parcel.status}
              trackingOnly={trackingOnly}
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
          {isActive && (
            <button
              type="button"
              className={trackingOnly ? "btn btn-primary" : "btn btn-secondary"}
              ref={editButton}
              onClick={openEditModal}
            >
              {trackingOnly ? <Plus size={15} /> : <Pencil size={15} />}
              <span>{trackingOnly ? "Nâng cấp thành hồ sơ" : "Sửa hồ sơ"}</span>
            </button>
          )}

          {!trackingOnly && (
            <Link href={`/parcels/${parcel.id}/print`} className="btn btn-secondary">
              <Printer size={15} />
              <span>In phiếu QR</span>
            </Link>
          )}

          {canEdit && (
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
                  <div className={parcel.trackingNumber ? "info-v mono" : "info-v muted"}>
                    {parcel.trackingNumber || "Chưa nhập"}
                  </div>
                </div>
                <div>
                  <div className="info-k">{trackingOnly ? "Đơn vị vận chuyển" : "Đơn vị / Cước phí"}</div>
                  <div className="info-v">
                    {parcel.carrier}
                    {!trackingOnly && parcel.shippingFee !== null ? ` · ${formatCurrencyVND(parcel.shippingFee)}` : ""}
                  </div>
                </div>
                <div>
                  <div className="info-k">Ngày gửi bưu điện</div>
                  <div className="info-v">{formatDateTimeVN(parcel.sentAt)}</div>
                </div>
                {!trackingOnly && (
                  <>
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
                        {formatSenderDisplay(parcel.senderName, parcel.senderUnit) || "—"}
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
                  </>
                )}
              </div>

              {userRole === "admin" && parcel.trackingNumber && (
                <div>
                  <div className="info-k">Tài khoản Ship24</div>
                  <div className="info-v">
                    {parcel.trackingAccount ? ship24Labels[parcel.trackingAccount] : "Chưa gán"}
                    {parcel.trackingAccount && !parcel.trackingTrackerId && " · Chờ xác nhận đăng ký"}
                  </div>
                </div>
              )}

              {!trackingOnly && parcel.notes && (
                <div style={{ paddingTop: 6, borderTop: "1px solid var(--border)" }}>
                  <div className="info-k">Ghi chú nội bộ (không hiển thị trên trang QR)</div>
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
                    onRemove={canEdit ? handleDeleteAttachment : undefined}
                  />
                </div>
              )}
            </div>
          </section>

          {/* Checklist with compact 44x44 thumbnails */}
          {!trackingOnly && (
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
                          onRemove={canEdit ? handleDeleteAttachment : undefined}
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
          )}

          {/* Legacy Overview Photos (read-only if any exist) */}
          {parcel.overviewAttachments.length > 0 && (
            <section className="card">
              <div className="card-header">
                <h2>Ảnh tổng thể đã lưu (cũ)</h2>
              </div>
              <div className="card-body">
                <ThumbnailStrip
                  size="md"
                  items={parcel.overviewAttachments.map((a, i) => ({
                    id: a.id,
                    url: a.url,
                    label: `Ảnh tổng thể ${i + 1}`,
                  }))}
                  onRemove={canEdit ? handleDeleteAttachment : undefined}
                />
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

          {/* Ship24 tracking journey */}
          {(trackingOnly || parcel.trackingMilestone ||
            parcel.trackingEvents.length > 0 ||
            parcel.trackingCheckedAt) && (
            <section className="card">
              <div
                className="card-header"
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 10,
                  flexWrap: "wrap",
                }}
              >
                <h2>Hành trình vận đơn</h2>
                {parcel.trackingMilestone && (
                  <MilestoneBadge milestone={parcel.trackingMilestone} />
                )}
              </div>
              <div className="card-body">
                {parcel.trackingEvents.length === 0 ? (
                  <p className="secondary" style={{ fontSize: "0.85rem" }}>
                    Chưa có dữ liệu hành trình từ bưu điện.
                  </p>
                ) : (
                  <div className="timeline">
                    {parcel.trackingEvents.map((ev, idx) => {
                      const label = formatMilestone(ev.milestone) || ev.status;
                      const showRaw = Boolean(ev.status) && ev.status !== label;
                      return (
                        <div
                          key={`${ev.datetime}-${idx}`}
                          className={`timeline-item${idx === 0 ? " highlight" : ""}`}
                        >
                          <span className="timeline-dot" />
                          <div className="timeline-summary">{label}</div>
                          {showRaw && (
                            <div className="timeline-meta" style={{ marginTop: 0 }}>
                              {ev.status}
                            </div>
                          )}
                          <div className="timeline-meta">
                            {ev.datetime ? formatDateTimeVN(ev.datetime) : ""}
                            {ev.location ? ` · ${ev.location}` : ""}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
                {parcel.trackingCheckedAt && (
                  <p className="field-hint" style={{ marginTop: 10 }}>
                    Cập nhật từ Ship24 lúc{" "}
                    {formatDateTimeVN(parcel.trackingCheckedAt)}
                  </p>
                )}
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
          {!trackingOnly && (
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
          )}

          {!trackingOnly && parcel.confirmedAt && (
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

          {(isActive || canDelete) && (
            <section className="card card-pad detail-stack" style={{ gap: 8 }}>
              <span className="section-label">Quản lý bưu kiện</span>
              {canEdit && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm btn-full"
                  onClick={handleRegenerateQr}
                >
                  <RefreshCw size={14} />
                  <span>Tạo lại mã QR mới</span>
                </button>
              )}
              {isActive && (
                <button
                  type="button"
                  className="btn btn-danger btn-sm btn-full"
                  onClick={handleCancelParcel}
                >
                  <XCircle size={14} />
                  <span>Hủy bưu kiện</span>
                </button>
              )}
              {canDelete && (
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
          )}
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
                      <span>Chụp ảnh</span>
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

      {editModal && (
        <div
          className="modal-overlay"
          role="dialog"
          aria-modal="true"
          aria-label={editHeading}
          onClick={closeEditModal}
          onKeyDown={(e) => {
            if (e.key === "Escape") closeEditModal();
          }}
        >
          <div className="modal-card wide" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3>{editHeading}</h3>
                <div className="field-hint" style={{ overflowWrap: "anywhere" }}>
                  {trackingOnly
                    ? `Giữ nguyên vận đơn ${parcel.trackingNumber} và lịch sử hành trình.`
                    : "Mã QR hiện tại vẫn được giữ nguyên sau khi lưu."}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-icon-sm"
                aria-label="Đóng"
                disabled={savingEdit}
                onClick={closeEditModal}
              >
                <X size={18} />
              </button>
            </div>
            <form
              onSubmit={handleSaveEdit}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                const target = e.target as HTMLElement | null;
                if (
                  e.nativeEvent.isComposing ||
                  (target instanceof HTMLInputElement &&
                    target.type !== "submit" &&
                    target.type !== "button")
                ) {
                  e.preventDefault();
                }
              }}
            >
              <div className="modal-body">
                {trackingOnly && (
                  <p className="alert alert-info">
                    Khi nâng cấp, hệ thống tạo mã QR xác nhận và bật nhắc quá hạn tính từ ngày gửi ban đầu ({formatDateVN(parcel.sentAt || parcel.createdAt)}), kể cả khi bưu điện đã giao hàng. Liên kết theo dõi cũ sẽ hết hiệu lực.
                  </p>
                )}
                <div className="form-grid">
                  <div className="field col-span-2">
                    <label className="field-label" htmlFor="ed-title">
                      Tên hồ sơ / Nội dung chính *
                    </label>
                    <input
                      id="ed-title"
                      autoFocus={trackingOnly}
                      type="text"
                      className="input"
                      required
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      placeholder="VD: Hồ sơ thanh toán mua BĐHĐ Quý 1"
                    />
                  </div>
                  <div className="field">
                    <label className="field-label" htmlFor="ed-sname">
                      Người gửi
                    </label>
                    <input
                      id="ed-sname"
                      type="text"
                      className="input"
                      value={editSenderName}
                      onChange={(e) => setEditSenderName(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label className="field-label" htmlFor="ed-sunit">
                      Đơn vị gửi
                    </label>
                    <input
                      id="ed-sunit"
                      type="text"
                      className="input"
                      value={editSenderUnit}
                      onChange={(e) => setEditSenderUnit(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label className="field-label" htmlFor="ed-rdept">
                      Đơn vị nhận
                    </label>
                    <input
                      id="ed-rdept"
                      type="text"
                      className="input"
                      value={editRecipientDept}
                      onChange={(e) => setEditRecipientDept(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label className="field-label" htmlFor="ed-overdue">
                      Ngưỡng nhắc quá hạn (ngày)
                    </label>
                    <input
                      id="ed-overdue"
                      type="number"
                      min={1}
                      max={90}
                      className="input"
                      value={editOverdueDays}
                      onChange={(e) => setEditOverdueDays(Number(e.target.value) || 3)}
                    />
                  </div>
                  {trackingOnly && (
                    <div className="field col-span-2">
                      <label className="field-label" htmlFor="ed-contact">Người nhận (nếu có)</label>
                      <input
                        id="ed-contact"
                        type="text"
                        className="input"
                        value={editRecipientContact}
                        onChange={(e) => setEditRecipientContact(e.target.value)}
                      />
                    </div>
                  )}
                  <div className="field col-span-2">
                    <label className="field-label" htmlFor="ed-notes">
                      Ghi chú nội bộ
                    </label>
                    <textarea
                      id="ed-notes"
                      className="textarea"
                      style={{ minHeight: 64 }}
                      value={editNotes}
                      onChange={(e) => setEditNotes(e.target.value)}
                    />
                  </div>
                </div>

                <div className="field" style={{ marginTop: 4 }}>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                    }}
                  >
                    <div>
                      <span className="field-label">{trackingOnly ? "Danh mục hồ sơ *" : "Danh mục đầu mục"}</span>
                      <div className="field-hint">
                        {trackingOnly
                          ? "Nhập ít nhất một tài liệu cần kiểm đếm."
                          : "Ảnh thumbnail đã gắn cho các đầu mục cũ sẽ được giữ nguyên."}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() =>
                        setEditItems((prev) => [
                          ...prev,
                          {
                            localKey: crypto.randomUUID(),
                            title: "",
                            quantity: 1,
                            note: "",
                          },
                        ])
                      }
                    >
                      <Plus size={14} />
                      <span>Thêm dòng</span>
                    </button>
                  </div>

                  <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 6 }}>
                    {editItems.map((it, idx) => (
                      <div
                        key={it.localKey}
                        style={{
                          display: "grid",
                          gridTemplateColumns: "minmax(0, 1fr) 72px auto",
                          gap: 8,
                          alignItems: "center",
                        }}
                      >
                        <input
                          type="text"
                          className="input"
                          style={{ height: 36 }}
                          data-item-title
                          aria-label={`Đầu mục ${idx + 1}`}
                          required={trackingOnly && editItems.length === 1}
                          placeholder={`Đầu mục ${idx + 1}`}
                          value={it.title}
                          onChange={(e) =>
                            setEditItems((prev) =>
                              prev.map((row) =>
                                row.localKey === it.localKey
                                  ? { ...row, title: e.target.value }
                                  : row
                              )
                            )
                          }
                        />
                        <input
                          type="number"
                          min={1}
                          max={999}
                          className="input"
                          style={{ height: 36, textAlign: "center" }}
                          aria-label="Số lượng"
                          value={it.quantity}
                          onChange={(e) =>
                            setEditItems((prev) =>
                              prev.map((row) =>
                                row.localKey === it.localKey
                                  ? { ...row, quantity: Math.max(1, Number(e.target.value) || 1) }
                                  : row
                              )
                            )
                          }
                        />
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon-sm"
                          aria-label="Xóa dòng"
                          disabled={editItems.length === 1}
                          onClick={() =>
                            setEditItems((prev) =>
                              prev.filter((row) => row.localKey !== it.localKey)
                            )
                          }
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={savingEdit}
                  onClick={closeEditModal}
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={savingEdit}
                >
                  {savingEdit ? "Đang lưu…" : trackingOnly ? "Nâng cấp hồ sơ" : "Lưu thay đổi"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {scannerOpen && (
        <ShippingLabelCapture
          onApply={async (fields, receipt) => {
            setScannerOpen(false);
            await saveTrackingFromLabel(fields, receipt);
          }}
          onClose={() => setScannerOpen(false)}
        />
      )}
    </div>
  );
}
