"use client";

import React, { useEffect, useState } from "react";
import { Download, X } from "lucide-react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  const media = window.matchMedia("(display-mode: standalone)").matches;
  const iosStandalone =
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;
  return media || iosStandalone;
}

export function PwaInstallPrompt() {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [showIosHint, setShowIosHint] = useState(false);

  useEffect(() => {
    if (isStandalone()) return;

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setDeferredPrompt(null);
      setShowIosHint(false);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);

    const ua = window.navigator.userAgent;
    const isIos = /iPad|iPhone|iPod/.test(ua);
    const isSafari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);
    if (isIos && isSafari) {
      try {
        const dismissed = localStorage.getItem("ems_pwa_ios_hint_dismissed");
        if (!dismissed) setShowIosHint(true);
      } catch {
        // storage unavailable in private mode
      }
    }

    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  async function handleInstall() {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    try {
      await deferredPrompt.userChoice;
    } finally {
      setDeferredPrompt(null);
    }
  }

  function dismissIosHint() {
    setShowIosHint(false);
    try {
      localStorage.setItem("ems_pwa_ios_hint_dismissed", "1");
    } catch {
      // ignore
    }
  }

  if (deferredPrompt) {
    return (
      <div className="pwa-install-bar">
        <button type="button" className="btn btn-accent btn-sm" onClick={handleInstall}>
          <Download size={14} strokeWidth={1.8} />
          Cài đặt ứng dụng
        </button>
      </div>
    );
  }

  if (showIosHint) {
    return (
      <div className="pwa-install-bar pwa-install-hint">
        <span>
          Thêm vào MH chính: bấm <strong>Chia sẻ</strong> → <strong>Thêm vào MH chính</strong>
        </span>
        <button
          type="button"
          className="btn btn-ghost btn-icon-sm"
          aria-label="Đóng"
          onClick={dismissIosHint}
        >
          <X size={14} strokeWidth={1.8} />
        </button>
      </div>
    );
  }

  return null;
}
