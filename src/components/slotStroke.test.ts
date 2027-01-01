import { describe, expect, it } from "vitest";
import { buildGridModel } from "../lib/slots";
import { markSlots, strokeSlots } from "./slotStroke";

const start = Date.UTC(2027, 0, 4, 8);
const at = (row: number, col = 0) => start + (col * 48 + row) * 1800000;
const cell = (row: number, col = 0) => ({ row, col });

describe("painting visible slots", () => {
  const grid = buildGridModel(Array.from({ length: 36 }, (_, i) => at(i % 6, Math.floor(i / 6))), "UTC");

  it("fills a fast vertical, horizontal or diagonal stroke in either direction", () => {
    const steps = [0, 1, 2, 3, 4, 5];
    expect(strokeSlots(grid, cell(0), cell(5))).toEqual(steps.map(i => at(i)));
    expect(strokeSlots(grid, cell(0, 5), cell(0))).toEqual(steps.map(i => at(0, 5 - i)));
    expect(strokeSlots(grid, cell(0), cell(5, 5))).toEqual(steps.map(i => at(i, i)));
    expect(strokeSlots(grid, cell(3), cell(3))).toEqual([at(3)]);
  });

  it("skips holes without inventing slots or marking a neighboring day", () => {
    const sparse = buildGridModel([at(0), at(2), at(1, 1)], "UTC");
    expect(strokeSlots(sparse, cell(2), cell(0))).toEqual([at(2), at(0)]);
  });

  it("includes both occurrences of a repeated hour in display order", () => {
    const slots = Array.from({ length: 6 }, (_, i) => Date.UTC(2026, 10, 1, 5, 30 * i));
    const fall = buildGridModel(slots, "America/New_York");
    expect(fall.hasRepeatedTimes).toBe(true);
    expect(strokeSlots(fall, cell(0), cell(5))).toEqual(slots);
  });

  it("switches brushes without mutating the previous answer and skips retracing", () => {
    const current = { selected: new Set([1, 2]), maybe: new Set([3]) };
    const next = markSlots(current, [2, 3, 4], "maybe")!;
    expect(next).toEqual({ selected: new Set([1]), maybe: new Set([2, 3, 4]) });
    expect(current).toEqual({ selected: new Set([1, 2]), maybe: new Set([3]) });
    expect(markSlots(next, [4, 3, 2], "maybe")).toBeNull();
    expect(markSlots(next, [1, 2], "eraseYes")!.maybe).toBe(next.maybe);
    expect(markSlots(next, [1, 2], "eraseMaybe")!.selected).toBe(next.selected);
    expect(markSlots(next, [1, 2, 3], "clear")).toEqual({ selected: new Set(), maybe: new Set([4]) });
  });

  it("supports a single brush on forms without tentative times", () => {
    const next = markSlots({ selected: new Set() }, [1, 2], "yes")!;
    expect(next.selected).toEqual(new Set([1, 2]));
    expect(next.maybe).toBeUndefined();
    expect(markSlots(next, [1, 2], "yes")).toBeNull();
  });
});
