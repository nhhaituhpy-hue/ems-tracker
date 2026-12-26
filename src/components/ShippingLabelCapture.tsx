"use client";

import { useRef, useState } from "react";
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Loader2,
  X,
} from "lucide-react";
import { compressImageFile } from "@/lib/client-image";

export interface LabelOcrFields {
  trackingNumber: string;
  carrier: string;
  shippingFee: number | null;
  sentDate: string | null;
  senderName: string;
  senderPhone: string;
  senderAddress: string;
  recipientName: string;
  recipientPhone: string;
  recipientAddress: string;
  notes: string;
}

export interface LabelCaptureMeta {
  barcode: string;
  attachmentSaved: boolean;
  ocrUsed: boolean;
}

const EMPTY_FIELDS: LabelOcrFields = {
  trackingNumber: "",
  carrier: "",
  shippingFee: null,
  sentDate: null,
  senderName: "",
  senderPhone: "",
  senderAddress: "",
  recipientName: "",
  recipientPhone: "",
  recipientAddress: "",
  notes: "",
};

async function decodeBarcodeFromFile(file: File): Promise<string> {
  try {
    const { Html5Qrcode, Html5QrcodeSupportedFormats } = await import(
      "html5-qrcode"
    );
    const F = Html5QrcodeSupportedFormats;
    const holderId = `ems-label-decode-${Date.now()}`;
    const holder = document.createElement("div");
    holder.id = holderId;
    holder.style.display = "none";
    document.body.appendChild(holder);
    try {
      const decoder = new Html5Qrcode(holderId, {
        formatsToSupport: [
          F.CODE_128,
          F.CODE_39,
          F.CODE_93,
          F.ITF,
          F.EAN_13,
          F.EAN_8,
          F.UPC_A,
          F.UPC_E,
          F.CODABAR,
          F.QR_CODE,
        ],
        verbose: false,
      });
      const res = await decoder.scanFileV2(file, false);
      return (res?.decodedText || "").trim().toUpperCase();
    } finally {
      try {
        holder.remove();
      } catch {
        // ignore
      }
    }
  } catch {
    return "";
  }
}

export function ShippingLabelCapture({
  parcelId,
  onApply,
  onClose,
}: {
  parcelId: string;
  onApply: (fields: LabelOcrFields, meta: LabelCaptureMeta) => void | Promise<void>;
  onClose: () => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState("");
  const [error, setError] = useState("");
  const [preview, setPreview] = useState("");
  const [summary, setSummary] = useState<LabelOcrFields | null>(null);

  async function handleFile(file: File) {
    setError("");
    setSummary(null);
    setBusy(true);
    setStage("Đang xử lý ảnh…");
    if (preview) URL.revokeObjectURL(preview);
    setPreview(URL.createObjectURL(file));

    try {
      const compressed = await compressImageFile(file);

      setStage("Đang đọc mã vạch trên ảnh…");
      const barcode = await decodeBarcodeFromFile(compressed);

      setStage("Đang lưu ảnh vào hồ sơ bưu kiện…");
      let attachmentSaved = false;
      try {
        const fd = new FormData();
        fd.append("kind", "shipping_receipt");
        fd.append("files", compressed, compressed.name || "van-don.jpg");
        const up = await fetch(`/api/parcels/${parcelId}/attachments`, {
          method: "POST",
          body: fd,
        });
        attachmentSaved = up.ok;
      } catch {
        attachmentSaved = false;
      }

      setStage("Đang đọc thông tin trên nhãn (OCR)…");
      let fields: LabelOcrFields = { ...EMPTY_FIELDS };
      let ocrUsed = false;
      try {
        const fd = new FormData();
        fd.append("file", compressed, compressed.name || "van-don.jpg");
        const res = await fetch("/api/ocr/shipping-label", {
          method: "POST",
          body: fd,
        });
        const data = await res.json();
        if (res.ok && data?.fields) {
          fields = { ...EMPTY_FIELDS, ...(data.fields as Partial<LabelOcrFields>) } as LabelOcrFields;
          ocrUsed = true;
        } else if (!res.ok) {
          setError(data?.error || "Không đọc được thông tin từ ảnh.");
        }
      } catch {
        setError("Không gọi được dịch vụ OCR.");
      }

      const trackingNumber = barcode || fields.trackingNumber || "";
      const merged: LabelOcrFields = { ...fields, trackingNumber };

      if (!trackingNumber && !fields.senderName && !fields.recipientName) {
        setSummary(merged);
        setError(
          "Không đọc được mã vận đơn hay thông tin trên ảnh. Anh chụp lại rõ hơn hoặc nhập tay."
        );
        return;
      }

      setSummary(merged);
      setStage("Đang điền thông tin…");
      await onApply(merged, { barcode, attachmentSaved, ocrUsed });
    } catch {
      setError("Có lỗi khi xử lý ảnh. Anh thử lại giúp em.");
    } finally {
      setBusy(false);
      setStage("");
    }
  }

  return (
    <div
      className="modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Chụp ảnh vận đơn"
      onClick={onClose}
    >
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Camera size={18} />
            <h3>Chụp ảnh vận đơn</h3>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon-sm"
            aria-label="Đóng"
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">
          <p className="field-hint">
            Chụp ảnh nhãn/biên lai EMS. Ảnh được lưu vào hồ sơ bưu kiện làm tư
            liệu, hệ thống tự đọc mã vận đơn và các thông tin in trên nhãn.
          </p>

          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            capture="environment"
            style={{ display: "none" }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) handleFile(file);
            }}
          />

          {preview && (
            <div
              style={{
                marginTop: 8,
                borderRadius: 10,
                overflow: "hidden",
                border: "1px solid var(--border)",
                maxHeight: 260,
                background: "#000",
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={preview}
                alt="Ảnh vận đơn"
                style={{ width: "100%", display: "block", objectFit: "contain", maxHeight: 260 }}
              />
            </div>
          )}

          {busy && (
            <p
              className="field-hint"
              style={{ textAlign: "center", marginTop: 10 }}
            >
              <Loader2 size={14} style={{ verticalAlign: "-2px", marginRight: 6 }} />
              {stage || "Đang xử lý…"}
            </p>
          )}

          {error && (
            <div className="alert alert-error" style={{ marginTop: 10 }}>
              <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{error}</span>
            </div>
          )}

          {summary && !error && (
            <div
              className="field-hint"
              style={{
                marginTop: 10,
                border: "1px solid var(--border)",
                borderRadius: 10,
                padding: "10px 12px",
                lineHeight: 1.5,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 4 }}>
                <CheckCircle2 size={14} />
                <strong>Đã đọc từ ảnh</strong>
              </div>
              {summary.trackingNumber && (
                <div>
                  Mã vận đơn: <span className="mono">{summary.trackingNumber}</span>
                </div>
              )}
              {summary.carrier && <div>Đơn vị: {summary.carrier}</div>}
              {summary.shippingFee !== null && (
                <div>Cước phí: {summary.shippingFee.toLocaleString("vi-VN")} đ</div>
              )}
              {summary.sentDate && <div>Ngày gửi: {summary.sentDate}</div>}
              {summary.senderName && (
                <div>Người gửi: {summary.senderName}</div>
              )}
              {summary.recipientName && (
                <div>Người nhận: {summary.recipientName}</div>
              )}
              {summary.notes && <div>Ghi chú: {summary.notes}</div>}
            </div>
          )}
        </div>
        <div className="modal-footer">
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
          >
            <Camera size={15} />
            {busy ? "Đang xử lý…" : preview ? "Chụp lại ảnh khác" : "Chụp ảnh vận đơn"}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onClose}
          >
            Nhập tay
          </button>
        </div>
      </div>
    </div>
  );
}
