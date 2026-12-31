export type UserRole = "admin" | "office" | "staff";

export type ParcelStatus =
  | "draft"
  | "in_transit"
  | "confirmed"
  | "partial"
  | "cancelled";

export type ConfirmMethod = "qr" | "manual";

export type AttachmentKind =
  | "parcel_overview"
  | "item_reference"
  | "shipping_receipt"
  | "confirm_proof";

export type WebhookEventType =
  | "parcel.created"
  | "parcel.shipped"
  | "parcel.delivered"
  | "parcel.confirmed"
  | "parcel.confirmed_partial"
  | "parcel.overdue"
  | "parcel.cancelled"
  | "webhook.test";

export interface PublicUser {
  id: string;
  username: string;
  displayName: string;
  unit: string;
  email: string;
  role: UserRole;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AttachmentDTO {
  id: string;
  parcelId: string;
  parcelItemId: string | null;
  kind: AttachmentKind;
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
  url: string;
}

export interface ParcelItemDTO {
  id: string;
  parcelId: string;
  sortOrder: number;
  title: string;
  quantity: number;
  note: string;
  isChecked: boolean;
  checkedNote: string;
  attachments: AttachmentDTO[];
}

export interface ParcelEventDTO {
  id: string;
  parcelId: string;
  eventType: string;
  actorName: string;
  summary: string;
  meta: Record<string, unknown> | null;
  createdAt: string;
}

export interface ParcelSummaryDTO {
  id: string;
  code: string;
  title: string;
  senderName: string;
  senderUnit: string;
  recipientDept: string;
  recipientContact: string;
  status: ParcelStatus;
  trackingOnly: boolean;
  trackingMilestone: string;
  trackingNumber: string;
  carrier: string;
  shippingFee: number | null;
  sentAt: string | null;
  overdueDays: number;
  isOverdue: boolean;
  elapsedDays: number;
  itemCount: number;
  checkedCount: number;
  confirmedAt: string | null;
  confirmedByName: string;
  confirmedByDept: string;
  confirmMethod: ConfirmMethod | null;
  trackingUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ParcelTrackingEvent {
  status: string;
  datetime: string;
  location: string;
  milestone: string;
}

export interface ParcelDetailDTO extends ParcelSummaryDTO {
  senderPhone: string;
  senderAddress: string;
  recipientPhone: string;
  recipientAddress: string;
  notes: string;
  overdueNotifiedAt: string | null;
  confirmToken: string;
  confirmUrl: string;
  qrSvg: string;
  tokenRevokedAt: string | null;
  confirmNote: string;
  confirmIp: string;
  createdBy: string | null;
  createdByName: string;
  trackingStatusCode: string;
  trackingEvents: ParcelTrackingEvent[];
  trackingCheckedAt: string | null;
  trackingTrackerId: string;
  /** Admin detail only; a slot name, never the API key. */
  trackingAccount?: "" | "primary" | "backup" | "backup2";
  items: ParcelItemDTO[];
  overviewAttachments: AttachmentDTO[];
  receiptAttachments: AttachmentDTO[];
  proofAttachments: AttachmentDTO[];
  events: ParcelEventDTO[];
}

export interface LogbookParcelItem {
  title: string;
  quantity: number;
  isChecked: boolean;
}

export interface LogbookParcelRow extends ParcelSummaryDTO {
  items: LogbookParcelItem[];
  groupDateKey: string;
  groupTimestamp: string;
}

export interface LogbookUnitGroup {
  unitName: string;
  parcelCount: number;
  confirmedCount: number;
  partialCount: number;
  pendingCount: number;
  parcels: LogbookParcelRow[];
}

export interface LogbookDayGroup {
  dateKey: string;
  dateLabel: string;
  weekdayLabel: string;
  totalParcels: number;
  unitCount: number;
  confirmedCount: number;
  partialCount: number;
  pendingCount: number;
  units: LogbookUnitGroup[];
}

export interface LogbookUnitBreakdown {
  unitName: string;
  total: number;
  confirmed: number;
  partial: number;
  pending: number;
}

export interface LogbookResponse {
  scope: "all" | "unit";
  scopeLabel: string;
  dateField: "activity" | "confirmed";
  summary: {
    totalParcels: number;
    totalDays: number;
    totalUnits: number;
    confirmedCount: number;
    partialCount: number;
    inTransitCount: number;
    overdueCount: number;
    draftCount: number;
  };
  availableUnits: string[];
  unitBreakdown: LogbookUnitBreakdown[];
  days: LogbookDayGroup[];
}

export interface ChecklistTemplateItem {
  title: string;
  quantity: number;
  note?: string;
}

export interface ChecklistTemplateDTO {
  id: string;
  name: string;
  description: string;
  items: ChecklistTemplateItem[];
  createdAt: string;
  updatedAt: string;
}

export interface AppSettingsDTO {
  appUrl: string;
  webhookUrl: string;
  webhookSecret: string;
  webhookEvents: WebhookEventType[];
  defaultOverdueDays: number;
  overdueBusinessDaysOnly: boolean;
  defaultSenderName: string;
  defaultSenderUnit: string;
  defaultSenderPhone: string;
  defaultSenderAddress: string;
  defaultRecipientDept: string;
  defaultRecipientPhone: string;
  defaultRecipientAddress: string;
}

export interface ParcelDefaultsDTO {
  defaultOverdueDays: number;
  defaultSenderName: string;
  defaultSenderUnit: string;
  defaultSenderPhone: string;
  defaultSenderAddress: string;
  defaultRecipientDept: string;
  defaultRecipientPhone: string;
  defaultRecipientAddress: string;
}

export interface WebhookDeliveryDTO {
  id: string;
  parcelId: string | null;
  eventType: string;
  targetUrl: string;
  payloadJson: string;
  status: "success" | "failed";
  httpStatus: number | null;
  responseBody: string;
  errorMessage: string;
  durationMs: number;
  createdAt: string;
}

export interface PublicConfirmActiveResponse {
  state: "active";
  parcel: {
    code: string;
    title: string;
    senderName: string;
    senderUnit: string;
    recipientDept: string;
    trackingNumber: string;
    carrier: string;
    sentAt: string | null;
    createdAt: string;
  };
  items: Array<{
    id: string;
    sortOrder: number;
    title: string;
    quantity: number;
    note: string;
    attachments: Array<{
      id: string;
      originalFilename: string;
      url: string;
    }>;
  }>;
}

export interface PublicConfirmDoneResponse {
  state: "already_confirmed";
  code: string;
  status: "confirmed" | "partial";
  confirmedAt: string;
  confirmedByName: string;
  confirmedByDept: string;
  confirmMethod: ConfirmMethod;
  checkedCount?: number;
  totalCount?: number;
  webhookStatus?: "sent" | "failed" | "disabled";
}

export interface PublicConfirmCancelledResponse {
  state: "cancelled";
  code: string;
}

export type PublicConfirmResponse =
  | PublicConfirmActiveResponse
  | PublicConfirmDoneResponse
  | PublicConfirmCancelledResponse;

export interface PublicStatusResponse {
  code: string;
  title: string;
  status: ParcelStatus;
  trackingOnly: boolean;
  trackingMilestone: string;
  isOverdue: boolean;
  elapsedDays: number;
  overdueDays: number;
  senderDisplay: string;
  recipientDept: string;
  trackingNumber: string;
  carrier: string;
  trackingUrl: string | null;
  sentAt: string | null;
  confirmedAt: string | null;
  confirmedByName: string;
  confirmedByDept: string;
  confirmMethod: ConfirmMethod | null;
  createdAt: string;
  totalCount: number;
  checkedCount: number;
  items: Array<{
    title: string;
    quantity: number;
    isChecked: boolean;
  }>;
}
