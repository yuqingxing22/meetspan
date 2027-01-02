import { useEffect, useLayoutEffect, useRef } from "react";
import { tick } from "../lib/native";

const CHOSEN = "[data-on], [aria-pressed=true], [aria-current]:not([aria-current=false])";

/**
 * The shape behind the chosen item of a row of tabs or segments. It glides to
 * the next one, and a finger can slide it along the row. Goes last inside the
 * row. `lazy` waits for the finger to lift before choosing, for tabs that
 * open another screen.
 */
export default function Thumb({ lazy }: { lazy?: boolean }) {
  const thumb = useRef<HTMLElement>(null);
  const held = useRef(false);
  const at = useRef<Element | null>(null);

  const items = () => [...thumb.current!.parentElement!.children].filter((el): el is HTMLElement => el !== thumb.current);
  const rest = () => {
    const el = thumb.current, row = el?.parentElement;
    if (!el || !row) return;
    const on = items().find((item) => item.matches(CHOSEN));
    el.hidden = !on;
    if (!on) return void (at.current = null);
    if (at.current && at.current !== on) row.dataset.live = "";
    // The first time it is simply there.
    if (!at.current) {
      el.style.transition = "none";
      requestAnimationFrame(() => { el.style.transition = ""; });
    }
    at.current = on;
    el.style.width = on.offsetWidth + "px";
    el.style.transform = `translate3d(${on.offsetLeft}px, 0, 0)`;
  };
  // Every time the row is drawn again, as the choice may be another.
  useLayoutEffect(() => {
    if (!held.current) rest();
  });

  useEffect(() => {
    const el = thumb.current!, row = el.parentElement!;
    const sizes = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(() => { if (!held.current) rest(); });
    sizes?.observe(row);
    let from: { x: number; y: number } | undefined;
    let over: HTMLElement | undefined;
    const down = (e: TouchEvent) => {
      const p = e.touches[0];
      // A row that is too long scrolls instead.
      from = e.touches.length > 1 || row.scrollWidth > row.clientWidth + 1 ? undefined : { x: p.clientX, y: p.clientY };
    };
    const move = (e: TouchEvent) => {
      if (!from) return;
      const p = e.touches[0];
      if (!held.current) {
        const dx = Math.abs(p.clientX - from.x), dy = Math.abs(p.clientY - from.y);
        if (dy > 10 && dy > dx) return void (from = undefined);
        if (dx < 8) return;
        held.current = true;
        over = items().find((item) => item.matches(CHOSEN));
        row.dataset.slide = "";
      }
      if (e.cancelable) e.preventDefault();
      const left = row.getBoundingClientRect().left;
      const all = items();
      const near = all.reduce((a, b) => {
        const d = (item: HTMLElement) => Math.abs(left + item.offsetLeft + item.offsetWidth / 2 - p.clientX);
        return d(b) < d(a) ? b : a;
      });
      const first = all[0].offsetLeft, last = all[all.length - 1];
      const x = Math.max(first, Math.min(p.clientX - left - near.offsetWidth / 2, last.offsetLeft + last.offsetWidth - near.offsetWidth));
      el.style.width = near.offsetWidth + "px";
      el.style.transform = `translate3d(${x}px, 0, 0)`;
      if (near === over) return;
      over?.removeAttribute("data-over");
      over = near;
      if (lazy) {
        near.dataset.over = "";
        tick();
      } else near.click();
    };
    const up = (e: TouchEvent) => {
      from = undefined;
      if (!held.current) return;
      held.current = false;
      delete row.dataset.slide;
      const to = over;
      over?.removeAttribute("data-over");
      over = undefined;
      if (lazy && e.type === "touchend" && to && !to.matches(CHOSEN)) to.click();
      // The tabs move it as they change; otherwise it goes back into place.
      requestAnimationFrame(rest);
    };
    row.addEventListener("touchstart", down, { passive: true });
    row.addEventListener("touchmove", move, { passive: false });
    row.addEventListener("touchend", up);
    row.addEventListener("touchcancel", up);
    return () => {
      sizes?.disconnect();
      row.removeEventListener("touchstart", down);
      row.removeEventListener("touchmove", move);
      row.removeEventListener("touchend", up);
      row.removeEventListener("touchcancel", up);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lazy]);

  return <i ref={thumb} className="thumb" aria-hidden="true" />;
}
