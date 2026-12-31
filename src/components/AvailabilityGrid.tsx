import { useRef } from "react";
import { useGridModel } from "./useGridModel";
import { t } from "../lib/i18n";
import { useSlotNavigation } from "./useSlotNavigation";
import { tick } from "../lib/native";

interface Props {
  slots: number[];
  tz: string;
  /** Show weekday-only column labels (Mon/Wed) instead of dated ones. */
  weekdayOnly?: boolean;
  granularityMin?: number;
  selected: Set<number>;
  /**
   * Called with the new "free" set — and, when `maybe` is given, the new
   * "if needed" set as well.
   */
  onChange: (next: Set<number>, nextMaybe?: Set<number>) => void;
  /** Faint background level 0–5 per slot (how many others are free). */
  ghost?: Map<number, number>;
  /** "If needed" slots. Omit to paint plain free/busy. */
  maybe?: Set<number>;
  /** Which mark painting applies when `maybe` is used. */
  brush?: "yes" | "maybe";
  /** Slots taken on the viewer's calendar, shaded grey when not marked free. */
  busy?: Set<number>;
}

/**
 * Paintable availability grid. Renders the poll's absolute slots in the
 * viewer's own timezone and supports click + drag painting (mouse & touch).
 */
export default function AvailabilityGrid({
  slots,
  tz,
  weekdayOnly,
  granularityMin = 30,
  selected,
  onChange,
  ghost,
  maybe,
  brush = "yes",
  busy,
}: Props) {
  const model = useGridModel(slots, tz, weekdayOnly, granularityMin);
  const nav = useSlotNavigation(model);
  const dragging = useRef(false);
  const mode = useRef<"add" | "remove">("add");
  const working = useRef<Set<number>>(selected);
  const workingMaybe = useRef<Set<number> | undefined>(maybe);
  working.current = selected;
  workingMaybe.current = maybe;

  function apply(ms: number) {
    const yes = working.current;
    const may = workingMaybe.current;
    if (!may) {
      const next = new Set(yes);
      if (mode.current === "add") next.add(ms);
      else next.delete(ms);
      if (next.size !== yes.size) {
        working.current = next;
        onChange(next);
        tick();
      }
      return;
    }
    // Two marks: painting one removes the other from that slot.
    const target = brush === "maybe" ? may : yes;
    const other = brush === "maybe" ? yes : may;
    const nextTarget = new Set(target);
    const nextOther = new Set(other);
    if (mode.current === "add") {
      nextTarget.add(ms);
      nextOther.delete(ms);
    } else nextTarget.delete(ms);
    if (nextTarget.size === target.size && nextOther.size === other.size) return;
    const nextYes = brush === "maybe" ? nextOther : nextTarget;
    const nextMaybe = brush === "maybe" ? nextTarget : nextOther;
    working.current = nextYes;
    workingMaybe.current = nextMaybe;
    onChange(nextYes, nextMaybe);
    tick();
  }

  function slotAtPoint(x: number, y: number): number | null {
    const el = document.elementFromPoint(x, y) as HTMLElement | null;
    const cell = el?.closest("[data-slot]") as HTMLElement | null;
    if (!cell) return null;
    const ms = Number(cell.dataset.slot);
    return Number.isFinite(ms) ? ms : null;
  }

  function toggle(ms: number) {
    const target = maybe && brush === "maybe" ? maybe : selected;
    mode.current = target.has(ms) ? "remove" : "add";
    apply(ms);
  }

  function onPointerDown(e: React.PointerEvent) {
    if (!e.isPrimary || e.button !== 0) return;
    const ms = slotAtPoint(e.clientX, e.clientY);
    if (ms === null) return;
    dragging.current = true;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    nav.setCurrent(ms);
    toggle(ms);
    e.preventDefault();
  }

  function onPointerMove(e: React.PointerEvent) {
    if (!dragging.current) return;
    const ms = slotAtPoint(e.clientX, e.clientY);
    if (ms !== null) apply(ms);
  }

  function endDrag() {
    dragging.current = false;
  }

  const gridStyle = {
    gridTemplateColumns: `${model.hasRepeatedTimes ? 126 : 70}px repeat(${model.columns.length}, minmax(var(--cellw), 1fr))`,
  };

  return (
    <div className="grid-wrap">
      <div
        className="grid grid-paint"
        role="group"
        aria-label={t("Use arrow keys to move and Space to mark a time.")}
        onKeyDown={nav.onKeyDown}
        style={gridStyle}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        <div className="grid-corner" />
        {model.columns.map((c) => (
          <div key={c.key} className="grid-col-head">
            {c.label.split("\n").map((line, i) => (
              <div key={i}>{line}</div>
            ))}
          </div>
        ))}

        {model.rows.map((r, i) => (
          <RowFragment
            key={r.key}
            rowKey={r.key}
            rowIndex={i}
            nav={nav}
            toggle={toggle}
            rowLabel={r.label}
            onHour={r.onHour}
            first={i === 0}
            last={i === model.rows.length - 1}
            columns={model.columns}
            cells={model.cells}
            selected={selected}
            ghost={ghost}
            maybe={maybe}
            busy={busy}
          />
        ))}
        <div className="grid-time-end">
          <span>{model.endLabel}</span>
        </div>
      </div>
    </div>
  );
}

function RowFragment({
  rowKey,
  rowIndex,
  nav,
  toggle,
  rowLabel,
  onHour,
  first,
  last,
  columns,
  cells,
  selected,
  ghost,
  maybe,
  busy,
}: {
  rowKey: number;
  rowIndex: number;
  nav: ReturnType<typeof useSlotNavigation>;
  toggle: (ms: number) => void;
  rowLabel: string;
  onHour: boolean;
  first: boolean;
  last: boolean;
  columns: { key: string; label: string }[];
  cells: Map<string, number>;
  selected: Set<number>;
  ghost?: Map<number, number>;
  maybe?: Set<number>;
  busy?: Set<number>;
}) {
  return (
    <>
      <div className={`grid-time-head${first ? " first" : ""}`}>
        {onHour && <span>{rowLabel}</span>}
      </div>
      {columns.map((c, ci) => {
        const edge =
          (onHour ? " hour" : "") +
          (last ? " row-last" : "") +
          (ci === columns.length - 1 ? " col-last" : "");
        const ms = cells.get(`${c.key}|${rowKey}`);
        if (ms === undefined) {
          return <div key={c.key} className={`cell empty${edge}`} />;
        }
        const state = selected.has(ms) ? t("Free") : maybe?.has(ms) ? t("If needed") : busy?.has(ms) ? t("Busy on calendar") : t("Unmarked");
        return (
          <button
            key={c.key}
            type="button"
            data-slot={ms}
            data-col={ci}
            data-row={rowIndex}
            tabIndex={nav.tabStop === ms ? 0 : -1}
            aria-label={`${c.label.replace("\n", " ")} · ${rowLabel} · ${state}`}
            aria-pressed={selected.has(ms) ? true : maybe?.has(ms) ? "mixed" : false}
            onFocus={() => nav.setCurrent(ms)}
            onClick={(e) => {
              // Pointer presses were handled above, including the start of a drag.
              if (e.detail === 0) toggle(ms);
            }}
            className={`cell${
              selected.has(ms)
                ? " sel"
                : maybe?.has(ms)
                ? " maybe"
                : busy?.has(ms)
                ? " busy"
                : ghost
                ? ` g${ghost.get(ms) ?? 0}`
                : ""
            }${edge}`}
          />
        );
      })}
    </>
  );
}
