"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, LogIn, Package } from "lucide-react";

export function LoginClient() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Đăng nhập thất bại.");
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

        <h1>Đăng nhập hệ thống</h1>
        <p className="page-subtitle">
          Quản lý bưu kiện EMS gửi Đội Hành chính Tổng hợp và theo dõi xác nhận qua mã QR.
        </p>

        <form className="auth-form" onSubmit={handleSubmit}>
          {error && (
            <div className="alert alert-error">
              <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{error}</span>
            </div>
          )}

          <div className="field">
            <label className="field-label" htmlFor="login-username">
              Tên đăng nhập
            </label>
            <input
              id="login-username"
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
            <label className="field-label" htmlFor="login-password">
              Mật khẩu
            </label>
            <input
              id="login-password"
              type="password"
              className="input"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          <button
            type="submit"
            className="btn btn-primary btn-full"
            style={{ marginTop: 6, height: 42 }}
            disabled={submitting}
          >
            <LogIn size={16} />
            <span>{submitting ? "Đang đăng nhập…" : "Đăng nhập"}</span>
          </button>
        </form>
      </div>
    </main>
  );
}
