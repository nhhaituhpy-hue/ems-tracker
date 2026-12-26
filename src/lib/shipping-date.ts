/** A printed date is a calendar day in Vietnam, not the time the photo was uploaded. */
export function shippingDate(value: unknown): string | null {
  if (typeof value !== "string" || !/^20\d\d-\d\d-\d\d$/.test(value)) return null;
  const iso = `${value}T00:00:00+07:00`;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms) || ms > Date.now()) return null;
  return new Date(ms + 7 * 3600000).toISOString().slice(0, 10) === value ? iso : null;
}
