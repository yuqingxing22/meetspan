import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { DateTime } from "luxon";
import { slotRange, slotStart } from "../lib/slots";
import Icon from "./Icon";
import { useGridModel } from "./useGridModel";
import { t } from "../lib/i18n";
import { markSlots, repeatDay, type Mark } from "./slotStroke";
import { ask } from "../lib/ask";
import { isNative, tick } from "../lib/native";
import { nativeUI } from "../lib/nativeUI";
import { say } from "../lib/social";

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
 * scrolls the page. The app shows an hour to a row, so there the stroke starts
 * with a press and hold anywhere on a time.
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
  const [repeated, setRepeated] = useState<number>();
  const day = Math.min(activeDay, model.columns.length - 1);
  const col = model.columns[day];
  const tabs = useRef<HTMLDivElement>(null);

  function selectDay(index: number, from = 0) {
    if (rows.current && index !== day) nativeUI.turnDay?.(rows.current, Math.sign(index - day), from);
    setDay(index);
    const tab = tabs.current?.querySelectorAll("button")[index];
    tab?.focus({ preventScroll: true });
    tab?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  const todays = useMemo(() => col ? model.rows
    .map((r) => model.cells.get(`${col.key}|${r.key}`))
    .filter((ms): ms is number => ms !== undefined) : [], [model, col]);
  const dayRanges = useMemo(() => todays.map((ms) =>
    slotRange(ms, tz, granularityMin)
  ), [todays, tz, granularityMin]);

  const rows = useRef<HTMLDivElement>(null);
  const wave = useRef<number>();
  const working = useRef({ selected, maybe });
  working.current = { selected, maybe };

  function paint(list: number[], mark: Mark) {
    const next = markSlots(working.current, list, mark);
    if (!next) return;
    working.current = next;
    setRepeated(undefined);
    onChange(next.selected, next.maybe);
    tick();
    // A whole part of the day fills in one after another.
    const box = rows.current;
    if (!isNative || !box || list.length < 3) return;
    box.dataset.wave = "";
    window.clearTimeout(wave.current);
    wave.current = window.setTimeout(() => { delete box.dataset.wave; }, 700);
  }

  function toggle(ms: number) {
    if (selected.has(ms)) paint([ms], maybe ? "maybe" : "clear");
    else paint([ms], maybe?.has(ms) ? "clear" : "yes");
  }

  const isLast = day >= model.columns.length - 1;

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

  /** In the app a finished day can stand for all the days after it. */
  async function repeat() {
    const { replaces, ...next } = repeatDay(model, day, { selected, maybe });
    if (replaces && !(await ask({
      title: say("替换后面几天的时间？", "Replace the later days?"),
      body: say("后面几天已经选过的时间，会改成和这一天一样。", "Times you already marked on later days will match this one."),
      yes: say("替换", "Replace"),
    }))) return;
    onChange(next.selected, next.maybe);
    setRepeated(day);
    tick();
  }

  // Drag down the checkboxes to mark several blocks in one stroke.
  const drag = useRef<{
    id: number; last: number; mark: Mark; x: number; list: HTMLElement; slots: number[];
  } | null>(null);
  const suppressClick = useRef(false);

  function onHandleDown(e: React.PointerEvent<HTMLSpanElement>, index: number) {
    if (!e.isPrimary || e.button !== 0 || drag.current) return;
    const list = e.currentTarget.closest<HTMLElement>(".daylist-rows");
    if (!list) return;
    const ms = todays[index];
    const marked = selected.has(ms) || maybe?.has(ms);
    const rect = list.getBoundingClientRect();
    drag.current = {
      id: e.pointerId, last: index, mark: marked ? "clear" : "yes",
      x: rect.left + rect.width / 2, list, slots: todays,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function onHandleMove(e: React.PointerEvent) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId || d.slots !== todays) return;
    // Sample down the middle of this list even if the finger drifts sideways.
    const row = document.elementFromPoint(d.x, e.clientY)?.closest<HTMLElement>(".slot-row");
    if (!row || !d.list.contains(row)) return;
    const index = Number(row.dataset.index);
    if (index === d.last) return;
    suppressClick.current = true;
    const start = d.last;
    d.last = index;
    paint(todays.slice(Math.min(start, index), Math.max(start, index) + 1), d.mark);
  }

  function onHandleUp(e: React.PointerEvent) {
    if (drag.current?.id !== e.pointerId) return;
    if (e.type === "pointerup") onHandleMove(e);
    drag.current = null;
  }

  // In the app: hold a time, then slide over the others.
  const latest = useRef({ todays, paint, day, selectDay, days: model.columns.length });
  latest.current = { todays, paint, day, selectDay, days: model.columns.length };
  const empty = !col;
  useEffect(() => {
    if (!rows.current) return;
    const there = (by: number) => latest.current.day + by >= 0 && latest.current.day + by < latest.current.days;
    return nativeUI.swipeDays?.(rows.current, there, (by, from) => {
      tick();
      latest.current.selectDay(latest.current.day + by, from);
    });
  }, [empty]);
  useEffect(() => {
    const list = rows.current;
    if (!isNative || !list) return;
    let timer: number | undefined;
    let from: Touch | undefined;
    let held: { last: number; mark: Mark; row: HTMLElement } | undefined;
    const rowAt = (p: Touch) => {
      const row = document.elementFromPoint(p.clientX, p.clientY)?.closest<HTMLElement>(".slot-row");
      return row && list.contains(row) ? row : undefined;
    };
    const stop = () => {
      window.clearTimeout(timer);
      held?.row.removeAttribute("data-held");
      from = held = undefined;
    };
    const down = (e: TouchEvent) => {
      stop();
      const row = e.touches.length === 1 ? rowAt(e.touches[0]) : undefined;
      if (!row) return;
      from = e.touches[0];
      timer = window.setTimeout(() => {
        const index = Number(row.dataset.index);
        const ms = latest.current.todays[index];
        const { selected, maybe } = working.current;
        held = { last: index, mark: selected.has(ms) || maybe?.has(ms) ? "clear" : "yes", row };
        row.setAttribute("data-held", "");
        tick();
      }, 280);
    };
    const move = (e: TouchEvent) => {
      const p = e.touches[0];
      if (!held) {
        if (from && Math.hypot(p.clientX - from.clientX, p.clientY - from.clientY) > 8) stop();
        return;
      }
      if (e.cancelable) e.preventDefault();
      const row = rowAt(p);
      const index = row ? Number(row.dataset.index) : held.last;
      if (index === held.last) return;
      // Letting go after a stroke isn't a tap on the time it started from.
      suppressClick.current = true;
      const [a, b] = [Math.min(held.last, index), Math.max(held.last, index)];
      held.last = index;
      latest.current.paint(latest.current.todays.slice(a, b + 1), held.mark);
    };
    list.addEventListener("touchstart", down, { passive: true });
    list.addEventListener("touchmove", move, { passive: false });
    list.addEventListener("touchend", stop);
    list.addEventListener("touchcancel", stop);
    return () => {
      stop();
      list.removeEventListener("touchstart", down);
      list.removeEventListener("touchmove", move);
      list.removeEventListener("touchend", stop);
      list.removeEventListener("touchcancel", stop);
    };
  }, [empty]);

  if (!col) return null;
  const anyToday = todays.some((ms) => selected.has(ms) || maybe?.has(ms));
  const allToday = todays.length > 0 && todays.every((ms) => selected.has(ms));
  // In the app a day reads as morning, afternoon and evening, each one tap to take whole.
  const parts = [
    { name: say("上午", "Morning"), from: 0 }, { name: say("下午", "Afternoon"), from: 12 }, { name: say("晚上", "Evening"), from: 18 },
  ].map(({ name, from }, i, list) => ({
    name,
    slots: todays.filter((ms) => {
      const { hour } = DateTime.fromMillis(ms, { zone: tz });
      return hour >= from && hour < (list[i + 1]?.from ?? 24);
    }),
  })).filter((part) => part.slots.length > 0);
  const row = (ms: number, i: number, n = 0) => {
    const mine = selected.has(ms);
    const ifNeeded = !mine && !!maybe?.has(ms);
    const taken = !mine && !ifNeeded && !!busy?.has(ms);
    const others = othersFree.get(ms) ?? 0;
    // In the app each row is an hour: the half past sits beside the hour.
    const column = isNative && granularityMin === 30 ? (DateTime.fromMillis(ms, { zone: tz }).minute < 30 ? 1 : 2) : undefined;
    return (
      <button
        type="button"
        key={ms}
        className={`slot-row${mine ? " on" : ifNeeded ? " maybe" : taken ? " busy" : ""}`}
        data-slot={ms}
        data-index={i}
        aria-pressed={mine ? true : ifNeeded ? "mixed" : false}
        style={isNative ? { gridColumn: column, "--n": n } as CSSProperties : undefined}
        onClick={(e) => {
          if (e.detail && suppressClick.current) return;
          toggle(ms);
        }}
      >
        <span
          className="slot-check"
          {...(!isNative && {
            onPointerDown: (e: React.PointerEvent<HTMLSpanElement>) => onHandleDown(e, i),
            onPointerMove: onHandleMove,
            onPointerUp: onHandleUp,
            onPointerCancel: onHandleUp,
            onLostPointerCapture: onHandleUp,
          })}
        >
          <Icon name="check" size={14} strokeWidth={3} />
        </span>
        <span className="slot-time">
          {isNative ? <><span aria-hidden="true">{slotStart(ms, tz)}</span><span className="sr-only">{dayRanges[i]}</span></> : dayRanges[i]}
          {ifNeeded && <span className="slot-tag">{t("If needed")}</span>}
          {taken && <span className="slot-tag slot-tag-busy">{t("Busy on calendar")}</span>}
        </span>
        {isNative ? others > 0 && (
          <span className={others === othersTotal ? "slot-count all" : "slot-count"}>
            <Icon name="users" size={14} />
            <span className="sr-only">{t("Others free")} </span>{others}/{othersTotal}
          </span>
        ) : othersTotal > 0 && (
          <span className="slot-others">
            <span className="slot-bar">
              <span style={{ width: `${(others / othersTotal) * 100}%` }} />
            </span>
            <span className={others === othersTotal ? "slot-count all" : "slot-count"}>
              {others}/{othersTotal}
            </span>
          </span>
        )}
      </button>
    );
  };

  return (
    <div className="daylist">
      <div className="day-tabs" ref={tabs} role="group" aria-label={t("Days")} data-week={weekdayOnly || undefined}>
        {model.columns.map((c, i) => {
          const [name, date] = c.label.split("\n");
          // A whole week fits across a phone once the names are short.
          const dow = weekdayOnly && isNative ? name.replace("星期", "周") : name;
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
              {has && <span className="day-tab-dot" style={isNative ? { "--n": Math.max(0, i - day) } as CSSProperties : undefined} />}
            </button>
          );
        })}
      </div>

      {!isNative && <>
        <div className="day-quick">
          <button type="button" className="chip" disabled={allToday} onClick={() => paint(todays, "yes")}>
            {t("Select all times")}
          </button>
          {day > 0 && (
            <button type="button" className="chip" onClick={copyPrevious}>
              <Icon name="copy" size={13} /> {t("Copy previous day")}
            </button>
          )}
          <button type="button" className="chip" disabled={!anyToday} onClick={() => paint(todays, "clear")}>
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
      </>}
      <div className="daylist-rows" ref={rows} onPointerDownCapture={(e) => {
        // A delayed touch click belongs to the preceding stroke until the next press.
        if (e.isPrimary && !drag.current) suppressClick.current = false;
      }}>
        {isNative ? parts.map((part) => {
          const all = part.slots.every((ms) => selected.has(ms));
          return (
            <section key={part.name} className="slot-part">
              <header>
                <h3>{part.name}<small>{slotRange(part.slots[0], tz, Math.round((part.slots[part.slots.length - 1] - part.slots[0]) / 60_000) + granularityMin)}</small></h3>
                {part.slots.some((ms) => selected.has(ms) || maybe?.has(ms)) && (
                  <button type="button" aria-label={part.name + " · " + t("Clear")} onClick={() => paint(part.slots, "clear")}>{t("Clear")}</button>
                )}
                {!all && (
                  <button type="button" aria-label={part.name + " · " + say("全选", "Select all")} onClick={() => paint(part.slots, "yes")}>{say("全选", "Select all")}</button>
                )}
              </header>
              <div>{part.slots.map((ms, n) => row(ms, todays.indexOf(ms), n))}</div>
            </section>
          );
        }) : todays.map((ms, i) => row(ms, i))}
      </div>
      {isNative && <p className="ios-footnote">{granularityMin === 30
        ? say("每格半小时，长按再拖动可以连选。", "Each box is half an hour. Hold one and drag to mark several.")
        : say("长按再拖动可以连选。", "Hold a time and drag to mark several.")}</p>}
      {!isLast && (isNative ? (
        <div className="day-next">
          {anyToday && (
            <button type="button" className="btn" disabled={repeated === day} onClick={() => void repeat()}>
              {repeated === day ? <><Icon name="check" size={17} /> {say("已填到后面几天", "Copied to later days")}</>
                : day === model.columns.length - 2 ? say("下一天也一样", "Same for the next day") : say("后面几天都一样", "Same for later days")}
            </button>
          )}
          <button type="button" className="btn" onClick={(e) => {
            selectDay(day + 1);
            // The next day starts at its first time, not where this one ended.
            e.currentTarget.closest(".daylist")?.scrollIntoView({ block: "start" });
          }}>
            {t("Next day")} <Icon name="arrowRight" size={17} />
          </button>
        </div>
      ) : (
        <button type="button" className="btn btn-block" onClick={() => selectDay(day + 1)}>
          {t("Next day")} <Icon name="arrowRight" />
        </button>
      ))}
    </div>
  );
}
