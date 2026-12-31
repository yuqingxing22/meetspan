import { useMemo, useState, type KeyboardEvent } from "react";
import type { GridModel } from "../lib/slots";

/** One tab stop per board. Arrow keys skip times outside the poll. */
export function useSlotNavigation(model: GridModel) {
  const [current, setCurrent] = useState<number | null>(null);
  const ids = useMemo(() => new Set(model.cells.values()), [model]);
  const tabStop = current !== null && ids.has(current) ? current : ids.values().next().value;

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const dx = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    const dy = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (!dx && !dy) return;
    const { col, row } = (event.target as HTMLElement).dataset;
    if (col === undefined || row === undefined) return;
    event.preventDefault();
    let x = Number(col);
    let y = Number(row);
    while (true) {
      x += dx;
      y += dy;
      if (!model.columns[x] || !model.rows[y]) break;
      const ms = model.cells.get(`${model.columns[x].key}|${model.rows[y].key}`);
      if (ms === undefined) continue;
      event.currentTarget.querySelector<HTMLButtonElement>(`[data-slot="${ms}"]`)?.focus();
      break;
    }
  }

  return { tabStop, setCurrent, onKeyDown };
}
