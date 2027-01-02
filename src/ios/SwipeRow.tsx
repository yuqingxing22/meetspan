import { useEffect, useRef, useState, type ReactNode } from "react";
import Icon, { type IconName } from "../components/Icon";
import { tap, tick } from "../lib/native";
import Peek from "./Peek";

export interface Action {
  label: string;
  icon: IconName;
  onSelect: () => void;
  danger?: boolean;
}

const WIDTH = 76;
/** How long a row is held before its menu opens. */
const HOLD = 420;
/** One row at a time shows its actions. */
let shut: (() => void) | undefined;

/**
 * A list row that slides left to show what can be done with it. Swiped all the
 * way it does the last of them, and held it lifts up with the same choices in
 * a menu. Everything here is also in the screen the row opens, for people who
 * don't swipe.
 */
export default function SwipeRow({ actions, open: enter, id, children }: {
  actions: Action[];
  /** What a tap on the row does, as the first choice of the menu. */
  open: Action;
  /** Names the row for useRowMotion. */
  id?: string;
  children: ReactNode;
}) {
  const row = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [lifted, setLifted] = useState(false);
  const state = useRef({ open: false, moved: false });
  const lift = useRef(false);
  lift.current = lifted;
  const width = actions.length * WIDTH;
  const last = useRef<Action>();
  last.current = actions[actions.length - 1];

  useEffect(() => {
    const el = row.current!;
    let from: { x: number; y: number; at: number } | undefined;
    let dx = 0, full = false;
    let timer: number | undefined;
    const slip = el.parentElement!;
    const release = () => {
      window.clearTimeout(timer);
      slip.removeAttribute("data-press");
    };
    const place = (x: number, slide: boolean) => {
      el.style.transition = slide ? "" : "none";
      el.style.transform = x ? `translateX(${x}px)` : "";
      slip.toggleAttribute("data-out", !!x);
      slip.toggleAttribute("data-held", !slide);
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
      // The actions shrink back along with the row, or it would cover the first of them.
      slip.style.setProperty("--shown", width + "px");
      place(next ? -width : 0, true);
    };
    const down = (e: TouchEvent) => {
      state.current.moved = false;
      dx = 0;
      from = e.touches.length > 1 ? undefined : { x: e.touches[0].clientX, y: e.touches[0].clientY, at: e.timeStamp };
      release();
      if (!from || state.current.open) return;
      // It gives a little under the finger first.
      timer = window.setTimeout(() => {
        slip.dataset.press = "";
        timer = window.setTimeout(() => {
          release();
          if (!from) return;
          from = undefined;
          state.current.moved = true;
          tap();
          setLifted(true);
        }, HOLD - 130);
      }, 130);
    };
    const move = (e: TouchEvent) => {
      if (!from) return;
      dx = e.touches[0].clientX - from.x;
      const dy = Math.abs(e.touches[0].clientY - from.y);
      if (Math.hypot(dx, dy) > 8) release();
      if (!state.current.moved) {
        if (dy > 8 && dy > Math.abs(dx)) return void (from = undefined);
        if (Math.abs(dx) < 8) return;
        state.current.moved = true;
      }
      const x = (state.current.open ? -width : 0) + dx;
      // Far enough, the last action takes the whole width and letting go does it.
      const now = -x > Math.max(width + 60, el.offsetWidth * .58);
      if (now !== full) {
        full = now;
        slip.toggleAttribute("data-full", full);
        tap();
      }
      slip.style.setProperty("--shown", Math.max(width, -x) + "px");
      place(x > 0 ? 0 : x, false);
    };
    const up = (e: TouchEvent) => {
      release();
      if (!from || !state.current.moved) return void (from = undefined);
      const quick = Math.abs(dx) / Math.max(1, e.timeStamp - from.at) > .4;
      from = undefined;
      if (full) {
        full = false;
        slip.removeAttribute("data-full");
        set(false);
        return last.current?.onSelect();
      }
      set(quick ? dx < 0 : (state.current.open ? -width : 0) + dx < -width / 2);
    };
    // A tap anywhere else puts the row back, as does scrolling away from it. On the
    // list that is all it does; the bars around it answer as always.
    const away = (e: Event) => {
      if (!state.current.open || !(e.target instanceof Element) || slip.contains(e.target)) return;
      close();
      if (!e.target.closest(".ios-page") || e.target.closest("header")) return;
      const swallow = (click: Event) => {
        click.preventDefault();
        click.stopPropagation();
      };
      const over = () => window.setTimeout(() => window.removeEventListener("click", swallow, true), 60);
      window.addEventListener("click", swallow, true);
      for (const type of ["pointerup", "pointercancel"]) window.addEventListener(type, over, { once: true });
    };
    const scrolled = () => state.current.open && close();
    el.addEventListener("touchstart", down, { passive: true });
    el.addEventListener("touchmove", move, { passive: true });
    el.addEventListener("touchend", up);
    const lost = () => {
      release();
      from = undefined;
      full = false;
      slip.removeAttribute("data-full");
      if (state.current.moved && !lift.current) close();
    };
    el.addEventListener("touchcancel", lost);
    document.addEventListener("pointerdown", away);
    window.addEventListener("scroll", scrolled, { passive: true });
    return () => {
      release();
      if (shut === close) shut = undefined;
      el.removeEventListener("touchstart", down);
      el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", up);
      el.removeEventListener("touchcancel", lost);
      document.removeEventListener("pointerdown", away);
      window.removeEventListener("scroll", scrolled);
    };
  }, [width]);

  return (
    <div className="slip" data-row={id} data-lifted={lifted || undefined}>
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
      {lifted && row.current && <Peek row={row.current} items={[enter, ...actions]} onClose={() => setLifted(false)} />}
    </div>
  );
}
