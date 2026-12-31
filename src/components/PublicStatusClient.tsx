"use client";

import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  Circle,
  ExternalLink,
  Package,
  XCircle,
} from "lucide-react";
import { formatDateVN, formatDateTimeVN } from "@/lib/format";
import type { PublicStatusResponse } from "@/lib/types";
import { DotsSpinner } from "./DotsSpinner";
import { MilestoneBadge, StatusBadge } from "./StatusBadge";

export function PublicStatusClient({ token }: { token: string }) {
  const [data, setData] = useState<PublicStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const res = await fetch(
          `/api/public/status/${encodeURIComponent(token)}`,
          { cache: "no-store" }
        );
        const json = await res.json().catch(() => null);
        if (cancelled) return;
        if (!res.ok || !json) {
          setLoadError(json?.error || "Không tìm thấy bưu kiện tương ứng.");
        } else {
          setData(json as PublicStatusResponse);
        }
      } catch {
        if (!cancelled) {
          setLoadError("Lỗi kết nối mạng, vui lòng thử lại.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [token]);

  if (loading) {
    return (
      <main className="route-loading-full">
        <DotsSpinner size="md" />
      </main>
    );
  }

  if (loadError || !data) {
    return (
      <main className="confirm-shell" style={{ paddingBottom: 48 }}>
        <div className="confirm-container">
          <div className="confirm-receipt">
            <div className="confirm-receipt-icon muted">
              <XCircle size={26} />
            </div>
            <h1 style={{ fontSize: "1.3rem", marginBottom: 8 }}>
              Liên kết không hợp lệ
            </h1>
            <p className="secondary" style={{ fontSize: "0.9rem" }}>
              {loadError || "Không tìm thấy bưu kiện tương ứng."}
            </p>
          </div>
        </div>
      </main>
    );
  }

  const confirmed =
    data.status === "confirmed" || data.status === "partial";

  return (
    <main className="confirm-shell" style={{ paddingBottom: 40 }}>
      <div className="confirm-container">
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "0 2px",
          }}
        >
          <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <span
              className="brand-mark"
              style={{ width: 24, height: 24, borderRadius: 6 }}
            >
              <Package size={13} strokeWidth={1.8} />
            </span>
            <span style={{ fontSize: "0.86rem", color: "var(--text-secondary)" }}>
              Trạng thái bưu kiện
            </span>
          </div>
          <span className="mono muted" style={{ fontSize: "0.8rem" }}>
            {data.code}
          </span>
        </div>

        <section className="confirm-header-card">
          <div
            style={{
              display: "flex",
              alignItems: "flex-start",
              justifyContent: "space-between",
              gap: 10,
            }}
          >
            <h1
              style={{
                fontSize: "1.22rem",
                fontWeight: 400,
                lineHeight: 1.32,
                flex: 1,
                minWidth: 0,
              }}
            >
              {data.trackingOnly ? "Hành trình vận đơn" : data.title}
            </h1>
            <span style={{ flexShrink: 0 }}>
              <StatusBadge
                status={data.status}
                trackingOnly={data.trackingOnly}
                isOverdue={data.isOverdue}
                elapsedDays={data.elapsedDays}
              />
            </span>
          </div>

          <div className="confirm-meta-list">
            {!data.trackingOnly && data.senderDisplay && (
              <div className="confirm-meta-row">
                <span className="confirm-meta-label">Gửi từ</span>
                <span className="confirm-meta-value" style={{ fontWeight: 500 }}>
                  {data.senderDisplay}
                </span>
              </div>
            )}
            {!data.trackingOnly && data.recipientDept && (
              <div className="confirm-meta-row">
                <span className="confirm-meta-label">Người nhận</span>
                <span className="confirm-meta-value">{data.recipientDept}</span>
              </div>
            )}
            <div className="confirm-meta-row">
              <span className="confirm-meta-label">Ngày gửi</span>
              <span className="confirm-meta-value">
                {formatDateVN(data.sentAt || data.createdAt)}
              </span>
            </div>
            {data.trackingNumber && (
              <div className="confirm-meta-row">
                <span className="confirm-meta-label">Mã vận đơn</span>
                <span className="confirm-meta-value mono">
                  {data.trackingUrl ? (
                    <a
                      href={data.trackingUrl}
                      target="_blank"
                      rel="noreferrer"
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                        color: "var(--accent)",
                        textDecoration: "none",
                      }}
                    >
                      {data.trackingNumber}
                      <ExternalLink size={12} strokeWidth={1.8} />
                    </a>
                  ) : (
                    data.trackingNumber
                  )}
                </span>
              </div>
            )}
            {data.trackingOnly && (
              <div className="confirm-meta-row" style={{ flexWrap: "wrap" }}>
                <span className="confirm-meta-label">Bưu điện</span>
                <MilestoneBadge milestone={data.trackingMilestone} />
              </div>
            )}
            {!data.trackingOnly && data.isOverdue && (
              <div className="confirm-meta-row">
                <span className="confirm-meta-label">Quá hạn</span>
                <span
                  className="confirm-meta-value"
                  style={{ color: "var(--st-partial-fg)", fontWeight: 500 }}
                >
                  Đã gửi {data.elapsedDays} ngày (ngưỡng {data.overdueDays} ngày)
                </span>
              </div>
            )}
            {!data.trackingOnly && confirmed && data.confirmedAt && (
              <>
                <div className="confirm-meta-row">
                  <span className="confirm-meta-label">Xác nhận lúc</span>
                  <span className="confirm-meta-value">
                    {formatDateTimeVN(data.confirmedAt)}
                  </span>
                </div>
                <div className="confirm-meta-row">
                  <span className="confirm-meta-label">Người xác nhận</span>
                  <span className="confirm-meta-value">
                    {[data.confirmedByName, data.confirmedByDept]
                      .filter(Boolean)
                      .join(" — ") || "—"}
                  </span>
                </div>
              </>
            )}
          </div>
        </section>

        {!data.trackingOnly && (
          <section className="card" style={{ overflow: "hidden" }}>
            <div
              style={{
                padding: "12px 14px",
                borderBottom: "1px solid var(--border)",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 10,
              }}
            >
              <h2 style={{ fontSize: "0.96rem", fontWeight: 500 }}>
                Danh mục hồ sơ ({data.checkedCount}/{data.totalCount})
              </h2>
            </div>

            {data.items.map((item, idx) => (
              <div
                key={`${item.title}-${idx}`}
                className={`confirm-item-row${item.isChecked ? " checked" : ""}`}
              >
                <span
                  style={{
                    display: "inline-flex",
                    flexShrink: 0,
                    color: item.isChecked
                      ? "var(--st-confirmed-fg)"
                      : "var(--text-muted)",
                  }}
                >
                  {item.isChecked ? (
                    <CheckCircle2 size={18} strokeWidth={1.8} />
                  ) : (
                    <Circle size={18} strokeWidth={1.8} />
                  )}
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="confirm-item-title">{item.title}</div>
                  {item.quantity > 1 && (
                    <div className="confirm-item-qty">Số lượng: {item.quantity}</div>
                  )}
                </div>
              </div>
            ))}
          </section>
        )}

        <p
          className="secondary"
          style={{
            fontSize: "0.78rem",
            textAlign: "center",
            padding: "0 8px",
          }}
        >
          Trang chỉ xem trạng thái, không cần đăng nhập. Cập nhật tự động theo dữ
          liệu EMS Tracker.
        </p>
      </div>
    </main>
  );
}
