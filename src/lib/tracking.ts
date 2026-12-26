import { getDb } from "./db";
import { formatMilestone } from "./format";
import { logParcelEvent } from "./parcels";
import type { ParcelTrackingEvent } from "./types";

export interface TrackingPendingParcel {
  id: string;
  code: string;
  trackingNumber: string;
  trackerId: string;
  milestone: string;
  checkedAt: string | null;
}

/** Parcels still being shipped that have a tracking number and are not yet delivered. */
export function listTrackingPending(limit = 20): TrackingPendingParcel[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, code, tracking_number, tracking_tracker_id, tracking_milestone, tracking_checked_at
       FROM parcels
       WHERE status = 'in_transit'
         AND TRIM(tracking_number) != ''
         AND LOWER(COALESCE(tracking_milestone, '')) != 'delivered'
       ORDER BY COALESCE(tracking_checked_at, '') ASC, created_at ASC
       LIMIT ?`
    )
    .all(limit) as Array<{
    id: string;
    code: string;
    tracking_number: string;
    tracking_tracker_id: string;
    tracking_milestone: string;
    tracking_checked_at: string | null;
  }>;

  return rows.map((r) => ({
    id: r.id,
    code: r.code,
    trackingNumber: r.tracking_number,
    trackerId: r.tracking_tracker_id || "",
    milestone: r.tracking_milestone || "",
    checkedAt: r.tracking_checked_at || null,
  }));
}

/** Ship24 logistic datetimes may omit a timezone; treat those as Vietnam local time. */
function normalizeEventDatetime(raw: string): string {
  const value = (raw || "").trim();
  if (!value) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return `${value}T00:00:00+07:00`;
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?$/.test(value)) {
    return `${value.replace(" ", "T")}+07:00`;
  }
  return value;
}

export interface TrackingUpdateInput {
  parcelId: string;
  trackerId?: string;
  milestone?: string;
  statusCode?: string;
  events?: ParcelTrackingEvent[];
  checkedAt?: string;
}

export interface TrackingUpdateResult {
  parcelId: string;
  code: string;
  milestone: string;
  previousMilestone: string;
  changed: boolean;
  ignored?: string;
}

/**
 * Stores Ship24 tracking results for a parcel.
 * Only updates parcels that are still in_transit and have a tracking number.
 */
export function applyTrackingUpdate(
  input: TrackingUpdateInput
): TrackingUpdateResult | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT id, code, status, tracking_number, tracking_milestone
       FROM parcels WHERE id = ?`
    )
    .get(input.parcelId) as
    | {
        id: string;
        code: string;
        status: string;
        tracking_number: string;
        tracking_milestone: string;
      }
    | undefined;

  if (!row) return null;

  const checkedAt = input.checkedAt || new Date().toISOString();
  const milestone = (input.milestone || "").trim().toLowerCase();
  const statusCode = (input.statusCode || "").trim();
  const events = Array.isArray(input.events)
    ? input.events.slice(0, 30).map((ev) => ({
        status: ev.status,
        datetime: normalizeEventDatetime(ev.datetime),
        location: ev.location,
        milestone: ev.milestone,
      }))
    : [];
  const trackerId = (input.trackerId || "").trim();

  const base = {
    parcelId: row.id,
    code: row.code,
    milestone,
    previousMilestone: row.tracking_milestone || "",
    changed: false,
  };

  if (row.status !== "in_transit" || !row.tracking_number.trim()) {
    return { ...base, ignored: "parcel_not_trackable" };
  }

  const changed = milestone !== "" && milestone !== (row.tracking_milestone || "");

  db.prepare(
    `UPDATE parcels
     SET tracking_milestone = ?,
         tracking_status_code = ?,
         tracking_events_json = ?,
         tracking_checked_at = ?,
         tracking_tracker_id = CASE WHEN ? != '' THEN ? ELSE tracking_tracker_id END,
         updated_at = ?
     WHERE id = ?`
  ).run(
    milestone,
    statusCode,
    JSON.stringify(events),
    checkedAt,
    trackerId,
    trackerId,
    new Date().toISOString(),
    row.id
  );

  if (changed) {
    const label = formatMilestone(milestone);
    logParcelEvent(
      row.id,
      "tracking",
      "Ship24",
      `Cập nhật vận chuyển: ${label}`,
      { milestone, statusCode }
    );
  }

  return { ...base, changed };
}
