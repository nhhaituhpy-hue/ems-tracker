"use client";

import React, { useState } from "react";
import { KeyRound, Lock, Pencil, Plus, Unlock, X } from "lucide-react";
import { formatDateTimeVN, ROLE_LABELS } from "@/lib/format";
import type { PublicUser, UserRole } from "@/lib/types";
import { useToast } from "./ToastProvider";

export function UsersClient({
  initialUsers,
  currentUserId,
}: {
  initialUsers: PublicUser[];
  currentUserId: string;
}) {
  const { showToast } = useToast();
  const [users, setUsers] = useState<PublicUser[]>(initialUsers);

  const [createOpen, setCreateOpen] = useState(false);
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [unit, setUnit] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<UserRole>("staff");
  const [creating, setCreating] = useState(false);

  const [editTarget, setEditTarget] = useState<PublicUser | null>(null);
  const [editDisplayName, setEditDisplayName] = useState("");
  const [editUnit, setEditUnit] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editRole, setEditRole] = useState<UserRole>("staff");
  const [editing, setEditing] = useState(false);

  const [resetTarget, setResetTarget] = useState<PublicUser | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [resetting, setResetting] = useState(false);

  function openEdit(u: PublicUser) {
    setEditTarget(u);
    setEditDisplayName(u.displayName);
    setEditUnit(u.unit || "");
    setEditEmail(u.email || "");
    setEditRole(u.role);
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    try {
      const res = await fetch("/api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, displayName, unit, email, password, role }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || "Không thể tạo tài khoản", "error");
        return;
      }
      setUsers((prev) => [...prev, data.user]);
      setCreateOpen(false);
      setUsername("");
      setDisplayName("");
      setUnit("");
      setEmail("");
      setPassword("");
      setRole("staff");
      showToast("Đã cấp tài khoản người dùng mới", "success");
    } finally {
      setCreating(false);
    }
  }

  async function handleEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editTarget) return;
    setEditing(true);
    try {
      const res = await fetch(`/api/users/${editTarget.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: editDisplayName,
          unit: editUnit,
          email: editEmail,
          role: editRole,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || "Không thể cập nhật tài khoản", "error");
        return;
      }
      setUsers((prev) => prev.map((x) => (x.id === editTarget.id ? data.user : x)));
      setEditTarget(null);
      showToast(`Đã cập nhật tài khoản @${editTarget.username}`, "success");
    } finally {
      setEditing(false);
    }
  }

  async function handleToggleActive(u: PublicUser) {
    const res = await fetch(`/api/users/${u.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isActive: !u.isActive }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || "Không thể cập nhật trạng thái", "error");
      return;
    }
    setUsers((prev) => prev.map((x) => (x.id === u.id ? data.user : x)));
    showToast(
      data.user.isActive ? "Đã mở khóa tài khoản" : "Đã khóa tài khoản",
      "info"
    );
  }

  async function handleResetPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!resetTarget) return;
    setResetting(true);
    try {
      const res = await fetch(`/api/users/${resetTarget.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ newPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || "Không thể đặt lại mật khẩu", "error");
        return;
      }
      setResetTarget(null);
      setNewPassword("");
      showToast(`Đã đặt lại mật khẩu cho @${resetTarget.username}`, "success");
    } finally {
      setResetting(false);
    }
  }

  function roleBadgeClass(r: UserRole) {
    if (r === "admin") return "badge-in_transit";
    if (r === "office") return "badge-confirmed";
    return "badge-neutral";
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Quản lý tài khoản</h1>
          <p className="page-subtitle">
            Phân quyền: <strong>Nhân viên (Đài)</strong> xem thống kê đơn vị mình,{" "}
            <strong>Đội Tổng hợp</strong> xem toàn bộ các đài gửi về,{" "}
            <strong>Quản trị viên</strong> toàn quyền.
          </p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => setCreateOpen(true)}>
          <Plus size={16} />
          <span>Cấp tài khoản mới</span>
        </button>
      </div>

      <section className="card">
        <div className="table-wrap" style={{ display: "block" }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Họ tên / Tài khoản</th>
                <th>Đơn vị / Đài</th>
                <th>Vai trò</th>
                <th>Trạng thái</th>
                <th>Ngày tạo</th>
                <th style={{ textAlign: "right" }}>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td>
                    <div style={{ fontWeight: 500 }}>
                      {u.displayName}
                      {u.id === currentUserId && (
                        <span className="badge badge-neutral" style={{ marginLeft: 8 }}>
                          Bạn
                        </span>
                      )}
                    </div>
                    <div className="parcel-row-sub">
                      <span className="mono">@{u.username}</span>
                      {u.email ? ` · ${u.email}` : ""}
                    </div>
                  </td>
                  <td className="secondary">{u.unit || "—"}</td>
                  <td>
                    <span className={`badge ${roleBadgeClass(u.role)}`}>
                      {ROLE_LABELS[u.role]}
                    </span>
                  </td>
                  <td>
                    <span className={`badge ${u.isActive ? "badge-confirmed" : "badge-cancelled"}`}>
                      {u.isActive ? "Hoạt động" : "Đã khóa"}
                    </span>
                  </td>
                  <td className="muted">{formatDateTimeVN(u.createdAt)}</td>
                  <td>
                    <div className="row-actions">
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => openEdit(u)}
                      >
                        <Pencil size={14} />
                        <span>Sửa</span>
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => {
                          setResetTarget(u);
                          setNewPassword("");
                        }}
                      >
                        <KeyRound size={14} />
                        <span>Đổi MK</span>
                      </button>
                      {u.id !== currentUserId && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => handleToggleActive(u)}
                        >
                          {u.isActive ? <Lock size={14} /> : <Unlock size={14} />}
                          <span>{u.isActive ? "Khóa" : "Mở"}</span>
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {createOpen && (
        <div
          className="modal-overlay"
          role="dialog"
          aria-modal="true"
          onClick={() => setCreateOpen(false)}
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Cấp tài khoản mới</h3>
              <button
                type="button"
                className="btn btn-ghost btn-icon-sm"
                onClick={() => setCreateOpen(false)}
              >
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleCreate}>
              <div className="modal-body">
                <div className="form-grid">
                  <div className="field">
                    <label className="field-label" htmlFor="nu-username">Tên đăng nhập *</label>
                    <input
                      id="nu-username"
                      className="input"
                      required
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="tuyhoa1"
                    />
                  </div>
                  <div className="field">
                    <label className="field-label" htmlFor="nu-role">Vai trò</label>
                    <select
                      id="nu-role"
                      className="select"
                      value={role}
                      onChange={(e) => setRole(e.target.value as UserRole)}
                    >
                      <option value="staff">Nhân viên (theo đài)</option>
                      <option value="office">Đội Tổng hợp (xem tất cả đài)</option>
                      <option value="admin">Quản trị viên</option>
                    </select>
                  </div>
                </div>
                <div className="form-grid">
                  <div className="field">
                    <label className="field-label" htmlFor="nu-name">Họ và tên *</label>
                    <input
                      id="nu-name"
                      className="input"
                      required
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Nguyễn Hoàng Hải"
                    />
                  </div>
                  <div className="field">
                    <label className="field-label" htmlFor="nu-unit">Đơn vị / Đài</label>
                    <input
                      id="nu-unit"
                      className="input"
                      value={unit}
                      onChange={(e) => setUnit(e.target.value)}
                      placeholder="VD: Đài Tuy Hòa"
                    />
                  </div>
                </div>
                <div className="field">
                  <label className="field-label" htmlFor="nu-email">Email</label>
                  <input
                    id="nu-email"
                    type="email"
                    className="input"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label className="field-label" htmlFor="nu-pass">Mật khẩu ban đầu (≥ 8 ký tự) *</label>
                  <input
                    id="nu-pass"
                    type="password"
                    minLength={8}
                    required
                    className="input"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setCreateOpen(false)}>
                  Hủy
                </button>
                <button type="submit" className="btn btn-primary" disabled={creating}>
                  {creating ? "Đang tạo…" : "Tạo tài khoản"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {editTarget && (
        <div
          className="modal-overlay"
          role="dialog"
          aria-modal="true"
          onClick={() => setEditTarget(null)}
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Chỉnh sửa · @{editTarget.username}</h3>
              <button
                type="button"
                className="btn btn-ghost btn-icon-sm"
                onClick={() => setEditTarget(null)}
              >
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleEdit}>
              <div className="modal-body">
                <div className="field">
                  <label className="field-label" htmlFor="eu-role">Vai trò</label>
                  <select
                    id="eu-role"
                    className="select"
                    value={editRole}
                    onChange={(e) => setEditRole(e.target.value as UserRole)}
                  >
                    <option value="staff">Nhân viên (theo đài)</option>
                    <option value="office">Đội Tổng hợp (xem tất cả đài)</option>
                    <option value="admin">Quản trị viên</option>
                  </select>
                </div>
                <div className="form-grid">
                  <div className="field">
                    <label className="field-label" htmlFor="eu-name">Họ và tên *</label>
                    <input
                      id="eu-name"
                      className="input"
                      required
                      value={editDisplayName}
                      onChange={(e) => setEditDisplayName(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label className="field-label" htmlFor="eu-unit">Đơn vị / Đài</label>
                    <input
                      id="eu-unit"
                      className="input"
                      value={editUnit}
                      onChange={(e) => setEditUnit(e.target.value)}
                      placeholder="VD: Đài Tuy Hòa"
                    />
                  </div>
                </div>
                <div className="field">
                  <label className="field-label" htmlFor="eu-email">Email</label>
                  <input
                    id="eu-email"
                    type="email"
                    className="input"
                    value={editEmail}
                    onChange={(e) => setEditEmail(e.target.value)}
                  />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setEditTarget(null)}>
                  Hủy
                </button>
                <button type="submit" className="btn btn-primary" disabled={editing}>
                  {editing ? "Đang lưu…" : "Lưu thay đổi"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {resetTarget && (
        <div
          className="modal-overlay"
          role="dialog"
          aria-modal="true"
          onClick={() => setResetTarget(null)}
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Đặt lại mật khẩu · @{resetTarget.username}</h3>
              <button
                type="button"
                className="btn btn-ghost btn-icon-sm"
                onClick={() => setResetTarget(null)}
              >
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleResetPassword}>
              <div className="modal-body">
                <div className="field">
                  <label className="field-label" htmlFor="rp-pass">Mật khẩu mới (≥ 8 ký tự) *</label>
                  <input
                    id="rp-pass"
                    type="password"
                    minLength={8}
                    required
                    className="input"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                  />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setResetTarget(null)}>
                  Hủy
                </button>
                <button type="submit" className="btn btn-primary" disabled={resetting}>
                  {resetting ? "Đang lưu…" : "Cập nhật"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
