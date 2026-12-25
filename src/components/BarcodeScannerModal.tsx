"use client";

import { useEffect, useId, useState } from "react";
import { AlertCircle, Camera, X } from "lucide-react";

export function BarcodeScannerModal({
  onDetected,
  onClose,
}: {
  onDetected: (code: string) => void;
  onClose: () => void;
}) {
  const reactId = useId();
  const readerId = `ems-barcode-${reactId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    let scannerInstance: {
      stop: () => Promise<void>;
      clear: () => void;
    } | null = null;

    async function start() {
      if (
        typeof window === "undefined" ||
        !navigator.mediaDevices ||
        !navigator.mediaDevices.getUserMedia
      ) {
        setError(
          "Trình duyệt không hỗ trợ truy cập camera. Lưu ý: camera chỉ hoạt động khi website chạy qua HTTPS (ví dụ https://ems.cnsvn.com)."
        );
        return;
      }

      try {
        const { Html5Qrcode, Html5QrcodeSupportedFormats } = await import(
          "html5-qrcode"
        );
        if (!active) return;

        const scanner = new Html5Qrcode(readerId, {
          formatsToSupport: [
            Html5QrcodeSupportedFormats.CODE_128,
            Html5QrcodeSupportedFormats.CODE_39,
            Html5QrcodeSupportedFormats.EAN_13,
            Html5QrcodeSupportedFormats.QR_CODE,
          ],
          verbose: false,
        });
        scannerInstance = scanner;

        await scanner.start(
          { facingMode: "environment" },
          {
            fps: 10,
            qrbox: { width: 260, height: 110 },
            aspectRatio: 1.5,
          },
          (decodedText) => {
            const cleaned = decodedText.trim().toUpperCase();
            if (!cleaned) return;
            scanner
              .stop()
              .catch(() => {})
              .finally(() => {
                onDetected(cleaned);
              });
          },
          () => {
            // ignore frame decode misses
          }
        );

        if (active) setReady(true);
      } catch (err) {
        if (!active) return;
        const msg = err instanceof Error ? err.message : String(err);
        setError(
          msg.toLowerCase().includes("permission")
            ? "Bạn chưa cấp quyền sử dụng camera. Vui lòng bật quyền camera trong trình duyệt hoặc nhập mã vận đơn thủ công."
            : "Không thể mở camera để quét mã vạch. Hãy đảm bảo trang dùng HTTPS và camera không bị ứng dụng khác chiếm dụng."
        );
      }
    }

    start();

    return () => {
      active = false;
      if (scannerInstance) {
        scannerInstance
          .stop()
          .catch(() => {})
          .finally(() => {
            try {
              scannerInstance?.clear();
            } catch {
              // ignore
            }
          });
      }
    };
  }, [onDetected, readerId]);

  return (
    <div
      className="modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Quét mã vạch vận đơn EMS"
      onClick={onClose}
    >
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Camera size={18} />
            <h3>Quét mã vạch vận đơn EMS</h3>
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
          {error ? (
            <div className="alert alert-error">
              <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{error}</span>
            </div>
          ) : (
            <>
              <p className="field-hint">
                Đưa mã vạch trên biên lai EMS (ví dụ <span className="mono">EE123456789VN</span>) vào khung hình camera.
              </p>
              <div
                id={readerId}
                style={{
                  width: "100%",
                  minHeight: 240,
                  borderRadius: 10,
                  overflow: "hidden",
                  background: "#18181b",
                }}
              />
              {!ready && (
                <p className="field-hint" style={{ textAlign: "center" }}>
                  Đang khởi động camera…
                </p>
              )}
            </>
          )}
        </div>
        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Đóng
          </button>
        </div>
      </div>
    </div>
  );
}
