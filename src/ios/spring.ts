/**
 * Motion in the app follows springs, the way iOS moves things: quick to
 * answer, and slowing down into place. CSS can play one as a list of points
 * (iOS 17.2 and later); older systems get the closest plain curve.
 */
const points = (at: (t: number) => number, n = 28) =>
  "linear(" + Array.from({ length: n + 1 }, (_, i) => (i === n ? 1 : +at(i / n).toFixed(4))).join(", ") + ")";

/** Settles without passing its end: whole screens and sheets. */
const calm = (t: number) => 1 - (1 + 9 * t) * Math.exp(-9 * t);

/** Passes its end a little, then comes back: small things that were touched. */
const springy = (damping: number) => (t: number) => {
  const w = 6.4 / damping, wd = w * Math.sqrt(1 - damping * damping);
  return 1 - Math.exp(-damping * w * t) * (Math.cos(wd * t) + (damping * w / wd) * Math.sin(wd * t));
};

const springs = typeof CSS !== "undefined" && !!CSS.supports?.("animation-timing-function", "linear(0, 1)");
export const SPRING = springs ? points(calm) : "cubic-bezier(.22, .8, .2, 1)";
export const BOUNCE = springs ? points(springy(.62)) : "cubic-bezier(.34, 1.4, .64, 1)";
/** Barely passes it: things that travel far inside something else. */
export const GLIDE = springs ? points(springy(.84)) : "cubic-bezier(.3, 1.06, .4, 1)";

/** The same springs for the style sheets: `var(--spring)`, `var(--bounce)` and `var(--glide)`. */
export function setSprings() {
  if (typeof document === "undefined") return;
  document.documentElement.style.setProperty("--spring", SPRING);
  document.documentElement.style.setProperty("--bounce", BOUNCE);
  document.documentElement.style.setProperty("--glide", GLIDE);
}

/** Plays an animation where the web view can, and says when it is over. Without one it is over at once. */
export function play(el: Element | null | undefined, frames: Keyframe[], options: KeyframeAnimationOptions): Animation | undefined {
  return el && typeof el.animate === "function" ? el.animate(frames, options) : undefined;
}
