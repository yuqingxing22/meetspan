import { useEffect, useRef } from "react";
import { reducedMotion, tick } from "../lib/native";
import { getPrefs, subscribePrefs } from "../lib/prefs";
import { keyboardTop, watchKeyboard } from "../lib/nativeKeyboard";
import { device } from "../lib/release";
import { play, SPRING } from "./spring";

/** Text sizes in points: iOS's default body size, and the range the layouts are checked at. */
const BODY = 17, SMALLEST = 14, LARGEST = BODY * 2;

/**
 * Follow the text size set in iOS (Settings, or Control Center), also while the
 * app is open. The root size is the system's body size, so every rem follows it.
 */
export function followTextSize(): () => void {
  if (!globalThis.CSS?.supports?.("font", "-apple-system-body")) return () => {};
  const root = document.documentElement;
  const probe = document.createElement("span");
  probe.textContent = "M";
  probe.setAttribute("aria-hidden", "true");
  probe.style.cssText = "position:absolute;visibility:hidden;font:-apple-system-body";
  document.body.append(probe);
  const read = () => setTextSize(parseFloat(getComputedStyle(probe).fontSize) || BODY);
  read();
  const watch = new ResizeObserver(read);
  watch.observe(probe);
  return () => {
    watch.disconnect();
    probe.remove();
    root.style.fontSize = "";
    delete root.dataset.type;
  };
}

/** Accessibility sizes start at 28 points: rows stack from there on. */
export function setTextSize(points: number) {
  const root = document.documentElement;
  root.style.fontSize = Math.min(LARGEST, Math.max(SMALLEST, points)) + "px";
  if (points >= 28) root.dataset.type = "large";
  else delete root.dataset.type;
}

/**
 * Light or dark is set in the app. Keyboards, menus and alerts follow it, and
 * so does the area behind the page that shows when a list bounces.
 */
export function matchAppearance(): () => void {
  const paint = () => {
    const background = getComputedStyle(document.documentElement).backgroundColor.match(/[\d.]+/g)?.slice(0, 3).map(Number) ?? [];
    void device.appearance({ theme: getPrefs().theme, background }).catch(() => {});
  };
  paint();
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  media.addEventListener("change", paint);
  const stop = subscribePrefs(paint);
  return () => {
    media.removeEventListener("change", paint);
    stop();
  };
}

let holding = 0;

/**
 * Starts a screen at this height (Infinity: its end). When the screen is
 * shorter than the place the last one was scrolled to, iOS moves it to its end
 * a few frames later, after the page has already gone to the top. So the place
 * is held until that has passed, or until a finger takes over.
 */
export function place(top: number) {
  cancelAnimationFrame(holding);
  const until = performance.now() + 400;
  const release = () => {
    cancelAnimationFrame(holding);
    window.removeEventListener("touchstart", release);
  };
  const hold = () => {
    const y = Math.max(0, Math.min(top, document.documentElement.scrollHeight - window.innerHeight));
    if (Math.abs(window.scrollY - y) > 1) window.scrollTo(0, y);
    if (performance.now() < until) holding = requestAnimationFrame(hold);
    else release();
  };
  window.addEventListener("touchstart", release, { passive: true });
  hold();
}

const jobs = new Set<() => Promise<unknown>>();

/** Reload this screen's list when the page is pulled down. */
export function useRefresh(job: () => Promise<unknown>) {
  const latest = useRef(job);
  latest.current = job;
  useEffect(() => {
    const run = () => latest.current();
    jobs.add(run);
    return () => void jobs.delete(run);
  }, []);
}

/** Run every list's reload. The spinner never outlasts a slow connection. */
export async function refreshAll(): Promise<void> {
  const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
  await Promise.all([
    // It starts while the finger is still down, so leave it time to be seen.
    wait(1000),
    Promise.race([Promise.allSettled([...jobs].map((job) => job())), wait(8000)]),
  ]);
}

/** The space left for the spinner, as in system.css (.refreshing). */
const ROOM = 52;

/**
 * Pull to refresh. The app watches the pull and draws the spinner; once the
 * page is let go, the content (not the bars) stays down to leave it room.
 */
export function usePullToRefresh(enabled: boolean) {
  useEffect(() => {
    // Wide windows keep their tabs at the top: the spinner goes below them.
    const wide = window.matchMedia("(min-width: 700px)");
    const place = () => {
      const top = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--tabs-h")) || 0;
      void device.pullToRefresh({ enabled, top }).catch(() => {});
    };
    place();
    wide.addEventListener("change", place);
    return () => {
      wide.removeEventListener("change", place);
      document.documentElement.classList.remove("refreshing");
    };
  }, [enabled]);
  useEffect(() => {
    const root = document.documentElement;
    let busy = false;
    const pulled = () => {
      busy = true;
      tick();
      void refreshAll()
        .catch(() => {})
        .then(() => {
          busy = false;
          const low = root.classList.contains("refreshing") && window.scrollY > ROOM;
          root.classList.toggle("no-slide", low);
          root.classList.remove("refreshing");
          // Someone who scrolled on meanwhile keeps their place.
          if (low) window.scrollBy(0, -ROOM);
          return device.endRefresh();
        })
        .catch(() => {});
    };
    const released = () => root.classList.toggle("refreshing", busy);
    window.addEventListener("meetspan.refresh", pulled);
    window.addEventListener("meetspan.released", released);
    return () => {
      window.removeEventListener("meetspan.refresh", pulled);
      window.removeEventListener("meetspan.released", released);
      root.classList.remove("refreshing");
    };
  }, []);
}

/** Keeps a sheet above the keyboard, and what is being typed in view. */
function aboveKeyboard(dialog: HTMLDialogElement): () => void {
  const y = window.scrollY;
  let covered = 0;
  const fit = () => {
    const now = Math.max(0, Math.round(window.innerHeight - keyboardTop()));
    if (now === covered) return;
    covered = now;
    const panel = dialog.querySelector<HTMLElement>(".modal");
    const top = panel?.getBoundingClientRect().top ?? 0;
    dialog.toggleAttribute("data-typing", now > 0);
    dialog.style.setProperty("--keyboard", now + "px");
    // It glides to its new place while the keyboard slides, unless it is still on its way in.
    const shift = panel ? Math.round(top - panel.getBoundingClientRect().top) : 0;
    if (shift && !reducedMotion() && !panel?.getAnimations?.().length)
      play(panel, [{ transform: `translateY(${shift}px)` }, { transform: "none" }], { duration: 420, easing: SPRING });
    if (now) requestAnimationFrame(() => {
      const field = document.activeElement;
      if (field && dialog.contains(field)) field.scrollIntoView({ block: "nearest" });
    });
    // iOS moves the page behind the sheet to reveal the field. Put it back.
    else if (window.scrollY !== y) window.scrollTo(0, y);
  };
  const stop = watchKeyboard(fit);
  window.addEventListener("resize", fit);
  return () => {
    stop();
    window.removeEventListener("resize", fit);
    if (covered && window.scrollY !== y) window.scrollTo(0, y);
  };
}

/** The dialog is gone by the time it should be seen leaving, so a copy of it leaves instead. */
function leaveWith(dialog: HTMLDialogElement, panel: HTMLElement, pulled: number, speed: number) {
  const app = dialog.closest(".ios-app");
  if (!app || reducedMotion() || typeof panel.animate !== "function") return;
  const copy = document.createElement("div");
  for (const { name, value } of [...dialog.attributes]) if (name !== "aria-label" && name !== "aria-modal") copy.setAttribute(name, value);
  copy.classList.add("sheet-leaving");
  copy.append(...[...dialog.childNodes].map((node) => node.cloneNode(true)));
  // Styles may depend on the screen it was part of.
  let outer: HTMLElement = copy;
  for (let el = dialog.parentElement; el && el !== app; el = el.parentElement) {
    if (el.matches("main")) continue;
    const shell = el.cloneNode(false) as HTMLElement;
    shell.style.cssText = "display:contents";
    shell.append(outer);
    outer = shell;
  }
  const holder = document.createElement("div");
  holder.setAttribute("aria-hidden", "true");
  holder.setAttribute("inert", "");
  const dim = document.createElement("i");
  dim.className = "sheet-dim";
  holder.append(dim, outer);
  app.append(holder);
  const sheet = copy.querySelector<HTMLElement>(".modal")!;
  sheet.style.transition = sheet.style.transform = "";
  sheet.scrollTop = panel.scrollTop;
  const height = panel.offsetHeight || 1;
  const alert = dialog.getAttribute("role") === "alertdialog";
  const low = !alert && window.innerWidth < 700;
  const left = Math.max(1, height - pulled);
  const duration = low ? Math.max(150, Math.min(340, left / Math.max(speed, .01) * 1.4)) : 160;
  play(dim, [{ opacity: 1 - (pulled / height) * .8 }, { opacity: 0 }], { duration, fill: "both", easing: "ease-out" });
  const gone = low
    ? play(sheet, [{ transform: `translateY(${pulled}px)` }, { transform: `translateY(${height + 20}px)` }], { duration, fill: "both", easing: pulled ? "cubic-bezier(.2, .6, .4, 1)" : "cubic-bezier(.4, 0, .6, 1)" })
    : play(sheet, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "scale(.95)" }], { duration, fill: "both", easing: "ease-out" });
  const remove = () => holder.remove();
  if (gone) gone.onfinish = gone.oncancel = remove;
  window.setTimeout(remove, duration + 400);
}

/**
 * How a sheet moves. Pull it down to put it away, as an addition to its close
 * button. It asks the dialog to cancel, so a sheet that is busy or wants to
 * confirm first can still stay.
 */
export function sheet(dialog: HTMLDialogElement): () => void {
  const panel = dialog.querySelector<HTMLElement>(".modal");
  if (!panel) return () => {};
  if (dialog.getAttribute("role") === "alertdialog") return () => leaveWith(dialog, panel, 0, 0);
  const settleKeyboard = aboveKeyboard(dialog);
  let from: { x: number; y: number } | undefined;
  let trail: { y: number; at: number }[] = [];
  let pulled = 0, speed = 0;
  const put = (px: number) => {
    panel.style.transform = px ? `translateY(${px}px)` : "";
    dialog.style.setProperty("--pull", String(px > 0 ? Math.min(1, px / (panel.offsetHeight || 1)) : 0));
  };
  const settle = () => {
    panel.style.transition = "transform .42s var(--spring)";
    put(0);
    from = undefined;
    pulled = 0;
  };
  const down = (e: TouchEvent) => {
    from = undefined;
    if (e.touches.length > 1 || !window.matchMedia("(max-width: 699px)").matches) return;
    const el = e.target as Element;
    if (el.closest("input, textarea, select, [role=slider]")) return;
    // Content that is scrolled down scrolls back up first.
    if (!el.closest(".modal-head")) {
      for (let box: Element | null = el; box; box = box === panel ? null : box.parentElement) {
        if (box.scrollTop > 0) return;
      }
    }
    from = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    trail = [];
  };
  const move = (e: TouchEvent) => {
    if (!from) return;
    const dx = Math.abs(e.touches[0].clientX - from.x);
    const dy = e.touches[0].clientY - from.y;
    if (!pulled && (dy <= 0 || dx > dy)) {
      if (dx > 6 || dy < -2) from = undefined;
      return;
    }
    if (e.cancelable) e.preventDefault();
    trail = [...trail.filter((t) => e.timeStamp - t.at < 90), { y: e.touches[0].clientY, at: e.timeStamp }];
    pulled = Math.max(1, dy);
    panel.style.transition = "none";
    put(pulled);
  };
  const up = (e: TouchEvent) => {
    if (!from || !pulled) return void (from = undefined);
    const last = trail[0];
    speed = last ? Math.max(0, (e.changedTouches[0].clientY - last.y) / Math.max(1, e.timeStamp - last.at)) : 0;
    if (pulled + speed * 160 < Math.min(190, panel.offsetHeight * .42)) return settle();
    from = undefined;
    // Closing takes over from here, unless the sheet asks to stay.
    dialog.dispatchEvent(new Event("cancel", { cancelable: true }));
    window.setTimeout(() => panel.isConnected && settle(), 60);
  };
  panel.addEventListener("touchstart", down, { passive: true });
  panel.addEventListener("touchmove", move, { passive: false });
  panel.addEventListener("touchend", up);
  panel.addEventListener("touchcancel", settle);
  return () => {
    settleKeyboard();
    leaveWith(dialog, panel, pulled, speed);
    panel.removeEventListener("touchstart", down);
    panel.removeEventListener("touchmove", move);
    panel.removeEventListener("touchend", up);
    panel.removeEventListener("touchcancel", settle);
  };
}
