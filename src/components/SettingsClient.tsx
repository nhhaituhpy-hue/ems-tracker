"use client";

import React, { useState } from "react";
import {
  BellRing,
  CheckCircle2,
  Eye,
  RefreshCw,
  Send,
  X,
  XCircle,
} from "lucide-react";
import { formatDateTimeVN } from "@/lib/format";
import type {
  AppSettingsDTO,
  WebhookDeliveryDTO,
  WebhookEventType,
} from "@/lib/types";
import { useToast } from "./ToastProvider";

const EVENT_OPTIONS: Array<{
  key: WebhookEventType;
  title: string;
  desc: string;
}> = [
  {
    key: "parcel.confirmed",
    title: "Khi đã nhận đủ hồ sơ",
    desc: "Báo ngay khi Đội Hành chính xác nhận đã nhận đủ.",
  },
  {
    key: "parcel.confirmed_partial",
    title: "Khi báo nhận thiếu hoặc có vấn đề",
    desc: "Cảnh báo kèm danh sách mục thiếu để kịp thời bổ sung.",
  },
  {
    key: "parcel.delivered",
    title: "Khi bưu điện báo giao thành công",
    desc: "Báo một lần cho mỗi vận đơn. Không thay cho xác nhận hồ sơ qua QR.",
  },
  {
    key: "parcel.overdue",
    title: "Nhắc khi quá hạn chưa có xác nhận",
    desc: "Tự động nhắc nếu quá số ngày quy định chưa thấy phản hồi.",
  },
  {
    key: "parcel.shipped",
    title: "Khi nhập mã vận đơn EMS",
    desc: "Báo tin khi bưu kiện đã được gửi đi.",
  },
  {
    key: "parcel.created",
    title: "Khi tạo bưu kiện mới",
    desc: "Thông báo mỗi khi có hồ sơ mới được tạo.",
  },
  {
    key: "parcel.cancelled",
    title: "Khi hủy bưu kiện",
    desc: "Thông báo khi một bưu kiện bị hủy bỏ.",
  },
];

const EVENT_LABELS: Record<string, string> = {
  "parcel.confirmed": "Đã nhận đủ hồ sơ",
  "parcel.confirmed_partial": "Báo nhận thiếu",
  "parcel.delivered": "Bưu điện đã giao",
  "parcel.overdue": "Nhắc quá hạn",
  "parcel.shipped": "Đã nhập vận đơn",
  "parcel.created": "Tạo bưu kiện mới",
  "parcel.cancelled": "Hủy bưu kiện",
  "webhook.test": "Tin nhắn thử",
};

function extractSummaryText(payloadJson: string): string {
  try {
    const parsed = JSON.parse(payloadJson);
    if (typeof parsed?.summary_text === "string" && parsed.summary_text.trim()) {
      return parsed.summary_text.trim();
    }
  } catch {
    // ignore invalid JSON
  }
  return "";
}

export function SettingsClient({
  initialSettings,
  initialDeliveries,
}: {
  initialSettings: AppSettingsDTO;
  initialDeliveries: WebhookDeliveryDTO[];
}) {
  const { showToast } = useToast();
  const [tab, setTab] = useState<"webhook" | "general" | "logs">("webhook");
  const [form, setForm] = useState<AppSettingsDTO>(initialSettings);
  const [deliveries, setDeliveries] = useState<WebhookDeliveryDTO[]>(initialDeliveries);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [checkingOverdue, setCheckingOverdue] = useState(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [inspectDelivery, setInspectDelivery] = useState<WebhookDeliveryDTO | null>(null);

  function toggleEvent(ev: WebhookEventType) {
    setForm((prev) => {
      const exists = prev.webhookEvents.includes(ev);
      return {
        ...prev,
        webhookEvents: exists
          ? prev.webhookEvents.filter((x) => x !== ev)
          : [...prev.webhookEvents, ev],
      };
    });
  }

  async function saveSettings(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || "Không thể lưu cài đặt", "error");
        return;
      }
      setForm(data.settings);
      showToast("Đã lưu cài đặt hệ thống", "success");
    } finally {
      setSaving(false);
    }
  }

  async function refreshDeliveries() {
    const res = await fetch("/api/webhooks/deliveries?limit=50");
    if (res.ok) {
      const data = await res.json();
      setDeliveries(data.deliveries);
    }
  }

  async function handleTestWebhook() {
    if (!form.webhookUrl.trim()) {
      showToast("Vui lòng nhập đường dẫn nhận thông báo trước khi gửi thử.", "error");
      return;
    }
    setTesting(true);
    try {
      const res = await fetch("/api/webhooks/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          webhookUrl: form.webhookUrl,
          webhookSecret: form.webhookSecret,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || "Gửi thử thất bại", "error");
        return;
      }
      const delivery: WebhookDeliveryDTO = data.delivery;
      setDeliveries((prev) => [delivery, ...prev]);
      if (delivery.status === "success") {
        showToast("Đã gửi tin nhắn thử thành công", "success");
      } else {
        showToast(
          `Gửi thử thất bại (${delivery.errorMessage || `mã ${delivery.httpStatus}`})`,
          "error"
        );
      }
    } finally {
      setTesting(false);
    }
  }

  async function handleCheckOverdue() {
    setCheckingOverdue(true);
    try {
      const res = await fetch("/api/cron/check-overdue", { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || "Không thể kiểm tra quá hạn", "error");
        return;
      }
      showToast(
        `Đã rà soát ${data.checked} bưu kiện — gửi ${data.notified} nhắc nhở mới.${data.failed ? ` ${data.failed} lần gửi lỗi, đã xếp hàng thử lại.` : ""}`,
        data.notified > 0 ? "success" : "info"
      );
      refreshDeliveries();
    } finally {
      setCheckingOverdue(false);
    }
  }

  async function handleRetry(deliveryId: string) {
    setRetryingId(deliveryId);
    try {
      const res = await fetch(`/api/webhooks/deliveries/${deliveryId}/retry`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || "Không thể gửi lại thông báo", "error");
        return;
      }
      setDeliveries((prev) => [data.delivery, ...prev]);
      showToast(
        data.delivery.status === "success"
          ? "Đã gửi lại thành công"
          : `Gửi lại thất bại: ${data.delivery.errorMessage}`,
        data.delivery.status === "success" ? "success" : "error"
      );
    } finally {
      setRetryingId(null);
    }
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Cài đặt hệ thống</h1>
          <p className="page-subtitle">
            Thiết lập thông báo tự động về nhóm Zalo, nhắc quá hạn và thông tin mặc định trên phiếu in.
          </p>
        </div>
      </div>

      <div className="tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "webhook"}
          className={`tab-btn${tab === "webhook" ? " active" : ""}`}
          onClick={() => setTab("webhook")}
        >
          Thông báo Zalo
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "general"}
          className={`tab-btn${tab === "general" ? " active" : ""}`}
          onClick={() => setTab("general")}
        >
          Chung & Phiếu in
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "logs"}
          className={`tab-btn${tab === "logs" ? " active" : ""}`}
          onClick={() => {
            setTab("logs");
            refreshDeliveries();
          }}
        >
          Lịch sử gửi ({deliveries.length})
        </button>
      </div>

      {tab === "webhook" && (
        <form onSubmit={saveSettings} className="detail-stack" style={{ maxWidth: 740 }}>
          <section className="card">
            <div className="card-header">
              <h2>Kết nối nhóm Zalo</h2>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={testing}
                onClick={handleTestWebhook}
              >
                <Send size={14} />
                <span>{testing ? "Đang gửi…" : "Gửi tin nhắn thử"}</span>
              </button>
            </div>
            <div className="card-body detail-stack">
              <div className="field">
                <label className="field-label" htmlFor="st-wh-url">
                  Đường dẫn nhận thông báo (từ n8n)
                </label>
                <input
                  id="st-wh-url"
                  type="url"
                  className="input"
                  placeholder="https://n8n.cnsvn.com/webhook/ems-tracker"
                  value={form.webhookUrl}
                  onChange={(e) => setForm((p) => ({ ...p, webhookUrl: e.target.value }))}
                />
                <span className="field-hint">
                  Dán đường dẫn nhận tin từ n8n để tự động gửi thông báo về nhóm Zalo.
                </span>
              </div>

              <div className="field">
                <label className="field-label" htmlFor="st-wh-secret">
                  Mã bảo mật kết nối (không bắt buộc)
                </label>
                <input
                  id="st-wh-secret"
                  type="text"
                  className="input"
                  placeholder="Nhập chuỗi bí mật trùng với n8n"
                  value={form.webhookSecret}
                  onChange={(e) => setForm((p) => ({ ...p, webhookSecret: e.target.value }))}
                />
                <span className="field-hint">
                  Giúp xác thực thông báo đúng do hệ thống này gửi.
                </span>
              </div>

              <div className="field">
                <span className="field-label">Tự động báo về nhóm Zalo khi</span>
                <div className="setting-toggle-list">
                  {EVENT_OPTIONS.map((ev) => {
                    const checked = form.webhookEvents.includes(ev.key);
                    return (
                      <label key={ev.key} className="setting-toggle-row">
                        <div className="setting-toggle-text">
                          <span className="setting-toggle-title">{ev.title}</span>
                          <span className="setting-toggle-desc">{ev.desc}</span>
                        </div>
                        <span className="toggle-switch">
                          <input
                            type="checkbox"
                            className="toggle-input"
                            checked={checked}
                            onChange={() => toggleEvent(ev.key)}
                          />
                          <span className="toggle-track" aria-hidden="true" />
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
          </section>

          <section className="card">
            <div className="card-header">
              <h2>Nhắc quá hạn tự động</h2>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={checkingOverdue}
                onClick={handleCheckOverdue}
              >
                <BellRing size={14} />
                <span>{checkingOverdue ? "Đang kiểm tra…" : "Kiểm tra ngay"}</span>
              </button>
            </div>
            <div className="card-body detail-stack">
              <div className="form-grid">
                <div className="field">
                  <label className="field-label" htmlFor="st-od-days">
                    Nhắc sau bao nhiêu ngày chưa xác nhận
                  </label>
                  <input
                    id="st-od-days"
                    type="number"
                    min={1}
                    max={90}
                    className="input"
                    value={form.defaultOverdueDays}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        defaultOverdueDays: Math.max(1, Number(e.target.value) || 3),
                      }))
                    }
                  />
                </div>
              </div>

              <div className="setting-toggle-list">
                <label className="setting-toggle-row">
                  <div className="setting-toggle-text">
                    <span className="setting-toggle-title">
                      Chỉ tính ngày làm việc (Thứ 2 – Thứ 6)
                    </span>
                    <span className="setting-toggle-desc">
                      Không tính Thứ 7 và Chủ nhật khi đếm ngày quá hạn.
                    </span>
                  </div>
                  <span className="toggle-switch">
                    <input
                      type="checkbox"
                      className="toggle-input"
                      checked={form.overdueBusinessDaysOnly}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          overdueBusinessDaysOnly: e.target.checked,
                        }))
                      }
                    />
                    <span className="toggle-track" aria-hidden="true" />
                  </span>
                </label>
              </div>
            </div>
          </section>

          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? "Đang lưu…" : "Lưu cài đặt"}
            </button>
          </div>
        </form>
      )}

      {tab === "general" && (
        <form onSubmit={saveSettings} className="detail-stack" style={{ maxWidth: 740 }}>
          <section className="card">
            <div className="card-header">
              <h2>Địa chỉ trang web (dùng cho mã QR)</h2>
            </div>
            <div className="card-body">
              <div className="field">
                <label className="field-label" htmlFor="st-app-url">
                  Đường dẫn truy cập
                </label>
                <input
                  id="st-app-url"
                  type="url"
                  className="input"
                  placeholder="https://ems.cnsvn.com"
                  value={form.appUrl}
                  onChange={(e) => setForm((p) => ({ ...p, appUrl: e.target.value }))}
                />
                <span className="field-hint">Để trống sẽ tự dùng địa chỉ hiện tại.</span>
              </div>
            </div>
          </section>

          <section className="card">
            <div className="card-header">
              <h2>Thông tin mặc định trên phiếu in</h2>
            </div>
            <div className="card-body form-grid">
              <div className="field">
                <label className="field-label" htmlFor="st-sn">Tên người gửi mặc định</label>
                <input
                  id="st-sn"
                  className="input"
                  placeholder="VD: Nguyễn Hoàng Hải"
                  value={form.defaultSenderName}
                  onChange={(e) => setForm((p) => ({ ...p, defaultSenderName: e.target.value }))}
                />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="st-su">Đơn vị gửi mặc định</label>
                <input
                  id="st-su"
                  className="input"
                  placeholder="VD: Đài Tuy Hòa"
                  value={form.defaultSenderUnit}
                  onChange={(e) => setForm((p) => ({ ...p, defaultSenderUnit: e.target.value }))}
                />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="st-sp">SĐT người gửi</label>
                <input
                  id="st-sp"
                  className="input"
                  value={form.defaultSenderPhone}
                  onChange={(e) => setForm((p) => ({ ...p, defaultSenderPhone: e.target.value }))}
                />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="st-sa">Địa chỉ người gửi</label>
                <input
                  id="st-sa"
                  className="input"
                  value={form.defaultSenderAddress}
                  onChange={(e) => setForm((p) => ({ ...p, defaultSenderAddress: e.target.value }))}
                />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="st-rd">Đơn vị nhận mặc định</label>
                <input
                  id="st-rd"
                  className="input"
                  value={form.defaultRecipientDept}
                  onChange={(e) => setForm((p) => ({ ...p, defaultRecipientDept: e.target.value }))}
                />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="st-rp">SĐT nơi nhận</label>
                <input
                  id="st-rp"
                  className="input"
                  value={form.defaultRecipientPhone}
                  onChange={(e) => setForm((p) => ({ ...p, defaultRecipientPhone: e.target.value }))}
                />
              </div>
              <div className="field col-span-2">
                <label className="field-label" htmlFor="st-ra">Địa chỉ nơi nhận</label>
                <input
                  id="st-ra"
                  className="input"
                  value={form.defaultRecipientAddress}
                  onChange={(e) => setForm((p) => ({ ...p, defaultRecipientAddress: e.target.value }))}
                />
              </div>
            </div>
          </section>

          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? "Đang lưu…" : "Lưu cài đặt"}
            </button>
          </div>
        </form>
      )}

      {tab === "logs" && (
        <section className="card">
          <div className="card-header">
            <h2>Lịch sử gửi thông báo gần đây</h2>
            <button type="button" className="btn btn-secondary btn-sm" onClick={refreshDeliveries}>
              <RefreshCw size={14} />
              <span>Làm mới</span>
            </button>
          </div>
          {deliveries.length === 0 ? (
            <div className="empty-state">Chưa có lượt gửi thông báo nào.</div>
          ) : (
            <div className="table-wrap" style={{ display: "block" }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Thời gian</th>
                    <th>Loại thông báo</th>
                    <th>Trạng thái</th>
                    <th>Phản hồi</th>
                    <th style={{ textAlign: "right" }}>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {deliveries.map((d) => (
                    <tr key={d.id}>
                      <td className="muted" style={{ whiteSpace: "nowrap" }}>
                        {formatDateTimeVN(d.createdAt)}
                      </td>
                      <td>{EVENT_LABELS[d.eventType] || d.eventType}</td>
                      <td>
                        {d.status === "success" ? (
                          <span className="badge badge-confirmed">
                            <CheckCircle2 size={12} /> Thành công
                          </span>
                        ) : (
                          <span className="badge badge-partial">
                            <XCircle size={12} /> Chưa gửi được
                          </span>
                        )}
                      </td>
                      <td className="muted" style={{ whiteSpace: "nowrap" }}>
                        {d.httpStatus ?? "Lỗi kết nối"} · {d.durationMs}ms
                      </td>
                      <td>
                        <div className="row-actions">
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => setInspectDelivery(d)}
                          >
                            <Eye size={14} />
                            <span>Chi tiết</span>
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            disabled={d.status === "success" || retryingId === d.id}
                            onClick={() => handleRetry(d.id)}
                          >
                            <RefreshCw size={14} className={retryingId === d.id ? "spin" : ""} />
                            <span>Gửi lại</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {inspectDelivery && (
        <div
          className="modal-overlay"
          role="dialog"
          aria-modal="true"
          onClick={() => setInspectDelivery(null)}
        >
          <div className="modal-card wide" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3>{EVENT_LABELS[inspectDelivery.eventType] || inspectDelivery.eventType}</h3>
                <div className="field-hint">
                  {formatDateTimeVN(inspectDelivery.createdAt)}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-icon-sm"
                aria-label="Đóng"
                onClick={() => setInspectDelivery(null)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              {extractSummaryText(inspectDelivery.payloadJson) && (
                <div className="field">
                  <span className="field-label">Nội dung tin nhắn</span>
                  <div
                    style={{
                      padding: "12px 14px",
                      borderRadius: "var(--radius-sm)",
                      border: "1px solid var(--border)",
                      background: "var(--surface-hover)",
                      whiteSpace: "pre-line",
                      fontSize: "0.9rem",
                      lineHeight: 1.55,
                    }}
                  >
                    {extractSummaryText(inspectDelivery.payloadJson)}
                  </div>
                </div>
              )}

              {inspectDelivery.errorMessage && (
                <div className="alert alert-error">
                  <span>{inspectDelivery.errorMessage}</span>
                </div>
              )}

              <details className="tech-details">
                <summary>Xem dữ liệu kỹ thuật</summary>
                <pre className="code-block" style={{ marginTop: 8 }}>
                  {(() => {
                    try {
                      return JSON.stringify(JSON.parse(inspectDelivery.payloadJson), null, 2);
                    } catch {
                      return inspectDelivery.payloadJson;
                    }
                  })()}
                </pre>
                {inspectDelivery.responseBody && (
                  <pre className="code-block" style={{ marginTop: 8 }}>
                    {inspectDelivery.responseBody}
                  </pre>
                )}
              </details>
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setInspectDelivery(null)}
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
