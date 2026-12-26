"use client";

import { useEffect, useId, useRef, useState } from "react";
import { AlertCircle, Camera, Keyboard, X } from "lucide-react";

interface ScannerInstance {
  isScanning?: boolean;
  stop: () => Promise<void>;
  clear: () => void;
}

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
  const [detected, setDetected] = useState("");

  // Keep latest callbacks without restarting the camera on parent re-renders
  const onDetectedRef = useRef(onDetected);
  const onCloseRef = useRef(onClose);
  const handledRef = useRef(false);
  useEffect(() => {
    onDetectedRef.current = onDetected;
  }, [onDetected]);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    let active = true;
    let scanner: ScannerInstance | null = null;

    function stopScanner() {
      if (!scanner) return;
      const s = scanner;
      try {
        if (s.isScanning) {
          s.stop()
            .catch(() => {})
            .finally(() => {
              try {
                s.clear();
              } catch {
                // ignore
              }
            });
        } else {
          try {
            s.clear();
          } catch {
            // ignore
          }
        }
      } catch {
        // ignore "scanner is not running" errors
      }
    }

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

        const F = Html5QrcodeSupportedFormats;
        const scannerInstance = new Html5Qrcode(readerId, {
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
          experimentalFeatures: {
            useBarCodeDetectorIfSupported: true,
          },
          verbose: false,
        });
        scanner = scannerInstance as unknown as ScannerInstance;

        await scannerInstance.start(
          { facingMode: "environment" },
          {
            fps: 10,
            qrbox: (viewfinderWidth: number, viewfinderHeight: number) => {
              const width = Math.floor(Math.min(viewfinderWidth * 0.92, 420));
              const height = Math.floor(
                Math.min(Math.max(viewfinderHeight * 0.55, 90), 190)
              );
              return {
                width: Math.max(width, 160),
                height: Math.max(height, 80),
              };
            },
            aspectRatio: 1.6,
          },
          (decodedText: string) => {
            if (handledRef.current) return;
            const cleaned = decodedText.trim().toUpperCase();
            if (!cleaned) return;
            handledRef.current = true;
            setDetected(cleaned);
            // Notify the parent immediately; stopping the camera happens in the
            // background because html5-qrcode can hang or reject when stop() is
            // awaited inside the decode callback.
            try {
              onDetectedRef.current(cleaned);
            } finally {
              stopScanner();
            }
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
      stopScanner();
    };
  }, [readerId]);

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
                Đưa mã vạch trên biên lai EMS (ví dụ{" "}
                <span className="mono">EE123456789VN</span>) vào khung hình camera.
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
              {detected ? (
                <p
                  className="field-hint"
                  style={{ textAlign: "center", fontWeight: 500 }}
                >
                  Đã đọc mã <span className="mono">{detected}</span> — đang xử lý…
                </p>
              ) : (
                !ready && (
                  <p className="field-hint" style={{ textAlign: "center" }}>
                    Đang khởi động camera…
                  </p>
                )
              )}
            </>
          )}
        </div>
        <div className="modal-footer">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => onCloseRef.current()}
          >
            <Keyboard size={15} />
            Nhập tay
          </button>
        </div>
      </div>
    </div>
  );
}
