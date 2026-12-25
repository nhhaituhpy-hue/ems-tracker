import type { Metadata } from "next";
import { OfflineRetry } from "@/components/OfflineRetry";

export const metadata: Metadata = {
  title: "Mất kết nối mạng — EMS Tracker",
  robots: { index: false, follow: false },
};

export default function OfflinePage() {
  return (
    <main className="confirm-shell" style={{ paddingBottom: 48 }}>
      <div className="confirm-container">
        <div className="confirm-receipt">
          <div className="confirm-receipt-icon muted">
            <svg
              width="26"
              height="26"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M2 8.82a15 15 0 0 1 20 0" />
              <path d="M5 12.859a10 10 0 0 1 14 0" />
              <path d="M8.5 16.429a5 5 0 0 1 7 0" />
              <path d="M12 20h.01" />
              <path d="m2 2 20 20" />
            </svg>
          </div>
          <h1 style={{ fontSize: "1.3rem", marginBottom: 8 }}>
            Không có kết nối mạng
          </h1>
          <p className="secondary" style={{ fontSize: "0.9rem", marginBottom: 16 }}>
            EMS Tracker cần Internet để tải dữ liệu bưu kiện. Kiểm tra Wi-Fi/4G
            rồi thử lại.
          </p>
          <OfflineRetry />
        </div>
      </div>
    </main>
  );
}
