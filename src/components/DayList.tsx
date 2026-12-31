import { useMemo, useRef, useState } from "react";
import { slotRange } from "../lib/slots";
import Icon from "./Icon";
import { useGridModel } from "./useGridModel";
import { t } from "../lib/i18n";
import { tick } from "../lib/native";

interface Props {
  slots: number[];
  tz: string;
  weekdayOnly?: boolean;
  granularityMin?: number;
  selected: Set<number>;
  onChange: (next: Set<number>, nextMaybe?: Set<number>) => void;
  /** "If needed" slots; when given, a tap cycles free → if needed → clear. */
  maybe?: Set<number>;
  /** How many *other* people are free at each slot. */
  othersFree: Map<number, number>;
  othersTotal: number;
  /** Slots taken on the viewer's calendar. */
  busy?: Set<number>;
}

/**
 * Phone-sized availability picker: one day at a time, each 30-minute block a
 * full-width tap target, with a small "n/N free" bar for the rest of the group.
 * Avoids drag-painting a wide grid on a touch screen. Dragging down the
 * checkboxes marks a run of blocks in one stroke; the rest of each row still
 * scrolls the page.
 */
export default function DayList({
  slots,
  tz,
  weekdayOnly,
  granularityMin = 30,
  selected,
  onChange,
  othersFree,
  othersTotal,
  maybe,
  busy,
}: Props) {
  const model = useGridModel(slots, tz, weekdayOnly, granularityMin);
  const [activeDay, setDay] = useState(0);
  const day = Math.min(activeDay, model.columns.length - 1);
  const col = model.columns[day];
  const tabs = useRef<HTMLDivElement>(null);

  function selectDay(index: number) {
    setDay(index);
    const tab = tabs.current?.querySelectorAll("button")[index];
    tab?.focus({ preventScroll: true });
    tab?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  const dayRanges = useMemo(() => model.rows.map((r) => {
    const ms = col && model.cells.get(`${col.key}|${r.key}`);
    return ms === undefined ? "" : slotRange(ms, tz, granularityMin);
  }), [model, col, tz, granularityMin]);

  function toggle(ms: number) {
    const next = new Set(selected);
    if (!maybe) {
      if (next.has(ms)) next.delete(ms);
      else next.add(ms);
      onChange(next);
      return;
    }
    const nextMaybe = new Set(maybe);
    if (next.has(ms)) {
      next.delete(ms);
      nextMaybe.add(ms);
    } else if (nextMaybe.has(ms)) {
      nextMaybe.delete(ms);
    } else {
      next.add(ms);
    }
    onChange(next, nextMaybe);
  }

  const isLast = day >= model.columns.length - 1;

  /** This day's slots, top to bottom. */
  const daySlots = (c: typeof col) =>
    model.rows
      .map((r) => ({ key: r.key, ms: model.cells.get(`${c.key}|${r.key}`) }))
      .filter((x): x is { key: number; ms: number } => x.ms !== undefined);

  /** Mark (or clear) a set of slots as free in one go. */
  function setMany(list: number[], on: boolean) {
    const next = new Set(selected);
    const nextMaybe = maybe ? new Set(maybe) : undefined;
    for (const ms of list) {
      if (on) next.add(ms);
      else next.delete(ms);
      nextMaybe?.delete(ms);
    }
    onChange(next, nextMaybe);
    tick();
  }

  /** Copy the previous day's marks onto this day, row for row. */
  function copyPrevious() {
    const prev = model.columns[day - 1];
    if (!prev) return;
    const next = new Set(selected);
    const nextMaybe = maybe ? new Set(maybe) : undefined;
    for (const r of model.rows) {
      const from = model.cells.get(`${prev.key}|${r.key}`);
      const to = model.cells.get(`${col.key}|${r.key}`);
      if (from === undefined || to === undefined) continue;
      next.delete(to);
      nextMaybe?.delete(to);
      if (selected.has(from)) next.add(to);
      else if (maybe?.has(from)) nextMaybe?.add(to);
    }
    onChange(next, nextMaybe);
    tick();
  }

  // Drag down the checkboxes to mark several blocks in one stroke.
  const drag = useRef<{ on: boolean; startMs: number; moved: boolean; last: number } | null>(null);
  const suppressClick = useRef(false);
  const working = useRef({ selected, maybe });
  working.current = { selected, maybe };

  function paint(ms: number, on: boolean) {
    const cur = working.current;
    if (on ? cur.selected.has(ms) : !cur.selected.has(ms) && !cur.maybe?.has(ms)) return;
    const next = new Set(cur.selected);
    const nextMaybe = cur.maybe ? new Set(cur.maybe) : undefined;
    if (on) next.add(ms);
    else next.delete(ms);
    nextMaybe?.delete(ms);
    working.current = { selected: next, maybe: nextMaybe };
    onChange(next, nextMaybe);
    tick();
  }

  function slotAt(x: number, y: number): number | null {
    const el = (document.elementFromPoint(x, y) as HTMLElement | null)?.closest("[data-slot]") as HTMLElement | null;
    const ms = el ? Number(el.dataset.slot) : NaN;
    return Number.isFinite(ms) ? ms : null;
  }

  function onHandleDown(e: React.PointerEvent, ms: number) {
    const marked = selected.has(ms) || !!maybe?.has(ms);
    drag.current = { on: !marked, startMs: ms, moved: false, last: ms };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }
  function onHandleMove(e: React.PointerEvent) {
    const d = drag.current;
    if (!d) return;
    // Sample along the row's middle, so a slightly crooked stroke still counts.
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const ms = slotAt(rect.left + rect.width + 24, e.clientY);
    if (ms === null || ms === d.last) return;
    if (!d.moved) {
      d.moved = true;
      paint(d.startMs, d.on);
    }
    d.last = ms;
    paint(ms, d.on);
  }
  function onHandleUp() {
    // A stroke already did the work: don't let the click that follows toggle the first row back.
    if (drag.current?.moved) {
      suppressClick.current = true;
      window.setTimeout(() => (suppressClick.current = false), 0);
    }
    drag.current = null;
  }

  if (!col) return null;
  const todays = daySlots(col).map((x) => x.ms);
  const anyToday = todays.some((ms) => selected.has(ms) || maybe?.has(ms));
  const allToday = todays.length > 0 && todays.every((ms) => selected.has(ms));

  return (
    <div className="daylist">
      <div className="day-tabs" ref={tabs} role="group" aria-label={t("Days")}>
        {model.columns.map((c, i) => {
          const [dow, date] = c.label.split("\n");
          const has = model.rows.some((r) => {
            const ms = model.cells.get(`${c.key}|${r.key}`);
            return ms !== undefined && (selected.has(ms) || maybe?.has(ms));
          });
          return (
            <button
              type="button"
              key={c.key}
              aria-pressed={i === day}
              aria-label={c.label.replace("\n", " ")}
              className={`day-tab${i === day ? " on" : ""}`}
              onClick={() => selectDay(i)}
            >
              <span className="day-tab-dow">{weekdayOnly ? dow.slice(0, 3) : dow}</span>
              {date && <span className="day-tab-date">{date}</span>}
              {has && <span className="day-tab-dot" />}
            </button>
          );
        })}
      </div>

      <div className="day-quick">
        <button type="button" className="chip" disabled={allToday} onClick={() => setMany(todays, true)}>
          {t("Select all times")}
        </button>
        {day > 0 && (
          <button type="button" className="chip" onClick={copyPrevious}>
            <Icon name="copy" size={13} /> {t("Copy previous day")}
          </button>
        )}
        <button type="button" className="chip" disabled={!anyToday} onClick={() => setMany(todays, false)}>
          {t("Clear")}
        </button>
      </div>
      <div className="daylist-head">
        <span>
          {maybe
            ? t("Tap once for Free, twice for If needed and again to clear. Drag down the boxes to select more than one.")
            : t("Tap a time or drag along the boxes to select several slots.")}
        </span>
        {othersTotal > 0 && <span>{t("Others free")}</span>}
      </div>
      <div className="daylist-rows">
        {model.rows.map((r, i) => {
          const ms = model.cells.get(`${col.key}|${r.key}`);
          if (ms === undefined) return null;
          const mine = selected.has(ms);
          const ifNeeded = !mine && !!maybe?.has(ms);
          const taken = !mine && !ifNeeded && !!busy?.has(ms);
          const n = othersFree.get(ms) ?? 0;
          return (
            <button
              type="button"
              key={r.key}
              className={`slot-row${mine ? " on" : ifNeeded ? " maybe" : taken ? " busy" : ""}`}
              data-slot={ms}
              aria-pressed={mine ? true : ifNeeded ? "mixed" : false}
              onClick={() => {
                if (suppressClick.current) return;
                toggle(ms);
                tick();
              }}
            >
              <span
                className="slot-check"
                onPointerDown={(e) => onHandleDown(e, ms)}
                onPointerMove={onHandleMove}
                onPointerUp={onHandleUp}
                onPointerCancel={onHandleUp}
              >
                <Icon name="check" size={14} strokeWidth={3} />
              </span>
              <span className="slot-time">
                {dayRanges[i]}
                {ifNeeded && <span className="slot-tag">{t("If needed")}</span>}
                {taken && <span className="slot-tag slot-tag-busy">{t("Busy on calendar")}</span>}
              </span>
              {othersTotal > 0 && (
                <span className="slot-others">
                  <span className="slot-bar">
                    <span style={{ width: `${(n / othersTotal) * 100}%` }} />
                  </span>
                  <span className={n === othersTotal ? "slot-count all" : "slot-count"}>
                    {n}/{othersTotal}
                  </span>
                </span>
              )}
            </button>
          );
        })}
      </div>
      {!isLast && (
        <button type="button" className="btn btn-block" onClick={() => selectDay(day + 1)}>
          {t("Next day")} <Icon name="arrowRight" />
        </button>
      )}
    </div>
  );
}
