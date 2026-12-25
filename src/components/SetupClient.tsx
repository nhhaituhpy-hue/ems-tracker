"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Package, ShieldCheck } from "lucide-react";

export function SetupClient({ setupSecretRequired }: { setupSecretRequired: boolean }) {
  const router = useRouter();
  const [username, setUsername] = useState("admin");
  const [displayName, setDisplayName] = useState("");
  const [unit, setUnit] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [setupSecret, setSetupSecret] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (password !== confirmPassword) {
      setError("Mật khẩu xác nhận không khớp.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username,
          displayName,
          unit: unit.trim(),
          email,
          password,
          setupSecret: setupSecretRequired ? setupSecret : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Không thể khởi tạo tài khoản quản trị.");
        return;
      }
      router.push("/");
      router.refresh();
    } catch {
      setError("Không thể kết nối đến máy chủ.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="auth-shell">
      <div className="auth-card">
        <div className="auth-brand">
          <span className="brand-mark">
            <Package size={15} strokeWidth={1.7} />
          </span>
          <span style={{ fontSize: "1rem", fontWeight: 400, letterSpacing: "-0.02em" }}>
            EMS Tracker
          </span>
        </div>

        <h1>Khởi tạo quản trị viên</h1>
        <p className="page-subtitle">
          Thiết lập tài khoản Admin đầu tiên cho hệ thống. Trang này sẽ tự động khóa vĩnh viễn sau khi tạo xong.
        </p>

        <form className="auth-form" onSubmit={handleSubmit}>
          {error && (
            <div className="alert alert-error">
              <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{error}</span>
            </div>
          )}

          {setupSecretRequired && (
            <div className="field">
              <label className="field-label" htmlFor="setup-secret">
                Mã bảo mật khởi tạo (SETUP_SECRET)
              </label>
              <input
                id="setup-secret"
                type="password"
                className="input"
                required
                value={setupSecret}
                onChange={(e) => setSetupSecret(e.target.value)}
                placeholder="Nhập mã trong biến môi trường"
              />
            </div>
          )}

          <div className="field">
            <label className="field-label" htmlFor="setup-username">
              Tên đăng nhập
            </label>
            <input
              id="setup-username"
              type="text"
              className="input"
              required
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="admin"
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="setup-name">
              Họ và tên hiển thị
            </label>
            <input
              id="setup-name"
              type="text"
              className="input"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Nguyễn Văn A"
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="setup-unit">
              Đơn vị / Đài (không bắt buộc)
            </label>
            <input
              id="setup-unit"
              type="text"
              className="input"
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              placeholder="VD: Đài Tuy Hòa"
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="setup-email">
              Email (không bắt buộc)
            </label>
            <input
              id="setup-email"
              type="email"
              className="input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="admin@cnsvn.com"
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="setup-password">
              Mật khẩu (tối thiểu 8 ký tự)
            </label>
            <input
              id="setup-password"
              type="password"
              className="input"
              required
              minLength={8}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="setup-confirm">
              Nhập lại mật khẩu
            </label>
            <input
              id="setup-confirm"
              type="password"
              className="input"
              required
              minLength={8}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
            />
          </div>

          <button
            type="submit"
            className="btn btn-primary btn-full"
            style={{ marginTop: 6, height: 42 }}
            disabled={submitting}
          >
            <ShieldCheck size={16} />
            <span>{submitting ? "Đang khởi tạo…" : "Tạo tài khoản Admin"}</span>
          </button>
        </form>
      </div>
    </main>
  );
}
