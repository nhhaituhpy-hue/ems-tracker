"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCheck,
  CheckCircle2,
  ImagePlus,
  Package,
  XCircle,
} from "lucide-react";
import { compressImageFile } from "@/lib/client-image";
import { formatDateTimeVN, formatDateVN } from "@/lib/format";
import type { PublicConfirmResponse } from "@/lib/types";
import { ThumbnailStrip } from "./ThumbnailStrip";

const STORAGE_NAME_KEY = "ems_tracker_last_confirmer_name";
const STORAGE_DEPT_KEY = "ems_tracker_last_confirmer_dept";

interface ProofPreview {
  localId: string;
  file: File;
  previewUrl: string;
}

export function PublicConfirmClient({ token }: { token: string }) {
  const [data, setData] = useState<PublicConfirmResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());
  const [confirmedByName, setConfirmedByName] = useState("");
  const [confirmedByDept, setConfirmedByDept] = useState("");
  const [note, setNote] = useState("");
  const [proofImages, setProofImages] = useState<ProofPreview[]>([]);
  const [submitError, setSubmitError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const proofInputRef = useRef<HTMLInputElement>(null);
  const urlsRef = useRef<string[]>([]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      let savedName = "";
      let savedDept = "";
      try {
        savedName = localStorage.getItem(STORAGE_NAME_KEY) || "";
        savedDept = localStorage.getItem(STORAGE_DEPT_KEY) || "";
      } catch {
        // ignore storage errors in restricted webviews
      }

      try {
        const res = await fetch(`/api/public/confirm/${encodeURIComponent(token)}`, {
          cache: "no-store",
        });
        const json = await res.json();
        if (!res.ok) {
          if (!cancelled) setLoadError(json.error || "Mã QR không hợp lệ hoặc đã hết hạn.");
          return;
        }
        if (!cancelled) {
          if (savedName) setConfirmedByName(savedName);
          if (savedDept) {
            setConfirmedByDept(savedDept);
          } else if (json.state === "active") {
            setConfirmedByDept(json.parcel.recipientDept || "Đội Hành chính Tổng hợp");
          }
          setData(json as PublicConfirmResponse);
        }
      } catch {
        if (!cancelled) {
          setLoadError("Không thể kết nối máy chủ. Vui lòng kiểm tra mạng và thử lại.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();

    const urls = urlsRef.current;
    return () => {
      cancelled = true;
      for (const u of urls) URL.revokeObjectURL(u);
    };
  }, [token]);

  async function handleAddProofFiles(files: FileList) {
    const arr = Array.from(files).filter((f) => f.type.startsWith("image/"));
    const next: ProofPreview[] = [];
    for (const f of arr.slice(0, Math.max(0, 3 - proofImages.length))) {
      const compressed = await compressImageFile(f);
      const previewUrl = URL.createObjectURL(compressed);
      urlsRef.current.push(previewUrl);
      next.push({
        localId: Math.random().toString(36).slice(2, 9),
        file: compressed,
        previewUrl,
      });
    }
    if (next.length > 0) {
      setProofImages((prev) => [...prev, ...next].slice(0, 3));
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!data || data.state !== "active") return;

    setSubmitError("");
    const totalCount = data.items.length;
    const isComplete = checkedIds.size === totalCount;

    if (!confirmedByName.trim()) {
      setSubmitError("Vui lòng nhập họ tên người nhận hồ sơ.");
      return;
    }
    if (!isComplete && !note.trim()) {
      setSubmitError(
        "Bạn chưa tick đủ tất cả đầu mục. Vui lòng ghi rõ tài liệu còn thiếu hoặc hư hỏng."
      );
      return;
    }

    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append("confirmedByName", confirmedByName.trim());
      fd.append("confirmedByDept", confirmedByDept.trim());
      fd.append("checkedItemIds", JSON.stringify(Array.from(checkedIds)));
      fd.append("note", note.trim());
      for (const p of proofImages) {
        fd.append("proofImages", p.file, p.file.name);
      }

      const res = await fetch(`/api/public/confirm/${encodeURIComponent(token)}`, {
        method: "POST",
        body: fd,
      });
      const json = await res.json();
      if (!res.ok) {
        setSubmitError(json.error || "Không thể gửi xác nhận. Vui lòng thử lại.");
        if (res.status === 409) {
          // Re-fetch to show consumed state cleanly
          const checkRes = await fetch(
            `/api/public/confirm/${encodeURIComponent(token)}`,
            { cache: "no-store" }
          );
          if (checkRes.ok) {
            setData(await checkRes.json());
          }
        }
        return;
      }

      try {
        localStorage.setItem(STORAGE_NAME_KEY, confirmedByName.trim());
        if (confirmedByDept.trim()) {
          localStorage.setItem(STORAGE_DEPT_KEY, confirmedByDept.trim());
        }
      } catch {
        // ignore storage errors
      }

      setData(json as PublicConfirmResponse);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch {
      setSubmitError("Lỗi kết nối mạng khi gửi xác nhận. Vui lòng thử lại.");
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <main className="confirm-shell">
        <div className="confirm-container">
          <div className="confirm-receipt">
            <p className="muted">Đang tải thông tin bưu kiện…</p>
          </div>
        </div>
      </main>
    );
  }

  if (loadError || !data) {
    return (
      <main className="confirm-shell">
        <div className="confirm-container">
          <div className="confirm-receipt">
            <div className="confirm-receipt-icon muted">
              <XCircle size={26} />
            </div>
            <h1 style={{ fontSize: "1.3rem", marginBottom: 8 }}>Mã QR không hợp lệ</h1>
            <p className="secondary" style={{ fontSize: "0.9rem" }}>
              {loadError || "Không tìm thấy bưu kiện tương ứng với mã QR này."}
            </p>
          </div>
        </div>
      </main>
    );
  }

  if (data.state === "cancelled") {
    return (
      <main className="confirm-shell">
        <div className="confirm-container">
          <div className="confirm-receipt">
            <div className="confirm-receipt-icon muted">
              <XCircle size={26} />
            </div>
            <h1 style={{ fontSize: "1.3rem", marginBottom: 8 }}>Bưu kiện đã bị hủy</h1>
            <p className="secondary" style={{ fontSize: "0.9rem" }}>
              Hồ sơ <span className="mono">{data.code}</span> đã được người gửi hủy bỏ. Bạn không cần xác nhận mã này nữa.
            </p>
          </div>
        </div>
      </main>
    );
  }

  if (data.state === "already_confirmed") {
    const isFull = data.status === "confirmed";
    return (
      <main className="confirm-shell">
        <div className="confirm-container">
          <div className="confirm-receipt">
            <div className={`confirm-receipt-icon ${isFull ? "ok" : "warn"}`}>
              {isFull ? <CheckCircle2 size={28} /> : <AlertTriangle size={28} />}
            </div>
            <h1 style={{ fontSize: "1.32rem", marginBottom: 6 }}>
              {isFull ? "Đã xác nhận nhận đủ" : "Đã ghi nhận nhận thiếu"}
            </h1>
            <p className="secondary" style={{ fontSize: "0.9rem", marginBottom: 18 }}>
              Cảm ơn bạn! Mã QR của hồ sơ <span className="mono">{data.code}</span> đã hoàn tất xác nhận và đã được khóa bảo mật.
            </p>

            <div
              style={{
                borderTop: "1px solid var(--border)",
                paddingTop: 14,
                display: "flex",
                flexDirection: "column",
                gap: 8,
                fontSize: "0.88rem",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
                <span className="muted">Người xác nhận</span>
                <span style={{ fontWeight: 500 }}>{data.confirmedByName}</span>
              </div>
              {data.confirmedByDept && (
                <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
                  <span className="muted">Đơn vị</span>
                  <span>{data.confirmedByDept}</span>
                </div>
              )}
              <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
                <span className="muted">Thời gian</span>
                <span>{formatDateTimeVN(data.confirmedAt)}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
                <span className="muted">Phương thức</span>
                <span>{data.confirmMethod === "qr" ? "Quét mã QR" : "Xác nhận thủ công"}</span>
              </div>
            </div>
          </div>
          <p className="field-hint" style={{ textAlign: "center" }}>
            EMS Tracker · Toàn bộ danh mục và ảnh tài liệu đã được ẩn sau khi xác nhận.
          </p>
        </div>
      </main>
    );
  }

  // Active QR confirmation form
  const totalCount = data.items.length;
  const checkedCount = checkedIds.size;
  const isAllChecked = totalCount > 0 && checkedCount === totalCount;
  const isPartial = checkedCount < totalCount;

  function toggleItem(itemId: string) {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) next.delete(itemId);
      else next.add(itemId);
      return next;
    });
  }

  function handleToggleAll() {
    if (isAllChecked) {
      setCheckedIds(new Set());
    } else {
      setCheckedIds(new Set(data!.state === "active" ? data!.items.map((i) => i.id) : []));
    }
  }

  return (
    <main className="confirm-shell">
      <form className="confirm-container" onSubmit={handleSubmit}>
        {/* Minimal brand header */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "0 2px",
          }}
        >
          <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <span className="brand-mark" style={{ width: 24, height: 24, borderRadius: 6 }}>
              <Package size={13} strokeWidth={1.8} />
            </span>
            <span style={{ fontSize: "0.86rem", color: "var(--text-secondary)" }}>
              Xác nhận nhận hồ sơ
            </span>
          </div>
          <span className="mono muted" style={{ fontSize: "0.8rem" }}>
            {data.parcel.code}
          </span>
        </div>

        {/* Parcel header card */}
        <section className="confirm-header-card">
          <h1 style={{ fontSize: "1.22rem", fontWeight: 400, marginBottom: 6 }}>
            {data.parcel.title}
          </h1>
          <div className="field-hint" style={{ lineHeight: 1.5 }}>
            {data.parcel.senderName && <>Gửi từ: <strong>{data.parcel.senderName}</strong> · </>}
            {data.parcel.sentAt
              ? `Ngày gửi: ${formatDateVN(data.parcel.sentAt)}`
              : `Ngày tạo: ${formatDateVN(data.parcel.createdAt)}`}
            {data.parcel.trackingNumber && (
              <>
                {" "}
                · VĐ: <span className="mono">{data.parcel.trackingNumber}</span>
              </>
            )}
          </div>

          {data.parcel.notes && (
            <div
              style={{
                marginTop: 10,
                padding: "8px 10px",
                background: "var(--surface-muted)",
                borderRadius: 8,
                fontSize: "0.84rem",
                color: "var(--text-secondary)",
              }}
            >
              {data.parcel.notes}
            </div>
          )}

          {data.overviewAttachments.length > 0 && (
            <div style={{ marginTop: 12 }}>
              <div className="field-hint" style={{ marginBottom: 6 }}>
                Ảnh tổng thể (chạm để phóng to):
              </div>
              <ThumbnailStrip
                size="md"
                items={data.overviewAttachments.map((a, i) => ({
                  id: a.id,
                  url: a.url,
                  label: `Ảnh tổng thể ${i + 1}`,
                }))}
              />
            </div>
          )}
        </section>

        {/* Compact checklist card */}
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
            <div>
              <h2 style={{ fontSize: "0.96rem", fontWeight: 500 }}>
                Kiểm đếm ({checkedCount}/{totalCount})
              </h2>
              <p className="field-hint">Chạm vào ảnh nhỏ nếu cần xem phóng to.</p>
            </div>
            <button
              type="button"
              className={`btn btn-sm ${isAllChecked ? "btn-secondary" : "btn-accent"}`}
              onClick={handleToggleAll}
            >
              <CheckCheck size={14} />
              <span>{isAllChecked ? "Bỏ chọn" : "Nhận đủ hết"}</span>
            </button>
          </div>

          <div>
            {data.items.map((item) => {
              const checked = checkedIds.has(item.id);
              return (
                <div
                  key={item.id}
                  className={`confirm-item-row${checked ? " checked" : ""}`}
                >
                  <label className="confirm-check-area">
                    <input
                      type="checkbox"
                      className="confirm-checkbox"
                      checked={checked}
                      onChange={() => toggleItem(item.id)}
                    />
                    <div style={{ minWidth: 0 }}>
                      <div className="confirm-item-title">{item.title}</div>
                      <div className="confirm-item-qty">
                        SL: {item.quantity}
                        {item.note ? ` · ${item.note}` : ""}
                      </div>
                    </div>
                  </label>

                  {item.attachments.length > 0 && (
                    <div style={{ flexShrink: 0 }}>
                      <ThumbnailStrip
                        size="sm"
                        items={item.attachments.map((a) => ({
                          id: a.id,
                          url: a.url,
                          label: item.title,
                        }))}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Live completeness status banner */}
        {isAllChecked ? (
          <div className="confirm-banner ok">
            <CheckCircle2 size={18} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>
              Đã đánh dấu đủ <strong>{totalCount}/{totalCount}</strong> đầu mục tài liệu.
            </span>
          </div>
        ) : checkedCount > 0 ? (
          <div className="confirm-banner warn">
            <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>
              Đang chọn <strong>{checkedCount}/{totalCount}</strong> mục — hệ thống sẽ ghi nhận trạng thái <strong>Nhận thiếu</strong>. Vui lòng nhập ghi chú bên dưới.
            </span>
          </div>
        ) : (
          <div className="confirm-banner info">
            <AlertCircle size={18} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>
              Tick từng đầu mục đã nhận hoặc nhấn <strong>Nhận đủ hết</strong> để chọn nhanh.
            </span>
          </div>
        )}

        {/* Partial note & optional proof photo */}
        {isPartial && (
          <section className="card card-pad detail-stack" style={{ gap: 12 }}>
            <div className="field">
              <label className="field-label" htmlFor="cf-note">
                Ghi chú thiếu / hư hỏng {checkedCount > 0 ? "*" : "(bắt buộc nếu nhận thiếu)"}
              </label>
              <textarea
                id="cf-note"
                className="textarea"
                style={{ minHeight: 74 }}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="VD: Thiếu 01 bản gốc biên bản nghiệm thu..."
              />
            </div>

            <div className="field">
              <span className="field-label">Ảnh minh chứng (tùy chọn, tối đa 3 ảnh)</span>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <ThumbnailStrip
                  size="sm"
                  items={proofImages.map((p, i) => ({
                    id: p.localId,
                    url: p.previewUrl,
                    label: `Ảnh minh chứng ${i + 1}`,
                  }))}
                  onRemove={(lid) =>
                    setProofImages((prev) => prev.filter((x) => x.localId !== lid))
                  }
                />
                {proofImages.length < 3 && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => proofInputRef.current?.click()}
                  >
                    <ImagePlus size={14} />
                    <span>Chụp / chọn ảnh</span>
                  </button>
                )}
                <input
                  ref={proofInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  multiple
                  className="sr-only"
                  onChange={(e) => {
                    if (e.target.files) handleAddProofFiles(e.target.files);
                    e.target.value = "";
                  }}
                />
              </div>
            </div>
          </section>
        )}

        {/* Confirmer Identity */}
        <section className="card card-pad detail-stack" style={{ gap: 12 }}>
          <div className="field">
            <label className="field-label" htmlFor="cf-name">
              Họ tên người nhận hồ sơ *
            </label>
            <input
              id="cf-name"
              type="text"
              className="input"
              required
              value={confirmedByName}
              onChange={(e) => setConfirmedByName(e.target.value)}
              placeholder="VD: Nguyễn Thị Lan"
            />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="cf-dept">
              Bộ phận (tùy chọn)
            </label>
            <input
              id="cf-dept"
              type="text"
              className="input"
              value={confirmedByDept}
              onChange={(e) => setConfirmedByDept(e.target.value)}
              placeholder="Đội Hành chính Tổng hợp"
            />
          </div>
        </section>

        {submitError && (
          <div className="alert alert-error">
            <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{submitError}</span>
          </div>
        )}

        <button
          type="submit"
          className={`btn btn-lg btn-full ${isAllChecked ? "btn-primary" : "btn-danger"}`}
          disabled={submitting}
        >
          {submitting
            ? "Đang gửi xác nhận…"
            : isAllChecked
              ? "Xác nhận đã nhận đủ"
              : "Gửi xác nhận nhận thiếu"}
        </button>

        <p className="field-hint" style={{ textAlign: "center" }}>
          Sau khi gửi, mã QR này sẽ tự động hết hiệu lực để bảo mật hồ sơ.
        </p>
      </form>
    </main>
  );
}
