"use client";

import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileEdit,
  Truck,
  XCircle,
} from "lucide-react";
import { STATUS_LABELS } from "@/lib/format";
import type { ParcelStatus } from "@/lib/types";

export function StatusBadge({
  status,
  isOverdue = false,
  elapsedDays,
}: {
  status: ParcelStatus;
  isOverdue?: boolean;
  elapsedDays?: number;
}) {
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
