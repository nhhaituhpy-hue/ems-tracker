"use client";

import React from "react";

const DOTS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

export function DotsSpinner({
  size = "md",
  label,
}: {
  size?: "sm" | "md" | "lg";
  label?: string;
}) {
  return (
    <div
      className={`dots-spinner dots-spinner-${size}`}
      role="status"
      aria-label={label || "Đang tải"}
    >
      <div className="dots-spinner-ring" aria-hidden="true">
        {DOTS.map((i) => (
          <span
            key={i}
            className="dots-spinner-dot"
            style={{ "--i": i } as React.CSSProperties}
          />
        ))}
      </div>
      {label && <span className="dots-spinner-label">{label}</span>}
    </div>
  );
}
