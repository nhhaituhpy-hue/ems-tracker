"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCheck,
  CheckCircle2,
  ImagePlus,
  Package,
  X,
  XCircle,
} from "lucide-react";
import { compressImageFile } from "@/lib/client-image";
import {
  formatDateTimeVN,
  formatDateVN,
  formatSenderDisplay,
} from "@/lib/format";
import type { PublicConfirmResponse } from "@/lib/types";
import { ThumbnailStrip } from "./ThumbnailStrip";

const STORAGE_NAME_KEY = "ems_tracker_last_confirmer_name";
const STORAGE_DEPT_KEY = "ems_tracker_last_confirmer_dept";
const STORAGE_RECENT_NAMES_KEY = "ems_tracker_recent_confirmers";

interface ProofPreview {
  localId: string;
  file: File;
  previewUrl: string;
}

function readRecentNames(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_RECENT_NAMES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((s) => String(s).trim())
      .filter(Boolean)
      .slice(0, 5);
  } catch {
    return [];
  }
}

export function PublicConfirmClient({ token }: { token: string }) {
  const [data, setData] = useState<PublicConfirmResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());
  const [confirmedByName, setConfirmedByName] = useState("");
  const [confirmedByDept, setConfirmedByDept] = useState("");
  const [recentNames, setRecentNames] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [proofImages, setProofImages] = useState<ProofPreview[]>([]);
  const [confirmModalOpen, setConfirmModalOpen] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const nameInputRef = useRef<HTMLInputElement>(null);
  const proofInputRef = useRef<HTMLInputElement>(null);
  const urlsRef = useRef<string[]>([]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      let savedName = "";
      let savedDept = "";
      let savedRecents: string[] = [];
      try {
        savedName = localStorage.getItem(STORAGE_NAME_KEY) || "";
        savedDept = localStorage.getItem(STORAGE_DEPT_KEY) || "";
        savedRecents = readRecentNames();
      } catch {
        // ignore storage errors in restricted webviews
      }

      try {
        const res = await fetch(
          `/api/public/confirm/${encodeURIComponent(token)}`,
          { cache: "no-store" }
        );
        const json = await res.json();
        if (!res.ok) {
          if (!cancelled) {
            setLoadError(json.error || "Mã QR không hợp lệ hoặc đã hết hạn.");
          }
          return;
        }
        if (!cancelled) {
          if (savedName) setConfirmedByName(savedName);
          setRecentNames(savedRecents);
          if (savedDept) {
            setConfirmedByDept(savedDept);
          } else if (json.state === "active") {
            setConfirmedByDept(
              json.parcel.recipientDept || "Đội Hành chính Tổng hợp"
            );
          }
          setData(json as PublicConfirmResponse);
        }
      } catch {
        if (!cancelled) {
          setLoadError(
            "Không thể kết nối máy chủ. Vui lòng kiểm tra mạng và thử lại."
          );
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

  useEffect(() => {
    if (confirmModalOpen) {
      const t = window.setTimeout(() => {
        nameInputRef.current?.focus();
      }, 60);
      const prevOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      const onKey = (e: KeyboardEvent) => {
        if (e.key === "Escape" && !submitting) {
          setConfirmModalOpen(false);
        }
      };
      window.addEventListener("keydown", onKey);
      return () => {
        window.clearTimeout(t);
        document.body.style.overflow = prevOverflow;
        window.removeEventListener("keydown", onKey);
      };
    }
  }, [confirmModalOpen, submitting]);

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
      setSubmitError("Vui lòng nhập họ tên người xác nhận.");
      nameInputRef.current?.focus();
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

      const res = await fetch(
        `/api/public/confirm/${encodeURIComponent(token)}`,
        {
          method: "POST",
          body: fd,
        }
      );
      const json = await res.json();
      if (!res.ok) {
        setSubmitError(
          json.error || "Không thể gửi xác nhận. Vui lòng thử lại."
        );
        if (res.status === 409) {
          const checkRes = await fetch(
            `/api/public/confirm/${encodeURIComponent(token)}`,
            { cache: "no-store" }
          );
          if (checkRes.ok) {
            setConfirmModalOpen(false);
            setData(await checkRes.json());
          }
        }
        return;
      }

      const trimmedName = confirmedByName.trim();
      try {
        localStorage.setItem(STORAGE_NAME_KEY, trimmedName);
        if (confirmedByDept.trim()) {
          localStorage.setItem(STORAGE_DEPT_KEY, confirmedByDept.trim());
        }
        const nextRecents = [
          trimmedName,
          ...recentNames.filter(
            (n) => n.toLowerCase() !== trimmedName.toLowerCase()
          ),
        ].slice(0, 5);
        localStorage.setItem(
          STORAGE_RECENT_NAMES_KEY,
          JSON.stringify(nextRecents)
        );
        setRecentNames(nextRecents);
      } catch {
        // ignore storage errors
      }

      setConfirmModalOpen(false);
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
      <main className="confirm-shell" style={{ paddingBottom: 48 }}>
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
      <main className="confirm-shell" style={{ paddingBottom: 48 }}>
        <div className="confirm-container">
          <div className="confirm-receipt">
            <div className="confirm-receipt-icon muted">
              <XCircle size={26} />
            </div>
            <h1 style={{ fontSize: "1.3rem", marginBottom: 8 }}>
              Mã QR không hợp lệ
            </h1>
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
      <main className="confirm-shell" style={{ paddingBottom: 48 }}>
        <div className="confirm-container">
          <div className="confirm-receipt">
            <div className="confirm-receipt-icon muted">
              <XCircle size={26} />
            </div>
            <h1 style={{ fontSize: "1.3rem", marginBottom: 8 }}>
              Bưu kiện đã bị hủy
            </h1>
            <p className="secondary" style={{ fontSize: "0.9rem" }}>
              Hồ sơ <span className="mono">{data.code}</span> đã được người gửi
              hủy bỏ. Bạn không cần xác nhận mã này nữa.
            </p>
          </div>
        </div>
      </main>
    );
  }

  if (data.state === "already_confirmed") {
    const isFull = data.status === "confirmed";
    return (
      <main className="confirm-shell" style={{ paddingBottom: 48 }}>
        <div className="confirm-container">
          <div className="confirm-receipt">
            <div className={`confirm-receipt-icon ${isFull ? "ok" : "warn"}`}>
              {isFull ? (
                <CheckCircle2 size={28} />
              ) : (
                <AlertTriangle size={28} />
              )}
            </div>
            <h1 style={{ fontSize: "1.32rem", marginBottom: 6 }}>
              {isFull ? "Đã xác nhận nhận đủ" : "Đã ghi nhận nhận thiếu"}
            </h1>
            <p
              className="secondary"
              style={{ fontSize: "0.9rem", marginBottom: 18 }}
            >
              Cảm ơn bạn! Mã QR của hồ sơ{" "}
              <span className="mono">{data.code}</span> đã hoàn tất xác nhận và
              đã được khóa bảo mật.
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
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  gap: 10,
                }}
              >
                <span className="muted">Người xác nhận</span>
                <span style={{ fontWeight: 500 }}>{data.confirmedByName}</span>
              </div>
              {data.confirmedByDept && (
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    gap: 10,
                  }}
                >
                  <span className="muted">Đơn vị</span>
                  <span>{data.confirmedByDept}</span>
                </div>
              )}
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  gap: 10,
                }}
              >
                <span className="muted">Thời gian</span>
                <span>{formatDateTimeVN(data.confirmedAt)}</span>
              </div>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  gap: 10,
                }}
              >
                <span className="muted">Phương thức</span>
                <span>
                  {data.confirmMethod === "qr"
                    ? "Quét mã QR"
                    : "Xác nhận thủ công"}
                </span>
              </div>
            </div>
          </div>
          <p className="field-hint" style={{ textAlign: "center" }}>
            EMS Tracker · Toàn bộ danh mục và ảnh tài liệu đã được ẩn sau khi
            xác nhận.
          </p>
        </div>
      </main>
    );
  }

  // Active QR confirmation form
  const totalCount = data.items.length;
  const checkedCount = checkedIds.size;
  const missingItems = data.items.filter((it) => !checkedIds.has(it.id));
  const missingCount = missingItems.length;
  const isAllChecked = totalCount > 0 && checkedCount === totalCount;
  const isPartial = checkedCount < totalCount;
  const senderDisplay = formatSenderDisplay(
    data.parcel.senderName,
    data.parcel.senderUnit
  );

  function toggleItem(itemId: string) {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) next.delete(itemId);
      else next.add(itemId);
      return next;
    });
  }

  function handleSelectAll() {
    if (data?.state === "active") {
      setCheckedIds(new Set(data.items.map((i) => i.id)));
      setSubmitError("");
    }
  }

  function handleToggleAll() {
    if (isAllChecked) {
      setCheckedIds(new Set());
    } else {
      handleSelectAll();
    }
  }

  function openConfirmPopup() {
    setSubmitError("");
    setConfirmModalOpen(true);
  }

  return (
    <main className="confirm-shell">
      <div className="confirm-container">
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
            <span
              className="brand-mark"
              style={{ width: 24, height: 24, borderRadius: 6 }}
            >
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

        {/* Clean, basic parcel info card */}
        <section className="confirm-header-card">
          <h1 style={{ fontSize: "1.22rem", fontWeight: 400, lineHeight: 1.32 }}>
            {data.parcel.title}
          </h1>

          <div className="confirm-meta-list">
            {senderDisplay && (
              <div className="confirm-meta-row">
                <span className="confirm-meta-label">Gửi từ</span>
                <span className="confirm-meta-value" style={{ fontWeight: 500 }}>
                  {senderDisplay}
                </span>
              </div>
            )}
            <div className="confirm-meta-row">
              <span className="confirm-meta-label">Ngày gửi</span>
              <span className="confirm-meta-value">
                {formatDateVN(data.parcel.sentAt || data.parcel.createdAt)}
              </span>
            </div>
            {data.parcel.trackingNumber && (
              <div className="confirm-meta-row">
                <span className="confirm-meta-label">Mã vận đơn</span>
                <span className="confirm-meta-value mono">
                  {data.parcel.trackingNumber}
                </span>
              </div>
            )}
          </div>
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
              <p className="field-hint">Chạm vào ảnh nhỏ để xem phóng to.</p>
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

        <p className="field-hint" style={{ textAlign: "center", paddingTop: 2 }}>
          Sau khi bấm Xác nhận, mã QR sẽ tự động hết hiệu lực để bảo mật.
        </p>
      </div>

      {/* Always-accessible sticky bottom confirmation bar */}
      <div className="confirm-sticky-bar">
        <div className="confirm-sticky-inner">
          <div
            className={`confirm-sticky-status ${
              isAllChecked ? "ok" : checkedCount > 0 ? "warn" : "idle"
            }`}
          >
            <span>
              {isAllChecked
                ? `Đã kiểm đủ ${totalCount}/${totalCount} mục`
                : checkedCount > 0
                  ? `Đã chọn ${checkedCount}/${totalCount} mục · thiếu ${missingCount}`
                  : `Đã kiểm: 0/${totalCount} mục`}
            </span>
            {confirmedByName && (
              <span className="muted" style={{ fontWeight: 400 }}>
                {confirmedByName}
              </span>
            )}
          </div>

          <button
            type="button"
            className={`btn btn-lg btn-full ${
              checkedCount > 0 && !isAllChecked ? "btn-danger" : "btn-primary"
            }`}
            onClick={openConfirmPopup}
          >
            {isAllChecked
              ? "Xác nhận đã nhận đủ"
              : checkedCount > 0
                ? `Xác nhận nhận thiếu (${checkedCount}/${totalCount})`
                : "Xác nhận"}
          </button>
        </div>
      </div>

      {/* Confirmation Popup with quick-fill confirmer name */}
      {confirmModalOpen && (
        <div
          className="modal-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Xác nhận nhận hồ sơ"
          onClick={() => {
            if (!submitting) setConfirmModalOpen(false);
          }}
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>
                {isAllChecked ? "Xác nhận đã nhận đủ" : "Xác nhận nhận hồ sơ"}
              </h3>
              <button
                type="button"
                className="btn btn-ghost btn-icon-sm"
                aria-label="Đóng"
                disabled={submitting}
                onClick={() => setConfirmModalOpen(false)}
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSubmit}>
              <div className="modal-body">
                {isAllChecked ? (
                  <div className="confirm-banner ok">
                    <CheckCircle2
                      size={17}
                      style={{ flexShrink: 0, marginTop: 1 }}
                    />
                    <span>
                      Đủ <strong>{totalCount}/{totalCount}</strong> đầu mục tài
                      liệu.
                    </span>
                  </div>
                ) : (
                  <div className="confirm-banner warn" style={{ flexDirection: "column", gap: 6 }}>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                        width: "100%",
                        flexWrap: "wrap",
                      }}
                    >
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                        <AlertTriangle size={16} />
                        <span>
                          Đã chọn <strong>{checkedCount}/{totalCount}</strong> mục (thiếu {missingCount})
                        </span>
                      </span>
                      <button
                        type="button"
                        className="btn btn-sm btn-secondary"
                        style={{ height: 26, fontSize: "0.75rem" }}
                        onClick={handleSelectAll}
                      >
                        Chọn đủ tất cả
                      </button>
                    </div>
                    {missingCount > 0 && (
                      <ul className="confirm-missing-list">
                        {missingItems.slice(0, 4).map((it) => (
                          <li key={it.id}>{it.title}</li>
                        ))}
                        {missingCount > 4 && (
                          <li>…và {missingCount - 4} mục khác</li>
                        )}
                      </ul>
                    )}
                  </div>
                )}

                <div className="field">
                  <label className="field-label" htmlFor="cf-name">
                    Họ tên người xác nhận *
                  </label>
                  <input
                    ref={nameInputRef}
                    id="cf-name"
                    type="text"
                    className="input"
                    required
                    value={confirmedByName}
                    onChange={(e) => setConfirmedByName(e.target.value)}
                    placeholder="VD: Trần Thị Minh"
                  />
                  {recentNames.length > 0 && (
                    <div className="quick-chips-row" aria-label="Chọn nhanh tên đã lưu">
                      {recentNames.map((n) => (
                        <button
                          key={n}
                          type="button"
                          className={`quick-chip${
                            confirmedByName.trim().toLowerCase() === n.toLowerCase()
                              ? " active"
                              : ""
                          }`}
                          onClick={() => setConfirmedByName(n)}
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                  )}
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

                {isPartial && (
                  <>
                    <div className="field">
                      <label className="field-label" htmlFor="cf-note">
                        Ghi chú thiếu / hư hỏng *
                      </label>
                      <textarea
                        id="cf-note"
                        className="textarea"
                        style={{ minHeight: 72 }}
                        required
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        placeholder="VD: Thiếu 01 bản gốc biên bản nghiệm thu…"
                      />
                    </div>

                    <div className="field">
                      <span className="field-label">
                        Ảnh minh chứng (tùy chọn, tối đa 3 ảnh)
                      </span>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          flexWrap: "wrap",
                        }}
                      >
                        <ThumbnailStrip
                          size="sm"
                          items={proofImages.map((p, i) => ({
                            id: p.localId,
                            url: p.previewUrl,
                            label: `Ảnh minh chứng ${i + 1}`,
                          }))}
                          onRemove={(lid) =>
                            setProofImages((prev) =>
                              prev.filter((x) => x.localId !== lid)
                            )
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
                            if (e.target.files)
                              handleAddProofFiles(e.target.files);
                            e.target.value = "";
                          }}
                        />
                      </div>
                    </div>
                  </>
                )}

                {submitError && (
                  <div className="alert alert-error">
                    <AlertCircle
                      size={16}
                      style={{ flexShrink: 0, marginTop: 2 }}
                    />
                    <span>{submitError}</span>
                  </div>
                )}
              </div>

              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={submitting}
                  onClick={() => setConfirmModalOpen(false)}
                >
                  Quay lại
                </button>
                <button
                  type="submit"
                  className={`btn ${isAllChecked ? "btn-primary" : "btn-danger"}`}
                  disabled={submitting}
                >
                  {submitting
                    ? "Đang gửi…"
                    : isAllChecked
                      ? "Hoàn tất xác nhận"
                      : "Gửi xác nhận thiếu"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </main>
  );
}
