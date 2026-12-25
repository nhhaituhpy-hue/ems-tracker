"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, X, ZoomIn, ZoomOut } from "lucide-react";

export interface LightboxImageItem {
  url: string;
  label?: string;
}

export function ImageLightbox({
  images,
  initialIndex = 0,
  onClose,
}: {
  images: LightboxImageItem[];
  initialIndex?: number;
  onClose: () => void;
}) {
  const [index, setIndex] = useState(
    Math.min(Math.max(0, initialIndex), Math.max(0, images.length - 1))
  );
  const [zoomed, setZoomed] = useState(false);

  const current = images[index];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowLeft" && images.length > 1) {
        setZoomed(false);
        setIndex((i) => (i - 1 + images.length) % images.length);
      }
      if (e.key === "ArrowRight" && images.length > 1) {
        setZoomed(false);
        setIndex((i) => (i + 1) % images.length);
      }
    };
    window.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [images.length, onClose]);

  if (!current) return null;

  return (
    <div
      className="lightbox-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Xem ảnh phóng to"
      onClick={onClose}
    >
      <div className="lightbox-topbar" onClick={(e) => e.stopPropagation()}>
        <div>
          {current.label || "Ảnh đính kèm"}
          {images.length > 1 ? ` (${index + 1}/${images.length})` : ""}
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button
            type="button"
            className="lightbox-icon-btn"
            aria-label={zoomed ? "Thu nhỏ ảnh" : "Phóng to ảnh"}
            onClick={() => setZoomed((z) => !z)}
          >
            {zoomed ? <ZoomOut size={18} /> : <ZoomIn size={18} />}
          </button>
          <button
            type="button"
            className="lightbox-icon-btn"
            aria-label="Đóng xem ảnh"
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </div>
      </div>

      {images.length > 1 && (
        <>
          <button
            type="button"
            className="lightbox-nav-btn prev"
            aria-label="Ảnh trước"
            onClick={(e) => {
              e.stopPropagation();
              setZoomed(false);
              setIndex((i) => (i - 1 + images.length) % images.length);
            }}
          >
            <ChevronLeft size={20} />
          </button>
          <button
            type="button"
            className="lightbox-nav-btn next"
            aria-label="Ảnh tiếp theo"
            onClick={(e) => {
              e.stopPropagation();
              setZoomed(false);
              setIndex((i) => (i + 1) % images.length);
            }}
          >
            <ChevronRight size={20} />
          </button>
        </>
      )}

      <div className="lightbox-stage" onClick={(e) => e.stopPropagation()}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={current.url}
          alt={current.label || "Ảnh tài liệu"}
          className={`lightbox-img${zoomed ? " zoomed" : ""}`}
          onClick={() => setZoomed((z) => !z)}
        />
      </div>
    </div>
  );
}
