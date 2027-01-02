import { Component } from "react";
import { getLang } from "../lib/i18n";
import { reducedMotion } from "../lib/native";
import { BOUNCE, play, SPRING } from "./spring";
import { place } from "./system";
import { glideFrom } from "./useRowMotion";

/**
 * Screens lie on top of each other, like in any iPhone app: a new one slides
 * in over the one it was opened from, and going back slides it off again.
 * Only one screen really exists at a time, so the others are pictures: a copy
 * of what was on the glass, taken just before React replaces it.
 */
export type Move = "push" | "back" | "up" | "down" | "tab" | "none";

interface Shot {
  layer: HTMLElement;
  dim: HTMLElement;
  /** Scrolls like the window did. It has no padding, which would push pinned bars down. */
  glass: HTMLElement;
  /** How far the page was scrolled. */
  y: number;
  /** It had its own bar at the bottom, in place of the tabs. */
  bar: boolean;
  lang: string;
  /** Strips inside it that were scrolled sideways. */
  strips: [HTMLElement, number, number][];
}

/** Set as a bar's back button is used, for screens that lie equally deep. */
export const going = { back: false };

/** The screen on display, and how it got there. */
export const stack = { screen: "", depth: 0, move: "none" as Move };
/** What each screen last looked like, and which one it was opened from. */
const shots = new Map<string, Shot>();
const opened = new Map<string, string>();
/** How far each was scrolled: going back returns there, not to the top. */
const heights = new Map<string, number>();
const KEEP = 8;
/** How far the screen below is pushed aside, and how much darker it gets. */
const ASIDE = .28, DIM = .12;
const MS = 440;

/** On a phone a screen's own bar takes the place of the tabs; wider windows show both. */
const covers = (bar: boolean) => bar && window.innerWidth < 700;

const live = <T extends HTMLElement>(what: string) => document.querySelector<T>(`.ios-app:not(.ios-layer) ${what}`);

/** Which screen a route is. Some are only told apart by their query. */
export function screenOf(route: string): string {
  const [path, query = ""] = route.split("?");
  const q = new URLSearchParams(query);
  const part = path === "/settings" && q.get("tab") !== "tour" ? q.get("tab")
    : path === "/contacts" && !q.has("requests") && q.get("tab") !== "friends" ? q.get("group")
    : path.startsWith("/o/") && q.get("view") === "times" ? "times" : null;
  return part ? path + "?" + part : path;
}

const ROOTS = ["/", "/contacts", "/notifications", "/settings"];
/** Full-screen tasks rise from below. */
const TASKS = ["/new", "/tap"];
export const isRoot = (screen: string) => ROOTS.includes(screen);
/** How deep a screen lies: 0 for a tab, 1 for what it opens, 2 for a part of that. */
export const depthOf = (screen: string) =>
  isRoot(screen) ? 0 : screen.startsWith("/o/") && screen.includes("?") ? 2 : 1;

function shoot(): Shot | undefined {
  const page = live<HTMLElement>(".ios-page");
  if (!page) return;
  const copy = page.cloneNode(true) as HTMLElement;
  // What the markup doesn't say: how far strips are scrolled and what pickers show.
  const from = page.querySelectorAll<HTMLElement>("*"), to = copy.querySelectorAll<HTMLElement>("*");
  const strips: Shot["strips"] = [];
  from.forEach((el, i) => {
    if (el.scrollLeft || el.scrollTop) strips.push([to[i], el.scrollLeft, el.scrollTop]);
    if (el instanceof HTMLSelectElement) (to[i] as HTMLSelectElement).value = el.value;
  });
  // Nothing that was only there for a moment.
  copy.querySelectorAll("dialog, canvas, .confetti, .toast, .bar-pop").forEach((el) => el.remove());
  for (const name of ["data-move", "data-stage", "style"]) copy.removeAttribute(name);
  const layer = document.createElement("div");
  layer.className = "app ios-app ios-layer";
  layer.setAttribute("aria-hidden", "true");
  layer.setAttribute("inert", "");
  const content = document.createElement("div");
  content.className = "content";
  content.append(copy);
  const bar = live(".ios-bar");
  const dock = live(".ios-dock");
  if (dock && !bar) content.append(dock.cloneNode(true));
  const dim = document.createElement("i");
  dim.className = "ios-dim";
  const glass = document.createElement("div");
  glass.className = "ios-glass";
  glass.append(content);
  layer.append(glass);
  if (bar) {
    const shown = bar.cloneNode(true) as HTMLElement;
    shown.removeAttribute("style");
    layer.append(shown);
  }
  layer.append(dim);
  return { layer, dim, glass, y: Math.max(0, window.scrollY), bar: !!bar, lang: getLang(), strips };
}

/** Puts a picture on the glass. */
function show(shot: Shot, level: number) {
  shot.layer.style.zIndex = String(level);
  if (!shot.layer.isConnected) document.body.append(shot.layer);
  shot.glass.scrollTop = shot.y;
  for (const [el, left, top] of shot.strips) Object.assign(el, { scrollLeft: left, scrollTop: top });
}

function hide(shot?: Shot) {
  if (!shot) return;
  for (const el of [shot.layer, shot.dim]) {
    el.getAnimations?.().forEach((a) => a.cancel());
    el.removeAttribute("style");
  }
  shot.layer.remove();
}

/** A picture in another language would only be in the way. */
const pictureOf = (screen: string | undefined) => {
  const shot = screen === undefined ? undefined : shots.get(screen);
  return shot?.lang === getLang() ? shot : undefined;
};

/** Ends what is still moving, at its end. */
let finish: (() => void) | undefined;
const settle = () => {
  finish?.();
  finish = undefined;
};

/** Where a swipe let go of the screen, for the animation to take over from. */
let handed: { x: number; speed: number; under?: Shot } | undefined;

const x = (px: number) => ({ transform: `translate3d(${px}px, 0, 0)` });
const y = (px: number) => ({ transform: `translate3d(0, ${px}px, 0)` });

function run(move: Move, left?: Shot, below?: Shot) {
  settle();
  const root = document.documentElement;
  const from = handed;
  handed = undefined;
  const page = live<HTMLElement>(".ios-page");
  if (!page || !left || move === "none" || typeof page.animate !== "function" || reducedMotion()) return hide(from?.under);
  const W = window.innerWidth, H = window.innerHeight;
  const moving: (Animation | undefined)[] = [];
  const start = from?.x ?? 0;
  const ms = from ? Math.max(160, Math.min(MS, (W - start) / Math.max(from.speed, W / MS) * 1.5)) : MS;
  const timing = { duration: ms, easing: SPRING, fill: "both" as const };
  // The tabs stay where they are, unless one of the two screens covers them.
  const tabsMove = covers(left.bar) || covers(!!live(".ios-bar")) || move === "up" || move === "down";
  let cover: Shot | undefined;
  root.dataset.stack = move;
  if (move === "push" || move === "up") {
    show(left, 0);
    page.dataset.stage = "over";
    moving.push(
      play(page, move === "push" ? [x(W), x(0)] : [y(H), y(0)], { ...timing, fill: "backwards" }),
      move === "push" ? play(left.layer, [x(0), x(-W * ASIDE)], timing) : undefined,
      play(left.dim, [{ opacity: 0 }, { opacity: DIM }], timing),
    );
  } else if (move === "back" || move === "down") {
    cover = below;
    if (from?.under !== below) hide(from?.under);
    show(left, tabsMove ? 40 : 3);
    left.layer.dataset.top = "";
    if (tabsMove && move === "back") root.dataset.tabs = "moves";
    const aside = -W * ASIDE * (1 - start / W);
    moving.push(play(left.layer, move === "back" ? [x(start), x(W + 24)] : [y(0), y(H + 24)], timing));
    if (cover) {
      show(cover, 2);
      if (move === "back") moving.push(play(cover.layer, [x(aside), x(0)], timing));
      moving.push(play(cover.dim, [{ opacity: DIM * (1 - start / W) }, { opacity: 0 }], timing));
    } else if (move === "back") moving.push(play(page, [x(aside), x(0)], { ...timing, fill: "backwards" }));
  } else {
    // Between tabs: a short step in the direction of the tab, the old list fading under it.
    const way = ROOTS.indexOf(stack.screen) > lastRoot ? 1 : -1;
    show(left, 3);
    left.layer.dataset.clear = "";
    moving.push(
      play(left.layer, [{ opacity: 1, ...x(0) }, { opacity: 0, ...x(-14 * way) }], { duration: 130, easing: "ease-out", fill: "both" }),
      play(page, [{ opacity: 0, ...x(30 * way) }, { opacity: 1, ...x(0) }], { duration: 380, easing: SPRING, fill: "backwards" }),
    );
  }
  let over = false;
  const uncover = () => cover && hide(cover);
  const end = () => {
    if (over) return;
    over = true;
    window.removeEventListener("touchstart", uncover);
    moving.forEach((a) => a?.cancel());
    hide(left);
    delete left.layer.dataset.top;
    delete left.layer.dataset.clear;
    hide(cover);
    delete page.dataset.stage;
    delete root.dataset.stack;
    delete root.dataset.tabs;
    if (finish === end) finish = undefined;
  };
  finish = end;
  // A finger on the list wants the real one, not its picture.
  window.addEventListener("touchstart", uncover, { once: true, passive: true });
  const last = move === "tab" ? moving[1] : moving[0];
  const done = () => {
    if (over) return;
    if (!cover?.layer.isConnected) return end();
    hide(left);
    delete root.dataset.tabs;
    // Rows that changed place meanwhile glide there; anything else shows as the picture gives way.
    const picture = cover.layer.querySelector<HTMLElement>(".ios-page");
    if (picture && glideFrom(picture, page)) return end();
    const fade = play(cover.layer, [{ opacity: 1 }, { opacity: 0 }], { duration: 140, fill: "both" });
    if (!fade) return end();
    fade.onfinish = end;
  };
  if (last) last.onfinish = done;
  // Animations stop while the app is in the background.
  window.setTimeout(() => finish === end && end(), ms + 700);
}

let lastRoot = 0;

interface Props {
  screen: string;
  depth?: number;
  /** The shell's own: whatever it starts with is simply there. */
  root?: boolean;
}

/**
 * Stands for the screen being shown. When it becomes another one, the old one
 * is still in place, so this is the moment to take its picture.
 */
export class Screen extends Component<Props> {
  componentDidMount() {
    // A screen's own part starts over when its data does.
    if (this.props.root || stack.screen.split("?")[0] === this.props.screen.split("?")[0]) this.arrive();
  }
  getSnapshotBeforeUpdate(before: Props): Shot | null {
    if (before.screen === this.props.screen) return null;
    settle();
    heights.set(stack.screen, Math.max(0, window.scrollY));
    return reducedMotion() ? null : shoot() ?? null;
  }
  private arrive() {
    Object.assign(stack, { screen: this.props.screen, depth: this.props.depth ?? depthOf(this.props.screen) });
    if (isRoot(stack.screen)) lastRoot = ROOTS.indexOf(stack.screen);
  }
  componentDidUpdate(before: Props, _: unknown, left?: Shot | null) {
    if (before.screen === this.props.screen) return;
    const old = { ...stack };
    const next = this.props.screen, depth = this.props.depth ?? depthOf(next);
    const back = going.back || depth < old.depth;
    going.back = false;
    stack.move = TASKS.includes(next) && !back ? "up" : back ? (TASKS.includes(old.screen) ? "down" : "back") : depth ? "push" : "tab";
    if (left && !back) {
      shots.delete(old.screen);
      shots.set(old.screen, left);
      if (shots.size > KEEP) shots.delete(shots.keys().next().value!);
      if (depth) opened.set(next, old.screen);
    }
    stack.screen = next;
    stack.depth = depth;
    run(stack.move, left ?? undefined, pictureOf(next));
    // A group opens at its newest message, and sees to that itself.
    if (!next.startsWith("/contacts?")) place(back ? heights.get(next) ?? 0 : 0);
    if (isRoot(next)) lastRoot = ROOTS.indexOf(next);
  }
  render() {
    return null;
  }
}

/** Forget what screens looked like, as when another account takes over. */
export function forgetScreens() {
  settle();
  shots.clear();
  opened.clear();
  heights.clear();
}

export interface Pull {
  move: (px: number) => void;
  /** Let go: `away` leaves the screen, otherwise it springs back. */
  drop: (away: boolean, speed: number, leave: () => void) => void;
}

/** A finger takes hold of the screen to go back. `to` is the route below; without one, the screen it was opened from. */
export function pull(to?: string): Pull {
  settle();
  const root = document.documentElement;
  const page = live<HTMLElement>(".ios-page"), bar = live<HTMLElement>(".ios-bar");
  const under = reducedMotion() ? undefined : pictureOf(to === undefined ? opened.get(stack.screen) : screenOf(to));
  const W = window.innerWidth;
  let at = 0;
  if (under) show(under, 0);
  if (page) page.dataset.stage = "over";
  root.dataset.stack = "pull";
  if (covers(!!bar)) root.dataset.tabs = "moves";
  const moved = [page, bar];
  const put = (px: number) => {
    at = Math.max(0, px);
    for (const el of moved) if (el) el.style.transform = `translate3d(${at}px, 0, 0)`;
    if (!under) return;
    under.layer.style.transform = `translate3d(${-W * ASIDE * (1 - at / W)}px, 0, 0)`;
    under.dim.style.opacity = String(DIM * (1 - at / W));
  };
  const clean = () => {
    for (const el of moved) if (el) el.style.transform = "";
    if (page) delete page.dataset.stage;
    delete root.dataset.stack;
    delete root.dataset.tabs;
  };
  const end = () => {
    clean();
    hide(under);
    if (finish === end) finish = undefined;
  };
  put(0);
  finish = end;
  const rest = () => {
    const timing = { duration: 340, easing: BOUNCE, fill: "both" as const };
    const all = [
      ...moved.map((el) => play(el, [x(at), x(0)], timing)),
      play(under?.layer, [x(-W * ASIDE * (1 - at / W)), x(-W * ASIDE)], timing),
    ];
    const stop = () => {
      all.forEach((a) => a?.cancel());
      end();
      if (finish === stop) finish = undefined;
    };
    finish = stop;
    if (all[0]) all[0].onfinish = stop;
    else stop();
  };
  return {
    move: put,
    drop(away, speed, leave) {
      if (!away) return rest();
      const mine = { x: at, speed, under };
      // The picture stays; the screen itself is about to be replaced by one.
      finish = clean;
      handed = mine;
      leave();
      // It may have asked to stay, or only gone back a step.
      window.setTimeout(() => {
        if (handed !== mine) return;
        handed = undefined;
        rest();
      }, 250);
    },
  };
}
