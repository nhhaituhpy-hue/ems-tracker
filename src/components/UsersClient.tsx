"use client";

import React, { useState } from "react";
import { KeyRound, Lock, Plus, Unlock, X } from "lucide-react";
import { formatDateTimeVN } from "@/lib/format";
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
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<UserRole>("staff");
  const [creating, setCreating] = useState(false);

  const [resetTarget, setResetTarget] = useState<PublicUser | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [resetting, setResetting] = useState(false);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    try {
      const res = await fetch("/api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, displayName, email, password, role }),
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
      setEmail("");
      setPassword("");
      setRole("staff");
      showToast("Đã cấp tài khoản người dùng mới", "success");
    } finally {
      setCreating(false);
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

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Quản lý tài khoản</h1>
          <p className="page-subtitle">
            Cấp và quản lý quyền đăng nhập hệ thống. Người nhận quét mã QR không cần tài khoản.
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
                <th>Email</th>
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
                    <div className="parcel-row-sub mono">@{u.username}</div>
                  </td>
                  <td className="secondary">{u.email || "—"}</td>
                  <td>
                    <span className={`badge ${u.role === "admin" ? "badge-in_transit" : "badge-neutral"}`}>
                      {u.role === "admin" ? "Quản trị viên" : "Nhân viên"}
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
                      placeholder="nhanvien1"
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
                      <option value="staff">Nhân viên</option>
                      <option value="admin">Quản trị viên</option>
                    </select>
                  </div>
                </div>
                <div className="field">
                  <label className="field-label" htmlFor="nu-name">Họ và tên *</label>
                  <input
                    id="nu-name"
                    className="input"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                  />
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
