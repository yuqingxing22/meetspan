import type { GridModel } from "../lib/slots";

export type Cell = { row: number; col: number };
export type Mark = "yes" | "maybe" | "eraseYes" | "eraseMaybe" | "clear";
type Selection = { selected: Set<number>; maybe?: Set<number> };

// A fast stroke can cross several rows between pointer events. Follow the
// displayed cells, not elapsed time (gaps and repeated hours are intentional).
export function strokeSlots(model: GridModel, from: Cell, to: Cell): number[] {
  const dx = to.col - from.col;
  const dy = to.row - from.row;
  const steps = Math.max(Math.abs(dx), Math.abs(dy));
  const slots: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const fraction = steps ? i / steps : 0;
    const col = model.columns[from.col + Math.round(dx * fraction)];
    const row = model.rows[from.row + Math.round(dy * fraction)];
    if (!col || !row) continue;
    const ms = model.cells.get(`${col.key}|${row.key}`);
    if (ms !== undefined) slots.push(ms);
  }
  return slots;
}

// Apply a whole segment before notifying the form. Keep unchanged sets by
// reference, including when the pointer retraces an already painted path.
export function markSlots(current: Selection, slots: number[], mark: Mark) {
  let { selected, maybe } = current;
  const free = mark === "yes";
  const tentative = mark === "maybe";
  for (const ms of slots) {
    if (mark !== "eraseMaybe" && selected.has(ms) !== free) {
      if (selected === current.selected) selected = new Set(selected);
      if (free) selected.add(ms);
      else selected.delete(ms);
    }
    if (maybe && mark !== "eraseYes" && maybe.has(ms) !== tentative) {
      if (maybe === current.maybe) maybe = new Set(maybe);
      if (tentative) maybe.add(ms);
      else maybe.delete(ms);
    }
  }
  return selected === current.selected && maybe === current.maybe ? null : { selected, maybe };
}
