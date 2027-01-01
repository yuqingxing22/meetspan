import { DateTime } from "luxon";
import { windowComfort } from "./comfort";
import type { TimeWindow } from "./ranges";
import { selectWindows } from "./selectWindows";

/**
 * "Smart picks": out of all the times everyone can make, the few that are
 * most humane for everyone, judged in each person's own timezone.
 *
 * Score (lower is better), added up over every person:
 *   night (10 PM – 7 AM)              +10   nobody should have to join in the middle of the night
 *   outside work hours (7–9, 6–10 PM)  +2
 *   Saturday or Sunday                 +3
 *   over lunch (12–1 PM)               +1
 *   fully inside 10 AM – 4 PM          −1   the easiest hours for most people
 * and once per time:
 *   starts right when the shared free time starts  +0.5
 *   ends right when the shared free time ends      +0.5   (no slack if someone runs late)
 *
 * Rank whole plans so a central time cannot block two adjacent meetings.
 * Prefer different days, then the best combined score. Display best first.
 */

export type Reason = "daytime" | "no_night" | "least_night" | "core" | "no_lunch" | "weekday" | "buffer";

export interface Recommendation extends TimeWindow {
  score: number;
  reasons: Reason[];
  /** People for whom it's fully within 10 AM – 4 PM, out of `people` with a timezone. */
  core: number;
  people: number;
}

interface Person {
  tz?: string;
}

const CORE_START = 10 * 60;
const CORE_END = 16 * 60;
const LUNCH_START = 12 * 60;
const LUNCH_END = 13 * 60;

function score(w: TimeWindow, zones: Map<string, number>, atStart: boolean, atEnd: boolean) {
  let night = 0;
  let edge = 0;
  let core = 0;
  let lunch = 0;
  let weekend = 0;
  let people = 0;
  const len = (w.endMs - w.startMs) / 60_000;
  for (const [tz, count] of zones) {
    people += count;
    const c = windowComfort(w.startMs, w.endMs, tz);
    if (c === "night") night += count;
    else if (c === "edge") edge += count;
    const start = DateTime.fromMillis(w.startMs, { zone: tz });
    const a = start.hour * 60 + start.minute;
    const b = a + len;
    if (a >= CORE_START && b <= CORE_END) core += count;
    if (a < LUNCH_END && b > LUNCH_START) lunch += count;
    if (start.weekday >= 6) weekend += count;
  }
  const cost = night * 10 + edge * 2 + weekend * 3 + lunch - core +
    (atStart ? 0.5 : 0) + (atEnd ? 0.5 : 0);
  const reasons: Reason[] = [];
  if (people > 0) {
    if (night === 0 && edge === 0) reasons.push("daytime");
    else if (night === 0) reasons.push("no_night");
    else reasons.push("least_night");
    if (core > 0) reasons.push("core");
    if (lunch === 0) reasons.push("no_lunch");
  }
  if (!atStart && !atEnd) reasons.push("buffer");
  return { ...w, score: cost, reasons, core, people, weekend };
}

/** Score each zone once per window, weighted by its number of participants. */
export function recommend(
  windows: TimeWindow[],
  people: Person[],
  opts: { stepMs: number; count: number; dayTz: string }
): Recommendation[] {
  if (!windows.length || opts.count < 1) return [];
  const zones = new Map<string, number>();
  for (const { tz } of people) if (tz) zones.set(tz, (zones.get(tz) ?? 0) + 1);
  const sorted = [...windows].sort((a, b) => a.startMs - b.startMs);
  const scored = sorted.map((w, i) => score(w, zones,
    sorted[i - 1]?.startMs !== w.startMs - opts.stepMs,
    sorted[i + 1]?.startMs !== w.startMs + opts.stepMs
  ));
  const weekendInPoll = scored.some(w => w.weekend > 0);
  return selectWindows(scored, opts.count, w => ({
    day: DateTime.fromMillis(w.startMs, { zone: opts.dayTz }).toISODate() ?? "",
    cost: w.score,
  })).sort((a, b) => a.score - b.score || a.startMs - b.startMs)
    .map(({ weekend, ...pick }) => {
      if (weekendInPoll && !weekend) pick.reasons.push("weekday");
      return pick;
    });
}
