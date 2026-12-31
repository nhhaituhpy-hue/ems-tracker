"use client";

import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Eye,
  FileEdit,
  Truck,
  XCircle,
} from "lucide-react";
import { formatMilestone, STATUS_LABELS } from "@/lib/format";
import type { ParcelStatus } from "@/lib/types";

function milestoneBadgeClass(milestone: string): string {
  switch ((milestone || "").toLowerCase()) {
    case "delivered":
      return "badge-confirmed";
    case "in_transit":
    case "out_for_delivery":
      return "badge-in_transit";
    case "failed_attempt":
    case "exception":
      return "badge-partial";
    case "expired":
      return "badge-cancelled";
    default:
      return "badge-draft";
  }
}

export function MilestoneBadge({ milestone }: { milestone: string }) {
  return (
    <span className={`badge ${milestoneBadgeClass(milestone)}`}>
      <Truck size={12} strokeWidth={1.8} />
      {formatMilestone(milestone) || "Chưa có dữ liệu"}
    </span>
  );
}

export function StatusBadge({
  status,
  trackingOnly = false,
  isOverdue = false,
  elapsedDays,
}: {
  status: ParcelStatus;
  trackingOnly?: boolean;
  isOverdue?: boolean;
  elapsedDays?: number;
}) {
  if (trackingOnly) {
    return (
      <span style={{ display: "inline-flex", flexDirection: "column", alignItems: "flex-start", gap: 4 }}>
        <span className="badge badge-neutral">
          <Eye size={12} strokeWidth={1.8} />
          Chỉ theo dõi
        </span>
        {status === "cancelled" && <StatusBadge status="cancelled" />}
      </span>
    );
  }

  if (isOverdue && status === "in_transit") {
    return (
      <span className="badge badge-overdue">
        <Clock size={12} strokeWidth={1.8} />
        {elapsedDays ? `Quá hạn ${elapsedDays} ngày` : STATUS_LABELS.overdue}
      </span>
    );
  }

  switch (status) {
    case "draft":
      return (
        <span className="badge badge-draft">
          <FileEdit size={12} strokeWidth={1.8} />
          {STATUS_LABELS.draft}
        </span>
      );
    case "in_transit":
      return (
        <span className="badge badge-in_transit">
          <Truck size={12} strokeWidth={1.8} />
          {STATUS_LABELS.in_transit}
        </span>
      );
    case "confirmed":
      return (
        <span className="badge badge-confirmed">
          <CheckCircle2 size={12} strokeWidth={1.8} />
          {STATUS_LABELS.confirmed}
        </span>
      );
    case "partial":
      return (
        <span className="badge badge-partial">
          <AlertTriangle size={12} strokeWidth={1.8} />
          {STATUS_LABELS.partial}
        </span>
      );
    case "cancelled":
      return (
        <span className="badge badge-cancelled">
          <XCircle size={12} strokeWidth={1.8} />
          {STATUS_LABELS.cancelled}
        </span>
      );
  }
}
