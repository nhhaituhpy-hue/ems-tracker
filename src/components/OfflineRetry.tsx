"use client";

import React from "react";

export function OfflineRetry() {
  return (
    <button
      type="button"
      className="btn btn-accent"
      onClick={() => window.location.reload()}
    >
      Thử lại
    </button>
  );
}
