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

const EVENT_OPTIONS: Array<{ key: WebhookEventType; label: string; desc: string }> = [
  { key: "parcel.confirmed", label: "parcel.confirmed", desc: "Khi Đội HCTH xác nhận đã nhận đủ" },
  { key: "parcel.confirmed_partial", label: "parcel.confirmed_partial", desc: "Khi báo nhận thiếu / có vấn đề" },
  { key: "parcel.overdue", label: "parcel.overdue", desc: "Khi quá hạn N ngày chưa xác nhận" },
  { key: "parcel.shipped", label: "parcel.shipped", desc: "Khi nhập mã vận đơn EMS" },
  { key: "parcel.created", label: "parcel.created", desc: "Khi tạo bưu kiện mới" },
  { key: "parcel.cancelled", label: "parcel.cancelled", desc: "Khi hủy bưu kiện" },
];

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
      showToast("Vui lòng nhập Webhook URL trước khi gửi thử.", "error");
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
        showToast(`Gửi thử thành công (HTTP ${delivery.httpStatus})`, "success");
      } else {
        showToast(
          `Gửi thử thất bại: ${delivery.errorMessage || `HTTP ${delivery.httpStatus}`}`,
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
        `Đã rà soát ${data.checked} bưu kiện — phát hiện & gửi ${data.notified} cảnh báo mới.`,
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
        showToast(data.error || "Không thể gửi lại webhook", "error");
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
            Cấu hình Webhook n8n / Zalo Bot, quy tắc nhắc quá hạn và địa chỉ mặc định trên phiếu in.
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
          Webhook (n8n / Zalo)
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "general"}
          className={`tab-btn${tab === "general" ? " active" : ""}`}
          onClick={() => setTab("general")}
        >
          Chung & Địa chỉ mặc định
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
          Nhật ký Webhook ({deliveries.length})
        </button>
      </div>

      {tab === "webhook" && (
        <form onSubmit={saveSettings} className="detail-stack" style={{ maxWidth: 760 }}>
          <section className="card">
            <div className="card-header">
              <h2>Kết nối Webhook đến n8n</h2>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={testing}
                onClick={handleTestWebhook}
              >
                <Send size={14} />
                <span>{testing ? "Đang gửi…" : "Gửi thử Webhook"}</span>
              </button>
            </div>
            <div className="card-body detail-stack">
              <div className="field">
                <label className="field-label" htmlFor="st-wh-url">Webhook URL</label>
                <input
                  id="st-wh-url"
                  type="url"
                  className="input mono"
                  placeholder="https://n8n.cnsvn.com/webhook/ems-tracker"
                  value={form.webhookUrl}
                  onChange={(e) => setForm((p) => ({ ...p, webhookUrl: e.target.value }))}
                />
                <span className="field-hint">
                  Mỗi yêu cầu gửi dạng <span className="mono">POST application/json</span> kèm trường <span className="mono">summary_text</span> sẵn sàng gửi thẳng qua Zalo Bot.
                </span>
              </div>

              <div className="field">
                <label className="field-label" htmlFor="st-wh-secret">
                  Webhook Secret (tùy chọn, khuyên dùng)
                </label>
                <input
                  id="st-wh-secret"
                  type="text"
                  className="input mono"
                  placeholder="chuoi-bi-mat-de-xac-thuc"
                  value={form.webhookSecret}
                  onChange={(e) => setForm((p) => ({ ...p, webhookSecret: e.target.value }))}
                />
                <span className="field-hint">
                  Hệ thống gửi cả header <span className="mono">X-Webhook-Secret</span> và chữ ký HMAC <span className="mono">X-Webhook-Signature</span>.
                </span>
              </div>

              <div className="field">
                <span className="field-label">Các sự kiện kích hoạt Webhook</span>
                <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 4 }}>
                  {EVENT_OPTIONS.map((ev) => (
                    <label key={ev.key} className="checkbox-row">
                      <input
                        type="checkbox"
                        checked={form.webhookEvents.includes(ev.key)}
                        onChange={() => toggleEvent(ev.key)}
                      />
                      <span>
                        <span className="mono" style={{ color: "var(--text)" }}>{ev.label}</span>
                        <span className="muted"> — {ev.desc}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            </div>
          </section>

          <section className="card">
            <div className="card-header">
              <h2>Quy tắc nhắc quá hạn</h2>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={checkingOverdue}
                onClick={handleCheckOverdue}
              >
                <BellRing size={14} />
                <span>{checkingOverdue ? "Đang kiểm tra…" : "Kiểm tra quá hạn ngay"}</span>
              </button>
            </div>
            <div className="card-body detail-stack">
              <div className="form-grid">
                <div className="field">
                  <label className="field-label" htmlFor="st-od-days">
                    Số ngày mặc định cảnh báo quá hạn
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
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={form.overdueBusinessDaysOnly}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, overdueBusinessDaysOnly: e.target.checked }))
                  }
                />
                <span>Chỉ tính ngày làm việc (Thứ 2 – Thứ 6, bỏ qua cuối tuần)</span>
              </label>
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
        <form onSubmit={saveSettings} className="detail-stack" style={{ maxWidth: 760 }}>
          <section className="card">
            <div className="card-header">
              <h2>Tên miền & Đường dẫn mã QR</h2>
            </div>
            <div className="card-body">
              <div className="field">
                <label className="field-label" htmlFor="st-app-url">
                  Địa chỉ truy cập công khai (App URL)
                </label>
                <input
                  id="st-app-url"
                  type="url"
                  className="input mono"
                  placeholder="https://ems.cnsvn.com"
                  value={form.appUrl}
                  onChange={(e) => setForm((p) => ({ ...p, appUrl: e.target.value }))}
                />
                <span className="field-hint">
                  Dùng để tạo đường dẫn bên trong mã QR và link chi tiết gửi qua Webhook. Nếu để trống sẽ tự lấy theo domain truy cập hiện tại.
                </span>
              </div>
            </div>
          </section>

          <section className="card">
            <div className="card-header">
              <h2>Địa chỉ mặc định (In nhãn phong bì)</h2>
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
              {saving ? "Đang lưu…" : "Lưu địa chỉ mặc định"}
            </button>
          </div>
        </form>
      )}

      {tab === "logs" && (
        <section className="card">
          <div className="card-header">
            <h2>Lịch sử gửi Webhook gần đây</h2>
            <button type="button" className="btn btn-secondary btn-sm" onClick={refreshDeliveries}>
              <RefreshCw size={14} />
              <span>Làm mới</span>
            </button>
          </div>
          {deliveries.length === 0 ? (
            <div className="empty-state">Chưa có lượt gửi Webhook nào.</div>
          ) : (
            <div className="table-wrap" style={{ display: "block" }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Thời gian</th>
                    <th>Sự kiện</th>
                    <th>Trạng thái</th>
                    <th>HTTP / Tốc độ</th>
                    <th>Đích</th>
                    <th style={{ textAlign: "right" }}>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {deliveries.map((d) => (
                    <tr key={d.id}>
                      <td className="muted" style={{ whiteSpace: "nowrap" }}>
                        {formatDateTimeVN(d.createdAt)}
                      </td>
                      <td>
                        <span className="mono">{d.eventType}</span>
                      </td>
                      <td>
                        {d.status === "success" ? (
                          <span className="badge badge-confirmed">
                            <CheckCircle2 size={12} /> Thành công
                          </span>
                        ) : (
                          <span className="badge badge-partial">
                            <XCircle size={12} /> Lỗi
                          </span>
                        )}
                      </td>
                      <td className="mono muted">
                        {d.httpStatus ?? "ERR"} · {d.durationMs}ms
                      </td>
                      <td className="secondary" style={{ maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {d.targetUrl}
                      </td>
                      <td>
                        <div className="row-actions">
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => setInspectDelivery(d)}
                          >
                            <Eye size={14} />
                            <span>Payload</span>
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            disabled={retryingId === d.id}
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
                <h3 className="mono">{inspectDelivery.eventType}</h3>
                <div className="field-hint">
                  {formatDateTimeVN(inspectDelivery.createdAt)} · HTTP {inspectDelivery.httpStatus ?? "ERR"}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-icon-sm"
                onClick={() => setInspectDelivery(null)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              <div className="field">
                <span className="field-label">JSON Payload</span>
                <pre className="code-block">
                  {(() => {
                    try {
                      return JSON.stringify(JSON.parse(inspectDelivery.payloadJson), null, 2);
                    } catch {
                      return inspectDelivery.payloadJson;
                    }
                  })()}
                </pre>
              </div>
              {(inspectDelivery.errorMessage || inspectDelivery.responseBody) && (
                <div className="field">
                  <span className="field-label">Phản hồi từ máy chủ đích</span>
                  <pre className="code-block">
                    {inspectDelivery.errorMessage ? `${inspectDelivery.errorMessage}\n` : ""}
                    {inspectDelivery.responseBody}
                  </pre>
                </div>
              )}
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
