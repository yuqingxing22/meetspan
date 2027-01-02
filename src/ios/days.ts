import { reducedMotion } from "../lib/native";
import { play, SPRING } from "./spring";

const x = (px: number) => ({ transform: `translate3d(${px}px, 0, 0)` });
/** Room between two days as one pushes the other out. */
const GAP = 24;

/**
 * Turns to another day, or another question: the old one leaves on one side as
 * the new one comes in from the other. Call it right before the content
 * changes. `from` is where a finger had already moved it; `scrolled` is how
 * far the page is about to jump back to its top.
 */
export function turnDay(list: HTMLElement, way: number, from = 0, scrolled = 0) {
  list.style.transform = "";
  if (!way || reducedMotion() || typeof list.animate !== "function") return;
  list.parentElement?.querySelector(":scope > [data-gone]")?.remove();
  const old = list.cloneNode(true) as HTMLElement;
  old.querySelectorAll("dialog").forEach((el) => el.remove());
  old.dataset.gone = "";
  old.setAttribute("aria-hidden", "true");
  old.setAttribute("inert", "");
  Object.assign(old.style, {
    position: "absolute", top: list.offsetTop - scrolled + "px", left: list.offsetLeft + "px", width: list.offsetWidth + "px", margin: "0", pointerEvents: "none",
  });
  list.parentElement!.append(old);
  const far = (window.innerWidth + GAP) * way;
  const timing = { duration: 420, easing: SPRING };
  play(list, [x(far + from), x(0)], timing);
  const gone = play(old, [x(from), x(-far)], { ...timing, fill: "both" });
  if (gone) gone.onfinish = gone.oncancel = () => old.remove();
}

/** Swipe sideways over a day's times to see the day before or after. The days themselves stay one tap away above. */
export function swipeDays(list: HTMLElement, can: (by: number) => boolean, go: (by: number, from: number) => void): () => void {
  let start: { x: number; y: number } | undefined;
  let trail: { x: number; at: number }[] = [];
  let dx = 0, on = false;
  const settle = () => {
    if (on) {
      play(list, [x(parseFloat(list.dataset.at || "0")), x(0)], { duration: 320, easing: SPRING });
      list.style.transform = "";
    }
    start = undefined;
    on = false;
  };
  const down = (e: TouchEvent) => {
    const p = e.touches[0];
    // The edge of the screen is for going back.
    start = e.touches.length > 1 || p.clientX <= 24 ? undefined : { x: p.clientX, y: p.clientY };
    trail = [];
    on = false;
  };
  const move = (e: TouchEvent) => {
    if (!start) return;
    const p = e.touches[0];
    dx = p.clientX - start.x;
    if (!on) {
      const dy = Math.abs(p.clientY - start.y);
      // Holding a time first marks several instead.
      if (list.querySelector("[data-held]") || (dy > 10 && dy > Math.abs(dx))) return void (start = undefined);
      if (Math.abs(dx) < 12 || Math.abs(dx) < dy * 1.6) return;
      on = true;
    }
    if (e.cancelable) e.preventDefault();
    trail = [...trail.filter((t) => e.timeStamp - t.at < 90), { x: p.clientX, at: e.timeStamp }];
    const at = can(dx < 0 ? 1 : -1) ? dx : dx / 4;
    list.dataset.at = String(at);
    list.style.transform = `translate3d(${at}px, 0, 0)`;
  };
  const up = (e: TouchEvent) => {
    if (!start || !on) return void (start = undefined);
    const speed = trail.length ? (e.changedTouches[0].clientX - trail[0].x) / Math.max(1, e.timeStamp - trail[0].at) : 0;
    const by = dx < 0 ? 1 : -1;
    if (Math.abs(dx + speed * 160) < window.innerWidth * .32 || speed * by > .2 || !can(by)) return settle();
    start = undefined;
    on = false;
    go(by, dx);
  };
  list.addEventListener("touchstart", down, { passive: true });
  list.addEventListener("touchmove", move, { passive: false });
  list.addEventListener("touchend", up);
  list.addEventListener("touchcancel", settle);
  return () => {
    list.removeEventListener("touchstart", down);
    list.removeEventListener("touchmove", move);
    list.removeEventListener("touchend", up);
    list.removeEventListener("touchcancel", settle);
  };
}
