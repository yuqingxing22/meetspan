import { useLayoutEffect, useRef } from "react";
import { reducedMotion } from "../lib/native";
import { play, SPRING } from "./spring";

const topsOf = (el: HTMLElement) => {
  const base = el.getBoundingClientRect().top;
  return new Map([...el.querySelectorAll<HTMLElement>("[data-row]")].map((row) => [row.dataset.row!, row.getBoundingClientRect().top - base]));
};

/** Plays each row from where it was to where it is. Says whether any had moved. */
function glide(el: HTMLElement, before: Map<string, number>, now = topsOf(el)): boolean {
  let moved = [...before.keys()].some((id) => !now.has(id));
  for (const row of el.querySelectorAll<HTMLElement>("[data-row]")) {
    const from = before.get(row.dataset.row!), to = now.get(row.dataset.row!)!;
    if (from !== undefined && Math.abs(from - to) <= 1) continue;
    moved = true;
    if (from === undefined) play(row, [{ opacity: 0, transform: "scale(.96)" }, { opacity: 1, transform: "none" }], { duration: 320, easing: SPRING });
    else play(row, [{ transform: `translateY(${from - to}px)` }, { transform: "none" }], { duration: 440, easing: SPRING });
  }
  return moved;
}

/** From a picture of a list to the list itself, which may have changed meanwhile. */
export const glideFrom = (picture: HTMLElement, page: HTMLElement) => glide(page, topsOf(picture));

/**
 * Rows glide to their new place when one is added, removed or changes
 * section. Mark each with `data-row`; `order` names them in the order shown.
 */
export function useRowMotion<T extends HTMLElement>(order: string) {
  const box = useRef<T>(null);
  const last = useRef<{ order: string; tops: Map<string, number> }>();
  const since = useRef<number>();
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return void (last.current = undefined);
    const tops = topsOf(el);
    const before = last.current;
    last.current = { order, tops };
    // While the list first fills in, rows are simply where they belong.
    since.current ??= performance.now();
    if (!before || before.order === order || performance.now() - since.current < 1200 || reducedMotion()) return;
    glide(el, before.tops, tops);
  });
  return box;
}
