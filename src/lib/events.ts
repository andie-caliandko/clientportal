/** Events a client puts on their portal calendar. Dates are plain days (no time zone). */
export type ClientEvent = { id: string; title: string; event_date: string; event_time: string | null; note: string | null };

/** "Mon, Dec 14" */
export const eventDay = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });

/** "14:30" or "14:30:00" -> "2:30 PM" */
export function eventTime(t: string | null) {
  if (!t) return null;
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "AM" : "PM"}`;
}

/** Earliest first; events without a time come first on their day. */
export const byWhen = (a: ClientEvent, b: ClientEvent) =>
  a.event_date.localeCompare(b.event_date) || (a.event_time ?? "").localeCompare(b.event_time ?? "") || a.title.localeCompare(b.title);
