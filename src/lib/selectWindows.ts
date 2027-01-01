import type { TimeWindow } from "./ranges";

interface Rank {
  day: number | string;
  coverage?: number;
  cost: number;
}

/** Equal-length windows, in start order. Prefer more meetings, then more
 * distinct local dates, more attendees, and finally lower time-zone costs. */
export function selectWindows<T extends TimeWindow>(
  windows: T[], count: number, rank: (window: T) => Rank
): T[] {
  const limit = Math.min(Math.floor(count), windows.length);
  if (!(limit > 0)) return [];
  type Plan = { items: T[]; days: number; lastDay?: Rank["day"]; coverage: number; cost: number };
  const empty: Plan = { items: [], days: 0, coverage: 0, cost: 0 };
  const best: Plan[][] = [Array(limit + 1).fill(empty)];
  let compatible = 0;
  let dayStart = 0;
  let previousDay: Rank["day"] | undefined;
  for (const [i, w] of windows.entries()) {
    const { day, coverage = 0, cost } = rank(w);
    while (compatible < i && windows[compatible].endMs <= w.startMs) compatible++;
    if (day !== previousDay) dayStart = i;
    previousDay = day;
    const row = [...best[i]];
    // A plan ending yesterday can earn an extra day. Never include a
    // previous-day meeting that is still in progress after midnight.
    const prefixes = dayStart < compatible ? [compatible, dayStart] : [compatible];
    for (const prefix of prefixes) {
      for (let k = 1; k <= limit; k++) {
        const prev = best[prefix][k - 1];
        const cur = row[k];
        const days = prev.days + Number(prev.lastDay !== day);
        const people = prev.coverage + coverage;
        const totalCost = prev.cost + cost;
        const improvement = prev.items.length + 1 - cur.items.length || days - cur.days ||
          people - cur.coverage || cur.cost - totalCost;
        if (improvement > 0) {
          row[k] = { items: [...prev.items, w], days, lastDay: day, coverage: people, cost: totalCost };
        }
      }
    }
    best.push(row);
  }
  return best[windows.length][limit].items;
}
