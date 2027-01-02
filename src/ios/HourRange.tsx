import { useRef, type KeyboardEvent, type PointerEvent, type ReactElement } from "react";
import { hourLabel } from "../components/useHourOptions";
import { tick } from "../lib/native";
import { say } from "../lib/social";

interface Props {
  start: number;
  end: number;
  onChange: (start: number, end: number) => void;
  options: { from: ReactElement[]; to: ReactElement[] };
}

/**
 * A whole day on one band, night to night, with the hours people can choose
 * between two handles. The two large times are system pickers for anyone who
 * would rather not drag.
 */
export default function HourRange({ start, end, onChange, options }: Props) {
  const track = useRef<HTMLDivElement>(null);
  const held = useRef<"start" | "end">();
  const now = useRef({ start, end });
  now.current = { start, end };

  function move(which: "start" | "end", hour: number) {
    const { start: a, end: b } = now.current;
    const next = which === "start"
      ? [Math.max(0, Math.min(hour, b - 1)), b]
      : [a, Math.min(24, Math.max(hour, a + 1))];
    if (next[0] === a && next[1] === b) return;
    now.current = { start: next[0], end: next[1] };
    tick();
    onChange(next[0], next[1]);
  }
  function hourAt(x: number) {
    const box = track.current!.getBoundingClientRect();
    return Math.round(((x - box.left) / box.width) * 24);
  }
  function down(e: PointerEvent) {
    if (!e.isPrimary || e.button !== 0) return;
    const hour = hourAt(e.clientX);
    const { start: a, end: b } = now.current;
    held.current = Math.abs(hour - a) < Math.abs(hour - b) || (hour < a) ? "start" : "end";
    e.currentTarget.setPointerCapture(e.pointerId);
    move(held.current, hour);
  }
  function keys(which: "start" | "end") {
    return (e: KeyboardEvent) => {
      const by = e.key === "ArrowRight" || e.key === "ArrowUp" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowDown" ? -1 : 0;
      if (!by) return;
      e.preventDefault();
      move(which, (which === "start" ? start : end) + by);
    };
  }
  const at = (h: number) => `${(h / 24) * 100}%`;
  return (
    <div className="hours">
      <div className="hours-values">
        <label>
          <span>{say("从", "From")}</span>
          <select value={start} onChange={(e) => {
            const from = Number(e.target.value);
            onChange(from, Math.max(end, from + 1));
          }}>{options.from}</select>
        </label>
        <i aria-hidden="true" />
        <label>
          <span>{say("到", "To")}</span>
          <select value={end} onChange={(e) => {
            const to = Number(e.target.value);
            onChange(Math.min(start, to - 1), to);
          }}>{options.to}</select>
        </label>
      </div>
      <div
        className="hours-track"
        ref={track}
        onPointerDown={down}
        onPointerMove={(e) => held.current && move(held.current, hourAt(e.clientX))}
        onPointerUp={() => { held.current = undefined; }}
        onPointerCancel={() => { held.current = undefined; }}
      >
        <span className="hours-off" style={{ left: 0, width: at(start) }} />
        <span className="hours-off" style={{ left: at(end), right: 0 }} />
        <span className="hours-on" style={{ left: at(start), width: at(end - start) }} />
        {(["start", "end"] as const).map((which) => {
          const value = which === "start" ? start : end;
          return (
            <span
              key={which}
              className="hours-thumb"
              style={{ left: at(value) }}
              role="slider"
              tabIndex={0}
              aria-label={which === "start" ? say("开始时间", "Start time") : say("结束时间", "End time")}
              aria-valuemin={which === "start" ? 0 : start + 1}
              aria-valuemax={which === "start" ? end - 1 : 24}
              aria-valuenow={value}
              aria-valuetext={hourLabel(value)}
              onKeyDown={keys(which)}
            />
          );
        })}
      </div>
      <div className="hours-scale" aria-hidden="true">
        {[0, 6, 12, 18, 0].map((h, i) => <span key={i}>{hourLabel(h, true)}</span>)}
      </div>
    </div>
  );
}
