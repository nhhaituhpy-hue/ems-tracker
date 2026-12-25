"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { ImageLightbox } from "./ImageLightbox";

export interface ThumbItem {
  id: string;
  url: string;
  label?: string;
}

export function ThumbnailStrip({
  items,
  size = "sm",
  onRemove,
}: {
  items: ThumbItem[];
  size?: "sm" | "md";
  onRemove?: (id: string) => void;
}) {
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);

  if (items.length === 0) return null;

  return (
    <>
      <div className="thumb-strip">
        {items.map((item, idx) => (
          <div key={item.id} className={`thumb-box ${size}`}>
            <button
              type="button"
              className="thumb-btn"
              title={item.label ? `Xem ảnh: ${item.label}` : "Chạm để xem ảnh lớn"}
              aria-label={item.label ? `Xem ảnh ${item.label}` : "Xem ảnh phóng to"}
              onClick={(e) => {
                e.stopPropagation();
                setLightboxIdx(idx);
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={item.url}
                alt={item.label || "Ảnh thu nhỏ"}
                className="thumb-img"
                loading="lazy"
              />
            </button>
            {onRemove && (
              <button
                type="button"
                className="thumb-del"
                aria-label="Xóa ảnh"
                onClick={(e) => {
                  e.stopPropagation();
                  onRemove(item.id);
                }}
              >
                <X size={11} />
              </button>
            )}
          </div>
        ))}
      </div>

      {lightboxIdx !== null && (
        <ImageLightbox
          images={items.map((i) => ({ url: i.url, label: i.label }))}
          initialIndex={lightboxIdx}
          onClose={() => setLightboxIdx(null)}
        />
      )}
    </>
  );
}
