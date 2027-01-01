import { memo, useRef } from "react";
import { useGridModel } from "./useGridModel";
import { t } from "../lib/i18n";
import { useSlotNavigation } from "./useSlotNavigation";
import { markSlots, strokeSlots, type Cell, type Mark } from "./slotStroke";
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
  const drag = useRef<{ id: number; last: Cell; mark: Mark; model: typeof model } | null>(null);
  const working = useRef({ selected, maybe });
  working.current = { selected, maybe };

  function apply(list: number[], mark: Mark) {
    const next = markSlots(working.current, list, mark);
    if (!next) return;
    working.current = next;
    onChange(next.selected, next.maybe);
    tick();
  }

  function markAt(ms: number): Mark {
    if (maybe && brush === "maybe") return maybe.has(ms) ? "eraseMaybe" : "maybe";
    return selected.has(ms) ? "eraseYes" : "yes";
  }

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (!e.isPrimary || e.button !== 0 || drag.current) return;
    const button = (e.target as Element).closest<HTMLElement>("button[data-slot]");
    if (!button) return;
    const ms = Number(button.dataset.slot);
    const last = { row: Number(button.dataset.row), col: Number(button.dataset.col) };
    const mark = markAt(ms);
    drag.current = { id: e.pointerId, last, mark, model };
    e.currentTarget.setPointerCapture(e.pointerId);
    nav.setCurrent(ms);
    apply([ms], mark);
    e.preventDefault();
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId || d.model !== model) return;
    const button = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("button[data-slot]");
    if (!button || !e.currentTarget.contains(button)) return;
    const next = { row: Number(button.dataset.row), col: Number(button.dataset.col) };
    if (next.row === d.last.row && next.col === d.last.col) return;
    const slots = strokeSlots(model, d.last, next);
    d.last = next;
    apply(slots, d.mark);
  }

  function endDrag(e: React.PointerEvent<HTMLDivElement>) {
    if (drag.current?.id !== e.pointerId) return;
    if (e.type === "pointerup") onPointerMove(e);
    drag.current = null;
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
        onLostPointerCapture={endDrag}
        onFocus={(e) => {
          const slot = e.target.dataset.slot;
          if (slot !== undefined) nav.setCurrent(Number(slot));
        }}
        onClick={(e) => {
          // Pointer presses already painted on pointerdown.
          if (e.detail !== 0) return;
          const slot = (e.target as HTMLElement).dataset.slot;
          if (slot !== undefined) apply([Number(slot)], markAt(Number(slot)));
        }}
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
            tabStop={nav.tabStop}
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
  tabStop,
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
  tabStop?: number;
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
        const state = selected.has(ms) ? "sel" : maybe?.has(ms) ? "maybe" : busy?.has(ms) ? "busy" : "";
        return (
          <GridCell
            key={c.key}
            ms={ms}
            row={rowIndex}
            col={ci}
            tabStop={tabStop === ms}
            day={c.label}
            time={rowLabel}
            state={state}
            shade={!state && ghost ? ghost.get(ms) ?? 0 : undefined}
            edge={edge}
          />
        );
      })}
    </>
  );
}

// During a drag most cells keep their appearance and accessibility state.
const GridCell = memo(function GridCell({ ms, row, col, tabStop, day, time, state, shade, edge }: {
  ms: number;
  row: number;
  col: number;
  tabStop: boolean;
  day: string;
  time: string;
  state: "sel" | "maybe" | "busy" | "";
  shade?: number;
  edge: string;
}) {
  const label = state === "sel" ? t("Free") : state === "maybe" ? t("If needed") :
    state === "busy" ? t("Busy on calendar") : t("Unmarked");
  const style = state || (shade === undefined ? "" : `g${shade}`);
  return (
    <button
      type="button"
      data-slot={ms}
      data-col={col}
      data-row={row}
      tabIndex={tabStop ? 0 : -1}
      aria-label={`${day.replace("\n", " ")} · ${time} · ${label}`}
      aria-pressed={state === "sel" ? true : state === "maybe" ? "mixed" : false}
      className={`cell${style ? " " + style : ""}${edge}`}
    />
  );
});
