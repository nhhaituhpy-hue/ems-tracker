"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { DotsSpinner } from "./DotsSpinner";

function NavigationProgressInner() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [navigating, setNavigating] = useState(false);
  const [showSpinner, setShowSpinner] = useState(false);

  const delayRef = useRef<number | null>(null);
  const safetyRef = useRef<number | null>(null);

  const clearTimers = () => {
    if (delayRef.current !== null) {
      window.clearTimeout(delayRef.current);
      delayRef.current = null;
    }
    if (safetyRef.current !== null) {
      window.clearTimeout(safetyRef.current);
      safetyRef.current = null;
    }
  };

  useEffect(() => {
    clearTimers();
    const raf = window.requestAnimationFrame(() => {
      setNavigating(false);
      setShowSpinner(false);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [pathname, searchParams]);

  useEffect(() => {
    function handleDocumentClick(e: MouseEvent) {
      if (e.defaultPrevented || e.button !== 0) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;

      const target = e.target as Element | null;
      const anchor = target?.closest?.("a");
      if (!anchor) return;

      const rawHref = anchor.getAttribute("href");
      if (!rawHref || !rawHref.startsWith("/")) return;
      if (anchor.hasAttribute("download")) return;
      if (anchor.target && anchor.target !== "_self") return;

      let nextUrl: URL;
      try {
        nextUrl = new URL(rawHref, window.location.origin);
      } catch {
        return;
      }
      if (nextUrl.origin !== window.location.origin) return;
      if (nextUrl.pathname === pathname) return;

      clearTimers();
      setNavigating(true);
      delayRef.current = window.setTimeout(() => {
        setShowSpinner(true);
      }, 90);
      safetyRef.current = window.setTimeout(() => {
        setNavigating(false);
        setShowSpinner(false);
      }, 8000);
    }

    document.addEventListener("click", handleDocumentClick, true);
    return () => {
      document.removeEventListener("click", handleDocumentClick, true);
      clearTimers();
    };
  }, [pathname]);

  if (!navigating && !showSpinner) return null;

  return (
    <>
      {navigating && <div className="nav-loading-bar" aria-hidden="true" />}
      {showSpinner && (
        <div className="nav-loading-overlay" aria-live="polite">
          <DotsSpinner size="md" />
        </div>
      )}
    </>
  );
}

export function NavigationProgress() {
  return (
    <Suspense fallback={null}>
      <NavigationProgressInner />
    </Suspense>
  );
}
