/** Stored values remain local strings. UTC is only used for calendar arithmetic without DST shifts. */
export function datePart(value: string) {
  const date = value.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return "";
  const parsed = new Date(date + "T12:00:00Z");
  return Number.isFinite(parsed.getTime()) &&
    parsed.getUTCFullYear() >= 1 &&
    parsed.toISOString().slice(0, 10) === date
    ? date
    : "";
}
export function calendarToday(now = new Date()) {
  return `${String(now.getFullYear()).padStart(4, "0")}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}
export function displayDateValue(value: string) {
  const day = datePart(value);
  if (!day) return "";
  return (
    day.split("-").reverse().join("/") +
    (value.includes("T") ? ` · ${value.slice(11, 16)}` : "")
  );
}
export function parseDateText(value: string) {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value.trim());
  return match
    ? datePart(
        `${match[3]}-${match[2].padStart(2, "0")}-${match[1].padStart(2, "0")}`,
      )
    : "";
}
export function addCalendarDays(day: string, count: number) {
  const date = new Date(day + "T12:00:00Z");
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}
export function moveCalendarMonth(month: string, count: number) {
  const date = new Date(month + "-01T12:00:00Z");
  date.setUTCMonth(date.getUTCMonth() + count);
  return date.toISOString().slice(0, 7);
}
export function calendarDays(month: string) {
  const first = month + "-01";
  const mondayOffset = (new Date(first + "T12:00:00Z").getUTCDay() + 6) % 7;
  return Array.from({ length: 42 }, (_, i) =>
    addCalendarDays(first, i - mondayOffset),
  );
}
export function dateWithinBounds(day: string, min = "", max = "") {
  return (
    Boolean(datePart(day)) &&
    (!datePart(min) || day >= datePart(min)) &&
    (!datePart(max) || day <= datePart(max))
  );
}
export function dateTimeWithinBounds(value: string, min = "", max = "") {
  if (
    !datePart(value) ||
    (value.includes("T") &&
      !/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/.test(value))
  )
    return false;
  return (!min || value >= min) && (!max || value <= max);
}
