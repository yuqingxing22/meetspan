import { expect, it } from "vitest";
import { selectWindows } from "./selectWindows";

it("matches exhaustive schedules across midnight, including coverage and cost tie breaks", () => {
  const mismatches: { duration: number; midnight: number; mask: number; count: number }[] = [];
  // Eight possible starts. Move midnight across the grid and vary the meeting
  // length so a start on the previous day may or may not still be in progress.
  for (const duration of [1, 2, 3, 4]) {
    for (const midnight of [1, 3, 5, 7]) {
      const starts = Array.from({ length: 8 }, (_, i) => ({
        startMs: i, endMs: i + duration, day: Number(i >= midnight),
        coverage: (3 * i + midnight) % 5, cost: (7 * i + duration) % 9 - 4,
      }));
      const subset = (mask: number) => starts.filter((_, i) => mask & (1 << i));
      const rank = (items: typeof starts) => [
        items.length,
        new Set(items.map(w => w.day)).size,
        items.reduce((n, w) => n + w.coverage, 0),
        items.reduce((n, w) => n - w.cost, 0),
      ];
      const compatible = (items: typeof starts) =>
        items.every((w, i) => !i || items[i - 1].endMs <= w.startMs);
      const plans = Array.from({ length: 256 }, (_, mask) => ({ mask, items: subset(mask) }))
        .filter(p => compatible(p.items))
        .map(p => ({ ...p, score: rank(p.items) }))
        .sort(({ score: a }, { score: b }) => b[0] - a[0] || b[1] - a[1] || b[2] - a[2] || b[3] - a[3]);

      for (let mask = 0; mask < 256; mask++) {
        const available = subset(mask);
        for (let count = 1; count <= 5; count++) {
          const best = plans.find(p => p.items.length <= count && (mask & p.mask) === p.mask)!;
          const selected = selectWindows(available, count, w => w);
          const score = rank(selected);
          if (!compatible(selected) || score.some((n, i) => n !== best.score[i])) {
            mismatches.push({ duration, midnight, mask, count });
          }
        }
      }
    }
  }
  expect(mismatches).toEqual([]);
});
