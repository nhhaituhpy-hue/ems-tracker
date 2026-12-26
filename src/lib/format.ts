import type { ParcelStatus, UserRole } from "./types";

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: "Quản trị viên",
  office: "Đội Tổng hợp",
  staff: "Nhân viên (Đài)",
};

export const STATUS_LABELS: Record<ParcelStatus | "overdue", string> = {
  draft: "Chờ gửi",
  in_transit: "Đang vận chuyển",
  overdue: "Quá hạn",
  confirmed: "Đã nhận đủ",
  partial: "Nhận thiếu",
  cancelled: "Đã hủy",
};

export const MILESTONE_LABELS: Record<string, string> = {
  pending: "Chờ lấy hàng",
  info_received: "Đã tiếp nhận",
  in_transit: "Đang vận chuyển",
  out_for_delivery: "Đang phát hàng",
  failed_attempt: "Phát không thành công",
  available_for_pickup: "Chờ nhận tại bưu cục",
  delivered: "Đã giao thành công",
  exception: "Có sự cố",
  expired: "Ngừng theo dõi",
};

export function formatMilestone(milestone: string): string {
  const key = (milestone || "").trim().toLowerCase();
  if (!key) return "";
  return MILESTONE_LABELS[key] || milestone;
}

export function formatDateTimeVN(iso: string | null | undefined): string {
  if (!iso) return "—";
  try {
    return new Intl.DateTimeFormat("vi-VN", {
      timeZone: "Asia/Ho_Chi_Minh",
      hour: "2-digit",
      minute: "2-digit",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour12: false,
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function formatDateVN(iso: string | null | undefined): string {
  if (!iso) return "—";
  try {
    return new Intl.DateTimeFormat("vi-VN", {
      timeZone: "Asia/Ho_Chi_Minh",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function formatCurrencyVND(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || Number.isNaN(amount)) return "—";
  return new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatSenderDisplay(
  senderName?: string | null,
  senderUnit?: string | null
): string {
  const name = (senderName || "").trim();
  const unit = (senderUnit || "").trim();
  if (name && unit) return `${name} (${unit})`;
  return name || unit || "";
}
