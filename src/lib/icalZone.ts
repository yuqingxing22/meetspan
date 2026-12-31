import { DateTime, IANAZone } from "luxon";

const minute = 60_000;
const week = 7 * 24 * 60 * minute;
const days = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];
const offsetText = (minutes: number) => {
  const abs = Math.abs(minutes);
  return (minutes < 0 ? "-" : "+") + String(Math.floor(abs / 60)).padStart(2, "0")
    + String(abs % 60).padStart(2, "0");
};

export function localStamp(ms: number, zone: string) {
  return DateTime.fromMillis(ms, { zone }).toFormat("yyyyLLdd'T'HHmmss");
}

/** Derive VTIMEZONE observances from the same IANA data as the grid. The
 * transition clock in DTSTART is the local time BEFORE the offset changes. */
export function calendarZone(zone: string, start: number, untilYear?: number): string[] {
  const tz = IANAZone.create(zone);
  const firstYear = new Date(start).getUTCFullYear() - 1;
  const from = Date.UTC(firstYear, 0, 1);
  const end = Date.UTC(Math.min(firstYear + 100, untilYear ?? firstYear + 12) + 1, 0, 1);
  let offset = tz.offset(from);
  const lines = [
    "BEGIN:VTIMEZONE", "TZID:" + zone, "BEGIN:STANDARD",
    "DTSTART:" + localStamp(from, zone),
    "TZOFFSETFROM:" + offsetText(offset), "TZOFFSETTO:" + offsetText(offset), "END:STANDARD",
  ];
  const groups = new Map<string, DateTime[]>();
  for (let left = from; left < end; left += week) {
    const next = tz.offset(left + week);
    if (next === offset) continue;
    let lo = left, hi = left + week;
    while (hi - lo > minute) {
      const mid = lo + Math.floor((hi - lo) / (2 * minute)) * minute;
      if (tz.offset(mid) === offset) lo = mid;
      else hi = mid;
    }
    const clock = DateTime.fromMillis(hi + offset * minute, { zone: "utc" });
    const key = [next > offset ? "DAYLIGHT" : "STANDARD", offsetText(offset), offsetText(next)].join(",");
    const list = groups.get(key) ?? [];
    list.push(clock);
    groups.set(key, list);
    offset = next;
  }
  for (const [key, dates] of groups) {
    const [type, before, after] = key.split(",");
    const first = dates[0];
    const ordinal = (d: DateTime) => d.day + 7 > d.daysInMonth! ? -1 : Math.ceil(d.day / 7);
    // Use an open-ended rule only when every observed year follows it.
    const annual = !untilYear && dates.length >= 10 && dates.every((d, i) =>
      d.year === first.year + i && d.month === first.month && d.weekday === first.weekday &&
      ordinal(d) === ordinal(first) && d.hour === first.hour && d.minute === first.minute);
    lines.push("BEGIN:" + type, "DTSTART:" + localStamp(first.toMillis(), "utc"),
      "TZOFFSETFROM:" + before, "TZOFFSETTO:" + after);
    if (annual) {
      lines.push(`RRULE:FREQ=YEARLY;BYMONTH=${first.month};BYDAY=${ordinal(first)}${days[first.weekday - 1]}`);
    } else {
      for (const d of dates.slice(1)) lines.push("RDATE:" + localStamp(d.toMillis(), "utc"));
    }
    lines.push("END:" + type);
  }
  return [...lines, "END:VTIMEZONE"];
}
