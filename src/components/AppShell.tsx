"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BookOpen,
  ChevronDown,
  FileStack,
  KeyRound,
  LogOut,
  Menu,
  Package,
  Settings,
  Users,
  X,
} from "lucide-react";
import { ROLE_LABELS } from "@/lib/format";
import type { PublicUser } from "@/lib/types";
import { useToast } from "./ToastProvider";

export function AppShell({
  user,
  children,
}: {
  user: PublicUser;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { showToast } = useToast();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [pwModalOpen, setPwModalOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [pwSaving, setPwSaving] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  const navItems = [
    { href: "/", label: "Bưu kiện", icon: Package, match: (p: string) => p === "/" || p.startsWith("/parcels") },
    { href: "/logbook", label: "Sổ theo ngày", icon: BookOpen, match: (p: string) => p.startsWith("/logbook") },
    { href: "/templates", label: "Mẫu checklist", icon: FileStack, match: (p: string) => p.startsWith("/templates") },
    ...(user.role === "admin"
      ? [
          { href: "/users", label: "Tài khoản", icon: Users, match: (p: string) => p.startsWith("/users") },
          { href: "/settings", label: "Cài đặt", icon: Settings, match: (p: string) => p.startsWith("/settings") },
        ]
      : []),
  ];

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwSaving(true);
    try {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || "Không thể đổi mật khẩu", "error");
      } else {
        showToast("Đã đổi mật khẩu thành công", "success");
        setPwModalOpen(false);
        setCurrentPassword("");
        setNewPassword("");
      }
    } catch {
      showToast("Lỗi kết nối máy chủ", "error");
    } finally {
      setPwSaving(false);
    }
  }

  const initials = (user.displayName || user.username)
    .split(/\s+/)
    .slice(-2)
    .map((s) => s[0]?.toUpperCase() || "")
    .join("");

  return (
    <>
      <header className="app-header no-print">
        <div className="app-header-inner">
          <div style={{ display: "flex", alignItems: "center", gap: 24 }}>
            <Link href="/" className="brand-link">
              <span className="brand-mark">
                <Package size={15} strokeWidth={1.7} />
              </span>
              <span>
                EMS Tracker<span className="brand-sub">· CNSVN</span>
              </span>
            </Link>

            <nav className="desktop-nav" aria-label="Điều hướng chính">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = item.match(pathname);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`nav-link${active ? " active" : ""}`}
                  >
                    <Icon size={15} strokeWidth={1.6} />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="header-actions">
            <div className="user-menu-wrap" ref={menuRef}>
              <button
                type="button"
                className="user-trigger"
                onClick={() => setMenuOpen((o) => !o)}
                aria-expanded={menuOpen}
              >
                <span className="user-avatar">{initials || "U"}</span>
                <span>{user.displayName}</span>
                <ChevronDown size={14} className="muted" />
              </button>

              {menuOpen && (
                <div className="dropdown-panel">
                  <div className="dropdown-meta">
                    <div className="dropdown-meta-name">{user.displayName}</div>
                    <div className="dropdown-meta-role">
                      @{user.username} · {ROLE_LABELS[user.role]}
                      {user.unit ? ` · ${user.unit}` : ""}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="dropdown-item"
                    onClick={() => {
                      setMenuOpen(false);
                      setPwModalOpen(true);
                    }}
                  >
                    <KeyRound size={15} />
                    <span>Đổi mật khẩu</span>
                  </button>
                  <button
                    type="button"
                    className="dropdown-item danger"
                    onClick={handleLogout}
                  >
                    <LogOut size={15} />
                    <span>Đăng xuất</span>
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              className="mobile-menu-btn"
              aria-label="Mở menu điều hướng"
              onClick={() => setMobileOpen((v) => !v)}
            >
              {mobileOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </div>
      </header>

      <div className={`mobile-drawer no-print${mobileOpen ? " open" : ""}`}>
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = item.match(pathname);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`nav-link${active ? " active" : ""}`}
              onClick={() => setMobileOpen(false)}
            >
              <Icon size={16} strokeWidth={1.6} />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </div>

      <main className="page-container">{children}</main>

      {pwModalOpen && (
        <div
          className="modal-overlay"
          role="dialog"
          aria-modal="true"
          onClick={() => setPwModalOpen(false)}
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Đổi mật khẩu</h3>
              <button
                type="button"
                className="btn btn-ghost btn-icon-sm"
                onClick={() => setPwModalOpen(false)}
              >
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleChangePassword}>
              <div className="modal-body">
                <div className="field">
                  <label className="field-label" htmlFor="cp-current">
                    Mật khẩu hiện tại
                  </label>
                  <input
                    id="cp-current"
                    type="password"
                    className="input"
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label className="field-label" htmlFor="cp-new">
                    Mật khẩu mới (ít nhất 8 ký tự)
                  </label>
                  <input
                    id="cp-new"
                    type="password"
                    className="input"
                    minLength={8}
                    required
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                  />
                </div>
              </div>
              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setPwModalOpen(false)}
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={pwSaving}
                >
                  {pwSaving ? "Đang lưu…" : "Cập nhật mật khẩu"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
