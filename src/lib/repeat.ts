// Start and end of weekly (recurring) meetings: which week the schedule starts
// in, when it stops, and the iCalendar RRULE that carries both to calendars.

import { DateTime } from "luxon";
import { getLang, t } from "./i18n";
import type { PollMeta, RepeatEnd } from "./types";

/** Longest "after N weeks" we accept (two years). */
export const MAX_REPEAT_WEEKS = 104;
type WeekSettings = Pick<PollMeta, "dates" | "organizerTz" | "firstWeek" | "dateMode">;

/** Monday of the week the poll's slots were built in (organizer tz). */
export function dataWeekMonday(meta: Pick<PollMeta, "dates" | "organizerTz">): DateTime {
  const first = [...(meta.dates ?? [])].sort()[0] ?? DateTime.now().toISODate()!;
  return DateTime.fromISO(first, { zone: meta.organizerTz }).startOf("week");
}

/** Monday of the week the meeting actually starts (organizer tz). */
export function firstWeekMonday(meta: Pick<PollMeta, "dates" | "organizerTz" | "firstWeek">): DateTime {
  if (meta.firstWeek) return DateTime.fromISO(meta.firstWeek, { zone: meta.organizerTz }).startOf("week");
  return dataWeekMonday(meta);
}

/**
 * Move a time from the poll's own week to the start week, keeping the
 * organizer's local clock time (so 9 AM stays 9 AM across a DST change).
 */
export function toFirstWeek(meta: WeekSettings, ms: number): number {
  if (meta.dateMode !== "weekly" || !meta.firstWeek) return ms;
  return moveToWeek(ms, firstWeekMonday(meta));
}

// A rolling week can straddle Monday. Set the ISO week while retaining each
// slot's own weekday, wall time and preferred offset during a repeated hour.
function moveToWeek(ms: number, monday: DateTime): number {
  return DateTime.fromMillis(ms, { zone: monday.zone })
    .set({ weekYear: monday.weekYear, weekNumber: monday.weekNumber }).toMillis();
}

/** Resolve once per slot for all lengths and fallback plans on the dashboard. */
export function firstWeekStarts(meta: WeekSettings, slots: number[]) {
  if (meta.dateMode !== "weekly" || !meta.firstWeek) return undefined;
  const monday = firstWeekMonday(meta);
  return new Map(slots.map(ms => [ms, moveToWeek(ms, monday)]));
}

/** Shift the local start and keep elapsed time, even across a clock change. */
export function sessionInFirstWeek<S extends { startMs: number; endMs: number }>(
  meta: WeekSettings,
  s: S
): S {
  const startMs = toFirstWeek(meta, s.startMs);
  return { ...s, startMs, endMs: startMs + (s.endMs - s.startMs) };
}

/** Keep the original slots for attendance. Order invitations by the dates people will see. */
export function sessionsInFirstWeek<S extends { startMs: number; endMs: number }>(
  meta: WeekSettings, sessions: readonly S[]
): S[] {
  return sessions.map(s => sessionInFirstWeek(meta, s)).sort((a, b) => a.startMs - b.startMs);
}

/**
 * The meeting under way or coming up next, or undefined once they are all over.
 * Takes the displayed sessions; a weekly one keeps its local clock time each week.
 */
export function nextOccurrence<S extends { startMs: number; endMs: number }>(
  meta: Pick<PollMeta, "dateMode" | "organizerTz" | "repeatEnd">, sessions: readonly S[], now: number
): S | undefined {
  const end = meta.repeatEnd;
  const last = end && "until" in end
    ? DateTime.fromISO(end.until, { zone: meta.organizerTz }).endOf("day").toMillis() : Infinity;
  const weeks = meta.dateMode !== "weekly" ? 1 : end && "count" in end ? end.count : Infinity;
  return sessions.flatMap((s) => {
    const first = DateTime.fromMillis(s.startMs, { zone: meta.organizerTz });
    const length = s.endMs - s.startMs;
    for (let week = Math.max(0, Math.floor((now - s.endMs) / (7 * 86_400_000))); week < weeks; week++) {
      const startMs = week ? first.plus({ weeks: week }).toMillis() : s.startMs;
      if (weeks > 1 && startMs > last) break;
      if (startMs + length > now) return [{ ...s, startMs, endMs: startMs + length }];
    }
    return [];
  }).sort((a, b) => a.startMs - b.startMs)[0];
}

/** Exclude days that cannot occur even once. Keep the original instants for matching replies. */
export function schedulableSlots(meta: PollMeta): number[] {
  const { slots, repeatEnd, organizerTz: zone } = meta;
  if (meta.dateMode !== "weekly" || !repeatEnd || !("until" in repeatEnd)) return slots;
  const last = DateTime.fromISO(repeatEnd.until, { zone }).endOf("day");
  if (!meta.firstWeek) return slots.filter(ms => ms <= last.toMillis());
  const monday = firstWeekMonday(meta);
  if (last >= monday.plus({ days: 6 })) return slots;
  if (last < monday) return [];
  return slots.filter(ms => DateTime.fromMillis(ms, { zone }).weekday <= last.weekday);
}

/** Validate the displayed, sorted times before confirming or sharing.
 * Alternatives may overlap. Each series must start by the inclusive end day. */
export function invitationError(
  meta: Pick<PollMeta, "dateMode" | "organizerTz" | "repeatEnd">,
  times: readonly { startMs: number; endMs: number }[],
  options = false
): string {
  if (!times.length) return "";
  if (!options && times.some((s, i) => i > 0 && times[i - 1].endMs > s.startMs))
    return t("These times overlap. Go back and select separate times.");
  const end = meta.repeatEnd;
  if (meta.dateMode !== "weekly" || !end) return "";
  const error = repeatEndError(end, undefined);
  if (error || "count" in end) return error;
  const last = DateTime.fromISO(end.until, { zone: meta.organizerTz }).endOf("day").toMillis();
  return times.some(s => s.startMs > last)
    ? t("A meeting starts after the end date. Choose an earlier time or extend the series.")
    : "";
}

/** The last instant of `iso` in `tz`, as an iCalendar UTC stamp (20261218T075959Z). */
function untilStamp(iso: string, tz: string): string {
  return DateTime.fromISO(iso, { zone: tz }).endOf("day").toUTC().toFormat("yyyyLLdd'T'HHmmss'Z'");
}

/** "RRULE:FREQ=WEEKLY", plus ";COUNT=n" or ";UNTIL=…" when the meeting has an end. */
export function weeklyRRule(meta: Pick<PollMeta, "repeatEnd" | "organizerTz">): string {
  const end = meta.repeatEnd;
  if (end && "count" in end) return `RRULE:FREQ=WEEKLY;COUNT=${end.count}`;
  if (end && "until" in end) return `RRULE:FREQ=WEEKLY;UNTIL=${untilStamp(end.until, meta.organizerTz)}`;
  return "RRULE:FREQ=WEEKLY";
}

/** "for 10 weeks" / "until Fri, Dec 18", or "" with no end. */
export function repeatEndLabel(end: RepeatEnd | undefined): string {
  if (!end) return "";
  if ("count" in end) return t(end.count === 1 ? "for 1 week" : "for {n} weeks", { n: end.count });
  return t("until {date}", { date: DateTime.fromISO(end.until).toFormat("ccc, LLL d, yyyy") });
}

/** "Next Jan 13 · for 10 weeks" for a confirmed weekly meeting, in the reader's time zone. */
export function seriesNote(
  meta: Pick<PollMeta, "dateMode" | "organizerTz" | "repeatEnd">, sessions: readonly { startMs: number; endMs: number }[], tz: string
): string {
  if (meta.dateMode !== "weekly" || !sessions.length) return "";
  const next = nextOccurrence(meta, sessions, Date.now());
  return [
    next ? t("Next: {date}", { date: DateTime.fromMillis(next.startMs, { zone: tz }).toFormat("ccc, LLL d") }) : t("Ended"),
    repeatEndLabel(meta.repeatEnd),
  ].filter(Boolean).join(" · ");
}

/** What's wrong with an end setting, or "" when it's fine. `firstDate` is the first meeting day. */
export function repeatEndError(end: RepeatEnd | undefined, firstDate: string | undefined): string {
  if (!end) return "";
  if ("count" in end) {
    if (!Number.isInteger(end.count) || end.count < 1 || end.count > MAX_REPEAT_WEEKS)
      return t("Enter a number of weeks from 1 to {max}.", { max: MAX_REPEAT_WEEKS });
    return "";
  }
  if (!end.until || !DateTime.fromISO(end.until, { zone: "UTC" }).isValid) return t("Pick the last day it can happen.");
  if (firstDate && end.until < firstDate) return t("The end date is before the first meeting.");
  return "";
}

/** "from the week of Jan 12, for 10 weeks" (start always, end when set), for page headers. */
export function weeklyRangeLabel(meta: Pick<PollMeta, "dates" | "organizerTz" | "firstWeek" | "repeatEnd">): string {
  const sep = getLang() === "zh" ? "，" : ", ";
  const start = t("from the week of {date}", { date: firstWeekMonday(meta).toFormat("LLL d") });
  const end = repeatEndLabel(meta.repeatEnd);
  return end ? `${start}${sep}${end}` : start;
}
