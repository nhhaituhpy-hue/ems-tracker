import crypto from "crypto";
import QRCode from "qrcode";
import { canAccessParcel, canViewAllParcels } from "./auth";
import { getDb, TRACKING_KEY_SQL } from "./db";
import { getSettings, resolveAppBaseUrl } from "./settings";
import type {
  AttachmentDTO,
  AttachmentKind,
  ConfirmMethod,
  LogbookDayGroup,
  LogbookParcelItem,
  LogbookParcelRow,
  LogbookResponse,
  LogbookUnitBreakdown,
  LogbookUnitGroup,
  ParcelDetailDTO,
  ParcelEventDTO,
  ParcelItemDTO,
  ParcelStatus,
  ParcelSummaryDTO,
  ParcelTrackingEvent,
  PublicUser,
} from "./types";

function parseTrackingEvents(raw: string | null | undefined): ParcelTrackingEvent[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((e) => e && typeof e === "object")
      .map((e) => ({
        status: String((e as Record<string, unknown>).status || ""),
        datetime: String((e as Record<string, unknown>).datetime || ""),
        location: String((e as Record<string, unknown>).location || ""),
        milestone: String((e as Record<string, unknown>).milestone || ""),
      }));
  } catch {
    return [];
  }
}

function getCurrentYearVN(): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
  }).formatToParts(new Date());
  const yr = parts.find((p) => p.type === "year")?.value;
  return yr ? Number.parseInt(yr, 10) : new Date().getFullYear();
}

export function generateConfirmToken(): string {
  return crypto.randomBytes(32).toString("base64url");
}

export function generateStatusToken(): string {
  return crypto.randomBytes(24).toString("base64url");
}

export function normalizeTrackingNumber(number: string): string {
  return number.toUpperCase().replace(/\s+/g, "");
}

// Called inside the same IMMEDIATE transaction as the write. Only identify
// the conflicting parcel when the caller has permission to see it.
export function trackingConflict(number: string, user: PublicUser, id: string): string | null {
  if (!number) return null;
  const owner = getDb()
    .prepare(
      `SELECT code, created_by, sender_unit FROM parcels
       WHERE ${TRACKING_KEY_SQL} <> '' AND ${TRACKING_KEY_SQL} = ? AND id <> ?`
    )
    .get(number, id) as { code: string; created_by: string | null; sender_unit: string } | undefined;
  if (!owner) return null;
  return canAccessParcel(user, owner)
    ? `Mã vận đơn này đã thuộc hồ sơ ${owner.code}. Vui lòng kiểm tra lại.`
    : "Mã vận đơn này đã thuộc một hồ sơ khác. Vui lòng liên hệ quản trị viên.";
}

export function generateParcelCode(): string {
  const db = getDb();
  const year = getCurrentYearVN();
  const prefix = `EMS-${year}-`;
  const row = db
    .prepare(
      `SELECT code FROM parcels
       WHERE code LIKE ?
       ORDER BY code DESC
       LIMIT 1`
    )
    .get(`${prefix}%`) as { code: string } | undefined;

  let nextNum = 1;
  if (row?.code) {
    const suffix = row.code.slice(prefix.length);
    const parsed = Number.parseInt(suffix, 10);
    if (Number.isFinite(parsed) && parsed >= 1) {
      nextNum = parsed + 1;
    }
  }
  return `${prefix}${String(nextNum).padStart(4, "0")}`;
}

export function buildTrackingUrl(
  trackingNumber: string,
  carrier = "EMS"
): string | null {
  const code = trackingNumber.trim();
  if (!code) return null;
  const normalizedCarrier = carrier.trim().toUpperCase();
  if (normalizedCarrier.includes("VIETTEL")) {
    return `https://viettelpost.com.vn/tra-cuu-hanh-trinh-don/?id=${encodeURIComponent(code)}`;
  }
  if (normalizedCarrier.includes("GHTK")) {
    return `https://i.ghtk.vn/${encodeURIComponent(code)}`;
  }
  return `https://ems.com.vn/tra-cuu/tra-cuu-buu-gui?code=${encodeURIComponent(code)}`;
}

/**
 * Counts elapsed days between sentAt and now.
 * When businessDaysOnly is true, counts Mon–Fri intervals in Asia/Ho_Chi_Minh timezone.
 */
export function computeElapsedDays(
  sentAt: string | null | undefined,
  businessDaysOnly: boolean,
  now: Date = new Date()
): number {
  if (!sentAt) return 0;
  const start = new Date(sentAt);
  if (Number.isNaN(start.getTime())) return 0;
  if (now.getTime() <= start.getTime()) return 0;

  if (!businessDaysOnly) {
    return Math.floor((now.getTime() - start.getTime()) / (24 * 60 * 60 * 1000));
  }

  // Convert both dates to VN calendar day numbers
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const startParts = fmt.format(start).split("-").map(Number);
  const endParts = fmt.format(now).split("-").map(Number);
  const cursor = new Date(
    Date.UTC(startParts[0], startParts[1] - 1, startParts[2])
  );
  const endDay = new Date(
    Date.UTC(endParts[0], endParts[1] - 1, endParts[2])
  );

  let days = 0;
  while (cursor.getTime() < endDay.getTime()) {
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    const dow = cursor.getUTCDay();
    if (dow !== 0 && dow !== 6) {
      days += 1;
    }
  }
  return days;
}

export function isParcelOverdue(
  parcel: { status: ParcelStatus; sent_at: string | null; overdue_days: number; tracking_only?: number },
  businessDaysOnly: boolean,
  now: Date = new Date()
): { isOverdue: boolean; elapsedDays: number } {
  if (parcel.tracking_only || parcel.status !== "in_transit" || !parcel.sent_at) {
    return { isOverdue: false, elapsedDays: 0 };
  }
  const elapsedDays = computeElapsedDays(parcel.sent_at, businessDaysOnly, now);
  return {
    isOverdue: elapsedDays >= parcel.overdue_days,
    elapsedDays,
  };
}

export function logParcelEvent(
  parcelId: string,
  eventType: string,
  actorName: string,
  summary: string,
  meta?: Record<string, unknown>
): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO parcel_events (id, parcel_id, event_type, actor_name, summary, meta_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    crypto.randomUUID(),
    parcelId,
    eventType,
    actorName,
    summary,
    meta ? JSON.stringify(meta) : null,
    new Date().toISOString()
  );
}

interface RawParcelRow {
  id: string;
  code: string;
  title: string;
  sender_name: string;
  sender_unit: string;
  sender_phone: string;
  sender_address: string;
  recipient_dept: string;
  recipient_contact: string;
  recipient_phone: string;
  recipient_address: string;
  notes: string;
  status: ParcelStatus;
  tracking_only: number;
  tracking_number: string;
  carrier: string;
  tracking_milestone: string;
  tracking_status_code: string;
  tracking_events_json: string;
  tracking_checked_at: string | null;
  tracking_tracker_id: string;
  tracking_account: NonNullable<ParcelDetailDTO["trackingAccount"]>;
  shipping_fee: number | null;
  sent_at: string | null;
  overdue_days: number;
  overdue_notified_at: string | null;
  confirm_token: string;
  status_token: string;
  token_revoked_at: string | null;
  confirmed_at: string | null;
  confirmed_by_name: string;
  confirmed_by_dept: string;
  confirm_method: ConfirmMethod | null;
  confirm_note: string;
  confirm_ip: string;
  confirm_user_agent: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  item_count?: number;
  checked_count?: number;
  created_by_name?: string;
}

interface RawAttachmentRow {
  id: string;
  parcel_id: string;
  parcel_item_id: string | null;
  kind: AttachmentKind;
  storage_filename: string;
  original_filename: string;
  mime_type: string;
  size_bytes: number;
  created_at: string;
}

interface RawItemRow {
  id: string;
  parcel_id: string;
  sort_order: number;
  title: string;
  quantity: number;
  note: string;
  is_checked: number;
  checked_note: string;
}

interface RawEventRow {
  id: string;
  parcel_id: string;
  event_type: string;
  actor_name: string;
  summary: string;
  meta_json: string | null;
  created_at: string;
}

function mapAttachment(row: RawAttachmentRow): AttachmentDTO {
  return {
    id: row.id,
    parcelId: row.parcel_id,
    parcelItemId: row.parcel_item_id,
    kind: row.kind,
    originalFilename: row.original_filename,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    createdAt: row.created_at,
    url: `/api/attachments/${row.id}`,
  };
}

export async function generateQrSvg(url: string): Promise<string> {
  return QRCode.toString(url, {
    type: "svg",
    margin: 1,
    errorCorrectionLevel: "M",
    color: {
      dark: "#18181b",
      light: "#ffffff",
    },
  });
}

const UNSPECIFIED_UNIT = "Chưa gắn đơn vị";

function toDateKeyVN(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

function formatDayLabels(dateKey: string): {
  dateLabel: string;
  weekdayLabel: string;
} {
  const [y, m, d] = dateKey.split("-").map(Number);
  if (!y || !m || !d) return { dateLabel: dateKey, weekdayLabel: "" };
  const dateObj = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const weekdayLabel = new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    weekday: "long",
  }).format(dateObj);
  return {
    dateLabel: `${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}/${y}`,
    weekdayLabel,
  };
}

function normalizeUnit(unit: string | null | undefined): string {
  const trimmed = (unit || "").trim();
  return trimmed || UNSPECIFIED_UNIT;
}

export function listParcels(
  filters: {
    status?: string;
    q?: string;
    from?: string;
    to?: string;
    overdueOnly?: boolean;
    unit?: string;
    dateField?: "activity" | "confirmed";
  },
  viewer?: PublicUser
): {
  parcels: ParcelSummaryDTO[];
  counts: {
    all: number;
    draft: number;
    tracking_only: number;
    in_transit: number;
    overdue: number;
    confirmed: number;
    partial: number;
    cancelled: number;
  };
} {
  const db = getDb();
  const settings = getSettings();

  const rawRows = db
    .prepare(
      `SELECT p.*,
              (SELECT COUNT(*) FROM parcel_items pi WHERE pi.parcel_id = p.id) AS item_count,
              (SELECT COUNT(*) FROM parcel_items pi WHERE pi.parcel_id = p.id AND pi.is_checked = 1) AS checked_count
       FROM parcels p
       ORDER BY p.created_at DESC`
    )
    .all() as RawParcelRow[];

  const rows =
    viewer && !canViewAllParcels(viewer)
      ? rawRows.filter((row) => canAccessParcel(viewer, row))
      : rawRows;

  const allSummaries: ParcelSummaryDTO[] = rows.map((row) => {
    const overdue = isParcelOverdue(row, settings.overdueBusinessDaysOnly);
    return {
      id: row.id,
      code: row.code,
      title: row.title,
      senderName: row.sender_name,
      senderUnit: row.sender_unit || "",
      recipientDept: row.recipient_dept,
      recipientContact: row.recipient_contact,
      status: row.status,
      trackingOnly: !!row.tracking_only,
      trackingMilestone: row.tracking_milestone || "",
      trackingNumber: row.tracking_number,
      carrier: row.carrier,
      shippingFee: row.shipping_fee,
      sentAt: row.sent_at,
      overdueDays: row.overdue_days,
      isOverdue: overdue.isOverdue,
      elapsedDays: overdue.elapsedDays,
      itemCount: Number(row.item_count ?? 0),
      checkedCount: Number(row.checked_count ?? 0),
      confirmedAt: row.confirmed_at,
      confirmedByName: row.confirmed_by_name,
      confirmedByDept: row.confirmed_by_dept,
      confirmMethod: row.confirm_method,
      trackingUrl: buildTrackingUrl(row.tracking_number, row.carrier),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  });

  const counts = {
    all: allSummaries.length,
    draft: 0,
    tracking_only: 0,
    in_transit: 0,
    overdue: 0,
    confirmed: 0,
    partial: 0,
    cancelled: 0,
  };
  for (const p of allSummaries) {
    if (p.trackingOnly && p.status !== "cancelled") counts.tracking_only += 1;
    else counts[p.status] += 1;
    if (p.isOverdue) counts.overdue += 1;
  }

  const qLower = filters.q?.trim().toLowerCase() || "";
  const unitFilter = (filters.unit || "").trim();
  const dateField = filters.dateField === "confirmed" ? "confirmed" : "activity";
  const fromMs = filters.from
    ? Date.parse(
        filters.from.length === 10
          ? `${filters.from}T00:00:00.000+07:00`
          : filters.from
      )
    : NaN;
  const toMs = filters.to
    ? Date.parse(
        filters.to.length === 10
          ? `${filters.to}T23:59:59.999+07:00`
          : filters.to
      )
    : NaN;

  const filtered = allSummaries.filter((p) => {
    if (filters.overdueOnly && !p.isOverdue) return false;
    if (filters.status && filters.status !== "all") {
      if (filters.status === "overdue") {
        if (!p.isOverdue) return false;
      } else if (p.trackingOnly && p.status !== "cancelled") {
        if (filters.status !== "tracking_only") return false;
      } else if (p.status !== filters.status) {
        return false;
      }
    }
    if (unitFilter && unitFilter !== "all") {
      if (normalizeUnit(p.senderUnit).toLowerCase() !== unitFilter.toLowerCase()) {
        return false;
      }
    }
    if (qLower) {
      const hay = [
        p.code,
        p.title,
        p.trackingNumber,
        p.senderName,
        p.senderUnit,
        p.recipientDept,
        p.recipientContact,
        p.confirmedByName,
      ]
        .join(" ")
        .toLowerCase();
      if (!hay.includes(qLower)) return false;
    }

    if (dateField === "confirmed") {
      if (!p.confirmedAt) return false;
      const targetMs = Date.parse(p.confirmedAt);
      if (!Number.isNaN(fromMs) && targetMs < fromMs) return false;
      if (!Number.isNaN(toMs) && targetMs > toMs) return false;
    } else {
      const targetMs = Date.parse(p.sentAt || p.createdAt);
      if (!Number.isNaN(fromMs) && targetMs < fromMs) return false;
      if (!Number.isNaN(toMs) && targetMs > toMs) return false;
    }
    return true;
  });

  return { parcels: filtered, counts };
}

export function listLogbook(
  filters: {
    dateField?: "activity" | "confirmed";
    unit?: string;
    status?: string;
    q?: string;
    from?: string;
    to?: string;
  },
  viewer: PublicUser
): LogbookResponse {
  const dateField = filters.dateField === "confirmed" ? "confirmed" : "activity";
  const scope = canViewAllParcels(viewer) ? "all" : "unit";
  const scopeLabel =
    scope === "all"
      ? "Toàn bộ các đài / đơn vị gửi về"
      : viewer.unit.trim()
        ? `Đơn vị: ${viewer.unit.trim()}`
        : `Tài khoản: ${viewer.displayName}`;

  // First query without single-unit filter so station switcher pills stay visible
  const { parcels: scoped } = listParcels(
    {
      dateField,
      status: filters.status,
      q: filters.q,
      from: filters.from,
      to: filters.to,
      unit: "all",
    },
    viewer
  );

  const allScopedFiltered = scoped.filter((p) => !p.trackingOnly);
  const breakdownMap = new Map<string, LogbookUnitBreakdown>();
  for (const p of allScopedFiltered) {
    const unitName = normalizeUnit(p.senderUnit);
    let entry = breakdownMap.get(unitName);
    if (!entry) {
      entry = { unitName, total: 0, confirmed: 0, partial: 0, pending: 0 };
      breakdownMap.set(unitName, entry);
    }
    entry.total += 1;
    if (p.status === "confirmed") entry.confirmed += 1;
    else if (p.status === "partial") entry.partial += 1;
    else if (p.status === "draft" || p.status === "in_transit") entry.pending += 1;
  }

  const unitBreakdown = Array.from(breakdownMap.values()).sort(
    (a, b) => b.total - a.total || a.unitName.localeCompare(b.unitName, "vi")
  );
  const availableUnits = unitBreakdown.map((u) => u.unitName);

  const selectedUnit = (filters.unit || "all").trim();
  const displayParcels =
    selectedUnit && selectedUnit !== "all"
      ? allScopedFiltered.filter(
          (p) => normalizeUnit(p.senderUnit).toLowerCase() === selectedUnit.toLowerCase()
        )
      : allScopedFiltered;

  // Fetch checklist items for all displayed parcels in a single query
  const itemsByParcel = new Map<string, LogbookParcelItem[]>();
  if (displayParcels.length > 0) {
    const db = getDb();
    const placeholders = displayParcels.map(() => "?").join(",");
    const itemRows = db
      .prepare(
        `SELECT parcel_id, title, quantity, is_checked
         FROM parcel_items
         WHERE parcel_id IN (${placeholders})
         ORDER BY sort_order ASC, rowid ASC`
      )
      .all(...displayParcels.map((p) => p.id)) as Array<{
      parcel_id: string;
      title: string;
      quantity: number;
      is_checked: number;
    }>;

    for (const r of itemRows) {
      const list = itemsByParcel.get(r.parcel_id) || [];
      list.push({
        title: r.title,
        quantity: r.quantity,
        isChecked: r.is_checked === 1,
      });
      itemsByParcel.set(r.parcel_id, list);
    }
  }

  // Group parcels by Vietnam day -> senderUnit
  const dayMap = new Map<string, Map<string, LogbookParcelRow[]>>();
  for (const p of displayParcels) {
    const ts =
      dateField === "confirmed"
        ? p.confirmedAt || p.updatedAt
        : p.sentAt || p.createdAt;
    const dateKey = toDateKeyVN(ts);
    const unitName = normalizeUnit(p.senderUnit);

    let unitsInDay = dayMap.get(dateKey);
    if (!unitsInDay) {
      unitsInDay = new Map<string, LogbookParcelRow[]>();
      dayMap.set(dateKey, unitsInDay);
    }
    const list = unitsInDay.get(unitName) || [];
    list.push({
      ...p,
      items: itemsByParcel.get(p.id) || [],
      groupDateKey: dateKey,
      groupTimestamp: ts,
    });
    unitsInDay.set(unitName, list);
  }

  const days: LogbookDayGroup[] = Array.from(dayMap.entries())
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([dateKey, unitsInDay]) => {
      const { dateLabel, weekdayLabel } = formatDayLabels(dateKey);
      const units: LogbookUnitGroup[] = Array.from(unitsInDay.entries())
        .sort((a, b) => a[0].localeCompare(b[0], "vi"))
        .map(([unitName, parcelRows]) => {
          parcelRows.sort((a, b) =>
            b.groupTimestamp.localeCompare(a.groupTimestamp)
          );
          let confirmedCount = 0;
          let partialCount = 0;
          let pendingCount = 0;
          for (const pr of parcelRows) {
            if (pr.status === "confirmed") confirmedCount += 1;
            else if (pr.status === "partial") partialCount += 1;
            else if (pr.status === "draft" || pr.status === "in_transit") {
              pendingCount += 1;
            }
          }
          return {
            unitName,
            parcelCount: parcelRows.length,
            confirmedCount,
            partialCount,
            pendingCount,
            parcels: parcelRows,
          };
        });

      const totalParcels = units.reduce((acc, u) => acc + u.parcelCount, 0);
      const confirmedCount = units.reduce((acc, u) => acc + u.confirmedCount, 0);
      const partialCount = units.reduce((acc, u) => acc + u.partialCount, 0);
      const pendingCount = units.reduce((acc, u) => acc + u.pendingCount, 0);

      return {
        dateKey,
        dateLabel,
        weekdayLabel,
        totalParcels,
        unitCount: units.length,
        confirmedCount,
        partialCount,
        pendingCount,
        units,
      };
    });

  const summary = {
    totalParcels: displayParcels.length,
    totalDays: days.length,
    totalUnits: new Set(displayParcels.map((p) => normalizeUnit(p.senderUnit)))
      .size,
    confirmedCount: displayParcels.filter((p) => p.status === "confirmed")
      .length,
    partialCount: displayParcels.filter((p) => p.status === "partial").length,
    inTransitCount: displayParcels.filter((p) => p.status === "in_transit")
      .length,
    overdueCount: displayParcels.filter((p) => p.isOverdue).length,
    draftCount: displayParcels.filter((p) => p.status === "draft").length,
  };

  return {
    scope,
    scopeLabel,
    dateField,
    summary,
    availableUnits,
    unitBreakdown,
    days,
  };
}

export async function getParcelDetail(
  id: string,
  requestUrl?: string,
  viewerRole?: PublicUser["role"]
): Promise<ParcelDetailDTO | null> {
  const db = getDb();
  const settings = getSettings();

  const row = db
    .prepare(
      `SELECT p.*, u.display_name AS created_by_name
       FROM parcels p
       LEFT JOIN users u ON u.id = p.created_by
       WHERE p.id = ?`
    )
    .get(id) as RawParcelRow | undefined;

  if (!row) return null;

  const itemRows = db
    .prepare(
      `SELECT * FROM parcel_items
       WHERE parcel_id = ?
       ORDER BY sort_order ASC, rowid ASC`
    )
    .all(id) as RawItemRow[];

  const attRows = db
    .prepare(
      `SELECT * FROM attachments
       WHERE parcel_id = ?
       ORDER BY created_at ASC`
    )
    .all(id) as RawAttachmentRow[];

  const eventRows = db
    .prepare(
      `SELECT * FROM parcel_events
       WHERE parcel_id = ?
       ORDER BY created_at DESC`
    )
    .all(id) as RawEventRow[];

  const attachments = attRows.map(mapAttachment);
  const itemAttMap = new Map<string, AttachmentDTO[]>();
  const overviewAttachments: AttachmentDTO[] = [];
  const receiptAttachments: AttachmentDTO[] = [];
  const proofAttachments: AttachmentDTO[] = [];

  for (const att of attachments) {
    if (att.kind === "item_reference" && att.parcelItemId) {
      const list = itemAttMap.get(att.parcelItemId) || [];
      list.push(att);
      itemAttMap.set(att.parcelItemId, list);
    } else if (att.kind === "parcel_overview") {
      overviewAttachments.push(att);
    } else if (att.kind === "shipping_receipt") {
      receiptAttachments.push(att);
    } else if (att.kind === "confirm_proof") {
      proofAttachments.push(att);
    }
  }

  const items: ParcelItemDTO[] = itemRows.map((it) => ({
    id: it.id,
    parcelId: it.parcel_id,
    sortOrder: it.sort_order,
    title: it.title,
    quantity: it.quantity,
    note: it.note,
    isChecked: it.is_checked === 1,
    checkedNote: it.checked_note,
    attachments: itemAttMap.get(it.id) || [],
  }));

  const events: ParcelEventDTO[] = eventRows.map((ev) => {
    let meta: Record<string, unknown> | null = null;
    if (ev.meta_json) {
      try {
        meta = JSON.parse(ev.meta_json);
      } catch {
        meta = null;
      }
    }
    return {
      id: ev.id,
      parcelId: ev.parcel_id,
      eventType: ev.event_type,
      actorName: ev.actor_name,
      summary: ev.summary,
      meta,
      createdAt: ev.created_at,
    };
  });

  const overdue = isParcelOverdue(row, settings.overdueBusinessDaysOnly);
  const baseUrl = resolveAppBaseUrl(requestUrl);
  const confirmUrl = row.tracking_only ? "" : `${baseUrl}/c/${row.confirm_token}`;
  const qrSvg = confirmUrl ? await generateQrSvg(confirmUrl) : "";

  return {
    id: row.id,
    code: row.code,
    title: row.title,
    senderName: row.sender_name,
    senderUnit: row.sender_unit || "",
    senderPhone: row.sender_phone,
    senderAddress: row.sender_address,
    recipientDept: row.recipient_dept,
    recipientContact: row.recipient_contact,
    recipientPhone: row.recipient_phone,
    recipientAddress: row.recipient_address,
    notes: row.notes,
    status: row.status,
    trackingOnly: !!row.tracking_only,
    trackingNumber: row.tracking_number,
    carrier: row.carrier,
    shippingFee: row.shipping_fee,
    sentAt: row.sent_at,
    overdueDays: row.overdue_days,
    overdueNotifiedAt: row.overdue_notified_at,
    isOverdue: overdue.isOverdue,
    elapsedDays: overdue.elapsedDays,
    itemCount: items.length,
    checkedCount: items.filter((i) => i.isChecked).length,
    confirmToken: row.tracking_only ? "" : row.confirm_token,
    confirmUrl,
    qrSvg,
    tokenRevokedAt: row.token_revoked_at,
    confirmedAt: row.confirmed_at,
    confirmedByName: row.confirmed_by_name,
    confirmedByDept: row.confirmed_by_dept,
    confirmMethod: row.confirm_method,
    confirmNote: row.confirm_note,
    confirmIp: row.confirm_ip,
    trackingUrl: buildTrackingUrl(row.tracking_number, row.carrier),
    createdBy: row.created_by,
    createdByName: row.created_by_name || "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    items,
    overviewAttachments,
    receiptAttachments,
    proofAttachments,
    events,
    trackingMilestone: row.tracking_milestone || "",
    trackingStatusCode: row.tracking_status_code || "",
    trackingEvents: parseTrackingEvents(row.tracking_events_json),
    trackingCheckedAt: row.tracking_checked_at || null,
    trackingTrackerId: row.tracking_tracker_id || "",
    ...(viewerRole === "admin" ? { trackingAccount: row.tracking_account } : {}),
  };
}
