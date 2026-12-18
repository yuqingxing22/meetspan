import { DateTime } from "luxon";
import { weeklyRangeLabel } from "./repeat";
import { getLang, t } from "./i18n";
import type { PollMeta } from "./types";

/** "Mon, Wed, every week, from Jan 5" or "Sun, Dec 20 – Thu, Dec 24": the days a poll covers. */
export function pollDatesLabel(meta: PollMeta, opts: { short?: boolean } = {}): string {
  const zh = getLang() === "zh";
  if (meta.dateMode === "weekly") {
    const days = t("{days}, every week", {
      days: meta.weekdays
        .map((w) => DateTime.fromObject({ weekday: w as 1 }).toFormat("ccc"))
        .join(zh ? "、" : ", "),
    });
    return opts.short ? days : `${days}${zh ? "，" : ", "}${weeklyRangeLabel(meta)}`;
  }
  if (meta.dates.length > 1) {
    const first = DateTime.fromISO(meta.dates[0]);
    const last = DateTime.fromISO(meta.dates[meta.dates.length - 1]);
    return opts.short
      ? `${first.toFormat("LLL d")} – ${last.toFormat("LLL d")}`
      : `${first.toFormat("ccc, LLL d")} – ${last.toFormat("ccc, LLL d")}`;
  }
  if (meta.dates.length === 1)
    return DateTime.fromISO(meta.dates[0]).toFormat(opts.short ? "ccc, LLL d" : "cccc, LLL d");
  return "";
}
