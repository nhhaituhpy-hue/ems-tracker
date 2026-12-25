"use client";

import React, { useState } from "react";
import { FileStack, Pencil, Plus, Trash2, X } from "lucide-react";
import type { ChecklistTemplateDTO, ChecklistTemplateItem } from "@/lib/types";
import { useToast } from "./ToastProvider";

export function TemplatesClient({
  initialTemplates,
}: {
  initialTemplates: ChecklistTemplateDTO[];
}) {
  const { showToast } = useToast();
  const [templates, setTemplates] = useState<ChecklistTemplateDTO[]>(initialTemplates);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [items, setItems] = useState<ChecklistTemplateItem[]>([
    { title: "", quantity: 1 },
  ]);
  const [saving, setSaving] = useState(false);

  function openNew() {
    setEditingId(null);
    setName("");
    setDescription("");
    setItems([{ title: "", quantity: 1 }]);
    setModalOpen(true);
  }

  function openEdit(tpl: ChecklistTemplateDTO) {
    setEditingId(tpl.id);
    setName(tpl.name);
    setDescription(tpl.description);
    setItems(tpl.items.length > 0 ? tpl.items.map((x) => ({ ...x })) : [{ title: "", quantity: 1 }]);
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const cleanItems = items.filter((i) => i.title.trim().length > 0);
    if (!name.trim() || cleanItems.length === 0) {
      showToast("Vui lòng nhập tên mẫu và ít nhất 1 đầu mục.", "error");
      return;
    }

    setSaving(true);
    try {
      const url = editingId ? `/api/templates/${editingId}` : "/api/templates";
      const method = editingId ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim(),
          items: cleanItems.map((i) => ({
            title: i.title.trim(),
            quantity: Math.max(1, Number(i.quantity) || 1),
            note: (i.note || "").trim(),
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || "Không thể lưu mẫu checklist", "error");
        return;
      }
      if (editingId) {
        setTemplates((prev) => prev.map((t) => (t.id === editingId ? data.template : t)));
        showToast("Đã cập nhật mẫu checklist", "success");
      } else {
        setTemplates((prev) => [...prev, data.template]);
        showToast("Đã tạo mẫu checklist mới", "success");
      }
      setModalOpen(false);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(tpl: ChecklistTemplateDTO) {
    if (!window.confirm(`Xóa bộ mẫu "${tpl.name}"?`)) return;
    const res = await fetch(`/api/templates/${tpl.id}`, { method: "DELETE" });
    if (res.ok) {
      setTemplates((prev) => prev.filter((t) => t.id !== tpl.id));
      showToast("Đã xóa mẫu checklist", "info");
    } else {
      showToast("Không thể xóa mẫu", "error");
    }
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Mẫu checklist hồ sơ</h1>
          <p className="page-subtitle">
            Lưu sẵn các bộ tài liệu thường gửi lặp lại để tạo bưu kiện mới chỉ trong vài giây.
          </p>
        </div>
        <button type="button" className="btn btn-primary" onClick={openNew}>
          <Plus size={16} />
          <span>Tạo mẫu mới</span>
        </button>
      </div>

      {templates.length === 0 ? (
        <section className="card empty-state">
          <FileStack size={30} strokeWidth={1.3} />
          <p>Chưa có mẫu checklist nào.</p>
          <button type="button" className="btn btn-primary btn-sm" onClick={openNew}>
            Tạo mẫu đầu tiên
          </button>
        </section>
      ) : (
        <div className="form-grid">
          {templates.map((tpl) => (
            <section key={tpl.id} className="card card-pad detail-stack" style={{ gap: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
                <div>
                  <h2 style={{ fontSize: "1.02rem", fontWeight: 500 }}>{tpl.name}</h2>
                  {tpl.description && (
                    <p className="field-hint" style={{ marginTop: 2 }}>
                      {tpl.description}
                    </p>
                  )}
                </div>
                <div style={{ display: "flex", gap: 4 }}>
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon-sm"
                    title="Chỉnh sửa"
                    onClick={() => openEdit(tpl)}
                  >
                    <Pencil size={15} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon-sm"
                    title="Xóa"
                    onClick={() => handleDelete(tpl)}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>

              <ul
                style={{
                  paddingLeft: 18,
                  fontSize: "0.87rem",
                  color: "var(--text-secondary)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 4,
                }}
              >
                {tpl.items.map((it, idx) => (
                  <li key={idx}>
                    {it.title} <span className="muted">(SL: {it.quantity})</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      {modalOpen && (
        <div
          className="modal-overlay"
          role="dialog"
          aria-modal="true"
          onClick={() => setModalOpen(false)}
        >
          <div className="modal-card wide" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>{editingId ? "Sửa mẫu checklist" : "Tạo mẫu checklist mới"}</h3>
              <button
                type="button"
                className="btn btn-ghost btn-icon-sm"
                onClick={() => setModalOpen(false)}
              >
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleSave}>
              <div className="modal-body">
                <div className="field">
                  <label className="field-label" htmlFor="tpl-name">Tên bộ mẫu *</label>
                  <input
                    id="tpl-name"
                    className="input"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="VD: Hồ sơ thanh toán"
                  />
                </div>
                <div className="field">
                  <label className="field-label" htmlFor="tpl-desc">Mô tả ngắn</label>
                  <input
                    id="tpl-desc"
                    className="input"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                  />
                </div>
                <div className="field">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span className="field-label">Các đầu mục tài liệu *</span>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setItems((prev) => [...prev, { title: "", quantity: 1 }])}
                    >
                      <Plus size={13} />
                      <span>Thêm dòng</span>
                    </button>
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 4 }}>
                    {items.map((it, idx) => (
                      <div
                        key={idx}
                        style={{ display: "grid", gridTemplateColumns: "1fr 72px auto", gap: 8 }}
                      >
                        <input
                          className="input"
                          style={{ height: 36 }}
                          placeholder={`Đầu mục ${idx + 1}`}
                          value={it.title}
                          onChange={(e) =>
                            setItems((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, title: e.target.value } : row
                              )
                            )
                          }
                        />
                        <input
                          type="number"
                          min={1}
                          className="input"
                          style={{ height: 36, textAlign: "center" }}
                          value={it.quantity}
                          onChange={(e) =>
                            setItems((prev) =>
                              prev.map((row, i) =>
                                i === idx
                                  ? { ...row, quantity: Math.max(1, Number(e.target.value) || 1) }
                                  : row
                              )
                            )
                          }
                        />
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon-sm"
                          disabled={items.length === 1}
                          onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setModalOpen(false)}
                >
                  Hủy
                </button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? "Đang lưu…" : "Lưu mẫu"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
