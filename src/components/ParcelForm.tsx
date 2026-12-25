"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  ImagePlus,
  Plus,
  Trash2,
} from "lucide-react";
import { compressImageFile } from "@/lib/client-image";
import type { ChecklistTemplateDTO, ParcelDefaultsDTO } from "@/lib/types";
import { ThumbnailStrip } from "./ThumbnailStrip";
import { useToast } from "./ToastProvider";

interface DraftImage {
  localId: string;
  file: File;
  previewUrl: string;
}

interface DraftItem {
  localId: string;
  title: string;
  quantity: number;
  note: string;
  images: DraftImage[];
}

function makeLocalId() {
  return Math.random().toString(36).slice(2, 10);
}

export function ParcelForm({
  defaults,
  templates,
  defaultSenderName,
  defaultSenderUnit = "",
}: {
  defaults: ParcelDefaultsDTO;
  templates: ChecklistTemplateDTO[];
  defaultSenderName: string;
  defaultSenderUnit?: string;
}) {
  const router = useRouter();
  const { showToast } = useToast();

  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [overdueDays, setOverdueDays] = useState(defaults.defaultOverdueDays);
  const [showShipping, setShowShipping] = useState(false);

  const [senderName, setSenderName] = useState(
    defaults.defaultSenderName || defaultSenderName
  );
  const [senderUnit, setSenderUnit] = useState(
    defaultSenderUnit || defaults.defaultSenderUnit || ""
  );
  const [senderPhone, setSenderPhone] = useState(defaults.defaultSenderPhone);
  const [senderAddress, setSenderAddress] = useState(defaults.defaultSenderAddress);
  const [recipientDept, setRecipientDept] = useState(
    defaults.defaultRecipientDept || "Đội Hành chính Tổng hợp"
  );
  const [recipientContact, setRecipientContact] = useState("");
  const [recipientPhone, setRecipientPhone] = useState(defaults.defaultRecipientPhone);
  const [recipientAddress, setRecipientAddress] = useState(defaults.defaultRecipientAddress);

  const [items, setItems] = useState<DraftItem[]>([
    { localId: makeLocalId(), title: "", quantity: 1, note: "", images: [] },
  ]);

  const [saveAsTemplate, setSaveAsTemplate] = useState(false);
  const [templateName, setTemplateName] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const createdUrlsRef = useRef<string[]>([]);

  useEffect(() => {
    const urls = createdUrlsRef.current;
    return () => {
      for (const u of urls) {
        URL.revokeObjectURL(u);
      }
    };
  }, []);

  async function processFiles(files: FileList | File[]): Promise<DraftImage[]> {
    const arr = Array.from(files).filter((f) => f.type.startsWith("image/"));
    const results: DraftImage[] = [];
    for (const file of arr.slice(0, 6)) {
      const compressed = await compressImageFile(file);
      const previewUrl = URL.createObjectURL(compressed);
      createdUrlsRef.current.push(previewUrl);
      results.push({ localId: makeLocalId(), file: compressed, previewUrl });
    }
    return results;
  }

  async function addItemFiles(itemLocalId: string, files: FileList | File[]) {
    const processed = await processFiles(files);
    if (processed.length === 0) return;
    setItems((prev) =>
      prev.map((it) =>
        it.localId === itemLocalId
          ? { ...it, images: [...it.images, ...processed].slice(0, 3) }
          : it
      )
    );
  }

  function applyTemplate(templateId: string) {
    const tpl = templates.find((t) => t.id === templateId);
    if (!tpl) return;
    if (!title.trim()) {
      setTitle(tpl.name);
    }
    setItems(
      tpl.items.map((it) => ({
        localId: makeLocalId(),
        title: it.title,
        quantity: it.quantity || 1,
        note: it.note || "",
        images: [],
      }))
    );
    showToast(`Đã áp dụng mẫu "${tpl.name}"`, "info");
  }

  function removeItemImage(itemLocalId: string, imgLocalId: string) {
    setItems((prev) =>
      prev.map((it) =>
        it.localId === itemLocalId
          ? { ...it, images: it.images.filter((im) => im.localId !== imgLocalId) }
          : it
      )
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const validItems = items.filter((it) => it.title.trim().length > 0);
    if (!title.trim()) {
      showToast("Vui lòng nhập tiêu đề bưu kiện.", "error");
      return;
    }
    if (validItems.length === 0) {
      showToast("Vui lòng nhập ít nhất 1 đầu mục tài liệu.", "error");
      return;
    }

    setSubmitting(true);
    try {
      const createRes = await fetch("/api/parcels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          notes: notes.trim(),
          overdueDays: Number(overdueDays) || 3,
          senderName: senderName.trim(),
          senderUnit: senderUnit.trim(),
          senderPhone,
          senderAddress,
          recipientDept,
          recipientContact,
          recipientPhone,
          recipientAddress,
          items: validItems.map((it) => ({
            title: it.title.trim(),
            quantity: Math.max(1, Number(it.quantity) || 1),
            note: it.note.trim(),
          })),
        }),
      });
      const createData = await createRes.json();
      if (!createRes.ok) {
        showToast(createData.error || "Không thể tạo bưu kiện.", "error");
        setSubmitting(false);
        return;
      }

      const parcel = createData.parcel;
      const parcelId: string = parcel.id;

      // Upload per-item reference thumbnails
      for (let i = 0; i < validItems.length; i++) {
        const draftItem = validItems[i];
        const serverItem = parcel.items[i];
        if (draftItem.images.length > 0 && serverItem?.id) {
          const fd = new FormData();
          fd.append("kind", "item_reference");
          fd.append("parcelItemId", serverItem.id);
          for (const img of draftItem.images) {
            fd.append("files", img.file, img.file.name);
          }
          await fetch(`/api/parcels/${parcelId}/attachments`, {
            method: "POST",
            body: fd,
          });
        }
      }

      // Optional save as template
      if (saveAsTemplate && templateName.trim()) {
        await fetch("/api/templates", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: templateName.trim(),
            description: "",
            items: validItems.map((it) => ({
              title: it.title.trim(),
              quantity: Math.max(1, Number(it.quantity) || 1),
              note: it.note.trim(),
            })),
          }),
        });
      }

      showToast(`Đã tạo bưu kiện ${parcel.code}`, "success");
      router.push(`/parcels/${parcelId}`);
      router.refresh();
    } catch {
      showToast("Lỗi kết nối máy chủ.", "error");
      setSubmitting(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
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
      <div className="page-header">
        <div>
          <Link
            href="/"
            className="btn btn-ghost btn-sm"
            style={{ marginLeft: -8, marginBottom: 6 }}
          >
            <ArrowLeft size={14} />
            <span>Quay lại danh sách</span>
          </Link>
          <h1>Tạo bưu kiện mới</h1>
          <p className="page-subtitle">
            Nhập tên hồ sơ, người gửi / đơn vị và danh mục tài liệu kèm ảnh thumbnail (tùy chọn).
          </p>
        </div>
      </div>

      <div className="detail-stack" style={{ maxWidth: 860 }}>
        {/* Basic Info */}
        <section className="card">
          <div className="card-header">
            <h2>Thông tin chung</h2>
            {templates.length > 0 && (
              <select
                className="select"
                style={{ width: "auto", minWidth: 210, height: 34, fontSize: "0.84rem" }}
                defaultValue=""
                onChange={(e) => {
                  if (e.target.value) applyTemplate(e.target.value);
                  e.target.value = "";
                }}
                aria-label="Áp dụng mẫu checklist"
              >
                <option value="">Áp dụng mẫu checklist…</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.items.length} mục)
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="card-body detail-stack">
            <div className="form-grid">
              <div className="field col-span-2">
                <label className="field-label" htmlFor="p-title">
                  Tên hồ sơ / Nội dung chính *
                </label>
                <input
                  id="p-title"
                  type="text"
                  className="input"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="VD: Hồ sơ thanh toán hợp đồng tháng 12/2026"
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="p-sname">
                  Người gửi
                </label>
                <input
                  id="p-sname"
                  type="text"
                  className="input"
                  value={senderName}
                  onChange={(e) => setSenderName(e.target.value)}
                  placeholder="VD: Nguyễn Hoàng Hải"
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="p-sunit">
                  Đơn vị gửi
                </label>
                <input
                  id="p-sunit"
                  type="text"
                  className="input"
                  value={senderUnit}
                  onChange={(e) => setSenderUnit(e.target.value)}
                  placeholder="VD: Đài Tuy Hòa"
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="p-recipient-dept">
                  Đơn vị nhận
                </label>
                <input
                  id="p-recipient-dept"
                  type="text"
                  className="input"
                  value={recipientDept}
                  onChange={(e) => setRecipientDept(e.target.value)}
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="p-overdue">
                  Cảnh báo quá hạn sau (ngày)
                </label>
                <input
                  id="p-overdue"
                  type="number"
                  min={1}
                  max={90}
                  className="input"
                  value={overdueDays}
                  onChange={(e) => setOverdueDays(Number(e.target.value) || 3)}
                />
              </div>

              <div className="field col-span-2">
                <label className="field-label" htmlFor="p-notes">
                  Ghi chú nội bộ (chỉ xem trong quản trị, không hiển thị trên trang QR)
                </label>
                <textarea
                  id="p-notes"
                  className="textarea"
                  style={{ minHeight: 68 }}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Ghi chú riêng cho bạn theo dõi (không hiển thị cho người quét QR)…"
                />
              </div>
            </div>
          </div>
        </section>

        {/* Checklist with per-row compact thumbnails */}
        <section className="card">
          <div className="card-header">
            <div>
              <h2>Danh mục hồ sơ (Checklist)</h2>
              <p className="field-hint">
                Mỗi dòng có thể đính kèm tối đa 3 ảnh thumbnail nhỏ để người nhận chạm phóng to kiểm tra.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() =>
                setItems((prev) => [
                  ...prev,
                  { localId: makeLocalId(), title: "", quantity: 1, note: "", images: [] },
                ])
              }
            >
              <Plus size={14} />
              <span>Thêm dòng</span>
            </button>
          </div>

          <div className="card-body detail-stack" style={{ gap: 10 }}>
            {items.map((item, idx) => (
              <div key={item.localId} className="checklist-editor-row">
                <input
                  type="text"
                  className="input"
                  style={{ height: 36 }}
                  placeholder={`Đầu mục ${idx + 1} (VD: Giấy đề nghị thanh toán bản gốc)`}
                  value={item.title}
                  onChange={(e) =>
                    setItems((prev) =>
                      prev.map((it) =>
                        it.localId === item.localId ? { ...it, title: e.target.value } : it
                      )
                    )
                  }
                />

                <input
                  type="number"
                  className="input"
                  style={{ height: 36, textAlign: "center" }}
                  min={1}
                  max={999}
                  aria-label="Số lượng"
                  title="Số lượng bản"
                  value={item.quantity}
                  onChange={(e) =>
                    setItems((prev) =>
                      prev.map((it) =>
                        it.localId === item.localId
                          ? { ...it, quantity: Math.max(1, Number(e.target.value) || 1) }
                          : it
                      )
                    )
                  }
                />

                <div
                  className="checklist-editor-thumb"
                  style={{ display: "flex", alignItems: "center", gap: 6 }}
                >
                  <ThumbnailStrip
                    size="sm"
                    items={item.images.map((im) => ({
                      id: im.localId,
                      url: im.previewUrl,
                      label: item.title || `Đầu mục ${idx + 1}`,
                    }))}
                    onRemove={(imgId) => removeItemImage(item.localId, imgId)}
                  />
                  {item.images.length < 3 && (
                    <label
                      className="thumb-upload-btn"
                      title="Gắn ảnh thumbnail cho đầu mục này"
                    >
                      <ImagePlus size={16} strokeWidth={1.6} />
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        className="sr-only"
                        onChange={(e) => {
                          if (e.target.files) addItemFiles(item.localId, e.target.files);
                          e.target.value = "";
                        }}
                      />
                    </label>
                  )}
                </div>

                <button
                  type="button"
                  className="btn btn-ghost btn-icon-sm"
                  aria-label="Xóa dòng"
                  disabled={items.length === 1}
                  onClick={() =>
                    setItems((prev) => prev.filter((it) => it.localId !== item.localId))
                  }
                >
                  <Trash2 size={15} />
                </button>
              </div>
            ))}

            <div style={{ paddingTop: 6, display: "flex", flexDirection: "column", gap: 8 }}>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={saveAsTemplate}
                  onChange={(e) => setSaveAsTemplate(e.target.checked)}
                />
                <span>Lưu checklist này làm bộ mẫu để tái sử dụng</span>
              </label>
              {saveAsTemplate && (
                <input
                  type="text"
                  className="input"
                  style={{ maxWidth: 340 }}
                  placeholder="Tên mẫu (VD: Hồ sơ tạm ứng hàng tháng)"
                  value={templateName}
                  onChange={(e) => setTemplateName(e.target.value)}
                />
              )}
            </div>
          </div>
        </section>

        {/* Collapsible Envelope Address Details */}
        <section className="card">
          <button
            type="button"
            className="card-header"
            style={{ width: "100%", border: 0, background: "transparent", textAlign: "left" }}
            onClick={() => setShowShipping((v) => !v)}
          >
            <div>
              <h2>Thông tin nhãn dán phong bì (tùy chọn)</h2>
              <p className="field-hint">Dùng khi in nhãn dán bên ngoài phong bì EMS (đã điền sẵn từ Cài đặt).</p>
            </div>
            {showShipping ? <ChevronUp size={18} className="muted" /> : <ChevronDown size={18} className="muted" />}
          </button>

          {showShipping && (
            <div className="card-body form-grid" style={{ borderTop: "1px solid var(--border)" }}>
              <div className="field">
                <label className="field-label" htmlFor="p-sphone">SĐT người gửi</label>
                <input id="p-sphone" className="input" value={senderPhone} onChange={(e) => setSenderPhone(e.target.value)} />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="p-saddr">Địa chỉ người gửi</label>
                <input id="p-saddr" className="input" value={senderAddress} onChange={(e) => setSenderAddress(e.target.value)} />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="p-rcontact">Người liên hệ nhận</label>
                <input id="p-rcontact" className="input" value={recipientContact} onChange={(e) => setRecipientContact(e.target.value)} placeholder="Văn thư Đội HCTH" />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="p-rphone">SĐT nơi nhận</label>
                <input id="p-rphone" className="input" value={recipientPhone} onChange={(e) => setRecipientPhone(e.target.value)} />
              </div>
              <div className="field col-span-2">
                <label className="field-label" htmlFor="p-raddr">Địa chỉ nơi nhận</label>
                <input id="p-raddr" className="input" value={recipientAddress} onChange={(e) => setRecipientAddress(e.target.value)} />
              </div>
            </div>
          )}
        </section>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, paddingTop: 4 }}>
          <Link href="/" className="btn btn-secondary">
            Hủy
          </Link>
          <button type="submit" className="btn btn-primary" disabled={submitting}>
            {submitting ? "Đang tạo & sinh mã QR…" : "Tạo bưu kiện & Sinh mã QR"}
          </button>
        </div>
      </div>
    </form>
  );
}
