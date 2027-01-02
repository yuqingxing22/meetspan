import { DateTime } from "luxon";
import { weeklyRangeLabel } from "./repeat";
import { getLang, t } from "./i18n";
import type { PollMeta } from "./types";

/**
 * "Mon, Wed, every week, from Jan 5" or "Sun, Dec 20 – Thu, Dec 24": the days a poll covers.
 * They are the organizer's days, or with `tz` the ones those hours fall on there:
 * Monday morning in Shanghai is still Sunday in Los Angeles.
 */
export function pollDatesLabel(meta: PollMeta, opts: { short?: boolean; tz?: string } = {}): string {
  const zh = getLang() === "zh";
  const local = opts.tz ? meta.slots.map((ms) => DateTime.fromMillis(ms, { zone: opts.tz })) : [];
  const dates = local.length ? [...new Set(local.map((d) => d.toISODate()!))].sort() : meta.dates;
  const weekdays = local.length ? [...new Set(local.map((d) => d.weekday as number))].sort() : meta.weekdays;
  if (meta.dateMode === "weekly") {
    const days = t("{days}, every week", {
      days: weekdays
        .map((w) => DateTime.fromObject({ weekday: w as 1 }).toFormat("ccc"))
        .join(zh ? "、" : ", "),
    });
    return opts.short ? days : `${days}${zh ? "，" : ", "}${weeklyRangeLabel(meta)}`;
  }
  if (dates.length > 1) {
    const first = DateTime.fromISO(dates[0]);
    const last = DateTime.fromISO(dates[dates.length - 1]);
    return opts.short
      ? `${first.toFormat("LLL d")} – ${last.toFormat("LLL d")}`
      : `${first.toFormat("ccc, LLL d")} – ${last.toFormat("ccc, LLL d")}`;
  }
  if (dates.length === 1)
    return DateTime.fromISO(dates[0]).toFormat(opts.short ? "ccc, LLL d" : "cccc, LLL d");
  return "";
}

/** "9:00 AM – 6:00 PM": the part of each day a poll covers, on the organizer's clock. */
export function pollHoursLabel({ dailyWindow: { startHour, endHour } }: PollMeta): string {
  const at = (hour: number) => DateTime.fromObject({ hour: hour % 24 }).toFormat("h a");
  return `${at(startHour)} – ${at(endHour)}`;
}
