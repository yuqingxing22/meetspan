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

/** Repeat one day's marks on every later day, row for row. `replaces` says whether that would undo other marks. */
export function repeatDay(model: GridModel, day: number, { selected, maybe }: Selection) {
  const next = new Set(selected);
  const nextMaybe = maybe && new Set(maybe);
  const mark = (set: Set<number> | undefined, ms: number, on: boolean) => on ? set?.add(ms) : set?.delete(ms);
  let replaces = false;
  for (const col of model.columns.slice(day + 1)) {
    for (const row of model.rows) {
      const from = model.cells.get(`${model.columns[day].key}|${row.key}`);
      const to = model.cells.get(`${col.key}|${row.key}`);
      if (from === undefined || to === undefined) continue;
      const free = selected.has(from), tentative = !free && !!maybe?.has(from);
      if ((selected.has(to) && !free) || (maybe?.has(to) && !tentative)) replaces = true;
      mark(next, to, free);
      mark(nextMaybe, to, tentative);
    }
  }
  return { selected: next, maybe: nextMaybe, replaces };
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
