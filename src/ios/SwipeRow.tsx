import { useEffect, useRef, useState, type ReactNode } from "react";
import Icon, { type IconName } from "../components/Icon";
import { tick } from "../lib/native";

interface Action {
  label: string;
  icon: IconName;
  onSelect: () => void;
  danger?: boolean;
}

const WIDTH = 76;
/** One row at a time shows its actions. */
let shut: (() => void) | undefined;

/**
 * A list row that slides left to show what can be done with it. Everything
 * here is also in the screen the row opens, for people who don't swipe.
 */
export default function SwipeRow({ actions, children }: { actions: Action[]; children: ReactNode }) {
  const row = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const state = useRef({ open: false, moved: false });
  const width = actions.length * WIDTH;

  useEffect(() => {
    const el = row.current!;
    let from: { x: number; y: number; at: number } | undefined;
    let dx = 0;
    const place = (x: number, slide: boolean) => {
      el.style.transition = slide ? "" : "none";
      el.style.transform = x ? `translateX(${x}px)` : "";
    };
    const close = () => set(false);
    const set = (next: boolean) => {
      if (next) {
        if (shut !== close) shut?.();
        shut = close;
      } else if (shut === close) shut = undefined;
      if (next && !state.current.open) tick();
      state.current.open = next;
      setOpen(next);
      place(next ? -width : 0, true);
    };
    const down = (e: TouchEvent) => {
      state.current.moved = false;
      dx = 0;
      from = e.touches.length > 1 ? undefined : { x: e.touches[0].clientX, y: e.touches[0].clientY, at: e.timeStamp };
    };
    const move = (e: TouchEvent) => {
      if (!from) return;
      dx = e.touches[0].clientX - from.x;
      const dy = Math.abs(e.touches[0].clientY - from.y);
      if (!state.current.moved) {
        if (dy > 8 && dy > Math.abs(dx)) return void (from = undefined);
        if (Math.abs(dx) < 8) return;
        state.current.moved = true;
      }
      const x = (state.current.open ? -width : 0) + dx;
      place(x > 0 ? 0 : x < -width ? -width + (x + width) / 4 : x, false);
    };
    const up = (e: TouchEvent) => {
      if (!from || !state.current.moved) return void (from = undefined);
      const quick = Math.abs(dx) / Math.max(1, e.timeStamp - from.at) > .4;
      from = undefined;
      set(quick ? dx < 0 : (state.current.open ? -width : 0) + dx < -width / 2);
    };
    // A tap anywhere else puts the row back, as does scrolling away from it.
    const away = (e: Event) => {
      if (state.current.open && !(e.target instanceof Node && el.parentElement?.contains(e.target))) close();
    };
    const scrolled = () => state.current.open && close();
    el.addEventListener("touchstart", down, { passive: true });
    el.addEventListener("touchmove", move, { passive: true });
    el.addEventListener("touchend", up);
    el.addEventListener("touchcancel", close);
    document.addEventListener("pointerdown", away);
    window.addEventListener("scroll", scrolled, { passive: true });
    return () => {
      if (shut === close) shut = undefined;
      el.removeEventListener("touchstart", down);
      el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", up);
      el.removeEventListener("touchcancel", close);
      document.removeEventListener("pointerdown", away);
      window.removeEventListener("scroll", scrolled);
    };
  }, [width]);

  return (
    <div className="slip">
      <div className="slip-actions" aria-hidden={!open || undefined}>
        {actions.map((a) => (
          <button type="button" key={a.label} tabIndex={open ? 0 : -1} data-danger={a.danger || undefined}
            onClick={() => { shut?.(); a.onSelect(); }}>
            <Icon name={a.icon} size={20} />
            <span>{a.label}</span>
          </button>
        ))}
      </div>
      <div ref={row} className="slip-row" onClickCapture={(e) => {
        // The tap that ends a swipe, or closes the row, doesn't open it.
        if (!state.current.moved && !state.current.open) return;
        e.preventDefault();
        e.stopPropagation();
        if (!state.current.moved) shut?.();
        state.current.moved = false;
      }}>
        {children}
      </div>
    </div>
  );
}
