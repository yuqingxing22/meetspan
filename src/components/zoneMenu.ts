import { DateTime } from "luxon";
import type { Lang } from "../lib/i18n";
import { canonicalTz, COMMON_TZS, tzInfo, zoneInfoAtOffset, type TzInfo } from "../lib/slots";

/** Read the wall clock and abbreviation in one pass for the full picker
 * index. Only used for current dates and runtime-supported IANA names. */
export function indexedTzInfo(tz: string, minute: number): TzInfo {
  const epoch = minute * 60000;
  try {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: tz, timeZoneName: "short", hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
    });
    const parts = Object.fromEntries(formatter.formatToParts(epoch).map(({ type, value }) => [type, value]));
    const wall = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour % 24, +parts.minute);
    if (Number.isFinite(wall) && parts.timeZoneName && !parts.dayPeriod) {
      return zoneInfoAtOffset(tz, (wall - epoch) / 60000, parts.timeZoneName);
    }
  } catch {
    // An older runtime may reject an alias or lack formatToParts.
  }
  return tzInfo(tz, DateTime.fromMillis(epoch));
}

/** The offset has already been applied. Format a wall clock without
 * constructing a date and converting its zone again for each visible row. */
export function zoneClock(wallMinute: number, lang: Lang, use24h: boolean): string {
  const minutes = ((wallMinute % 1440) + 1440) % 1440;
  const hour = Math.floor(minutes / 60);
  const mm = String(minutes % 60).padStart(2, "0");
  if (use24h) return hour + ":" + mm;
  const time = (hour % 12 || 12) + ":" + mm;
  if (lang === "zh") return (hour < 12 ? "上午" : "下午") + time;
  return time + (hour < 12 ? " AM" : " PM");
}

/** A city appears once, even when a device and a recent pick use different aliases. */
export function zoneShortcuts(device: string, recent: string[]) {
  const seen = new Set<string>();
  function take(id: string) {
    const key = canonicalTz(id);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }
  return {
    sections: [
      { label: "This device", ids: [device].filter(take) },
      { label: "Recently used", ids: recent.filter(take) },
      { label: "Common", ids: COMMON_TZS.filter(take) },
    ],
    seen,
  };
}

const gap = 6;
const maxHeight = 300;

/** Absolute positioning keeps the menu attached to the field while the page scrolls. */
export function menuPosition(field: { top: number; bottom: number }, top: number, bottom: number) {
  const below = bottom - field.bottom - gap;
  const above = field.top - top - gap;
  const up = below < maxHeight && above > below;
  return { up, height: Math.max(0, Math.min(maxHeight, up ? above : below)) };
}

/** Account for the iOS keyboard, browser zoom, sticky chrome and the edit dialog. */
export function positionZoneMenu(input: HTMLInputElement, list: HTMLUListElement) {
  const viewport = window.visualViewport;
  const modal = input.closest<HTMLElement>(".modal");
  const header = modal?.querySelector(".modal-head") ?? document.querySelector(".topbar");
  const tabs = modal ? null : document.querySelector(".tabbar");
  let frame = 0;
  let reveal = false;

  function place() {
    frame = 0;
    const viewTop = viewport?.offsetTop ?? 0;
    const top = Math.max(viewTop, header?.getBoundingClientRect().bottom ?? 0) + 8;
    const tab = tabs?.getBoundingClientRect();
    const bottom = Math.min(
      viewTop + (viewport?.height ?? innerHeight),
      modal?.getBoundingClientRect().bottom ?? Infinity,
      tab?.height ? tab.top : Infinity,
    ) - 8;
    let box = input.getBoundingClientRect();
    // Reveal the field on focus or keyboard resize only. Don't pull the page
    // back when someone deliberately scrolls it with the list open.
    if (reveal && bottom > top + box.height) {
      const room = Math.max(box.top - top, bottom - box.bottom);
      if (box.top < top || box.bottom > bottom || room < 135) {
        const delta = box.top - top - Math.min(24, (bottom - top - box.height) / 5);
        (modal ?? window).scrollBy({ top: delta, behavior: "instant" });
        box = input.getBoundingClientRect();
      }
    }
    reveal = false;
    const { up, height } = menuPosition(box, top, bottom);
    list.classList.toggle("tz-up", up);
    list.style.maxHeight = height + "px";
  }

  function scroll() {
    if (!frame) frame = requestAnimationFrame(place);
  }
  function resize() {
    reveal = true;
    scroll();
  }
  // Measure the anchor before laying out any options. The first paint then
  // uses the final side and max height even when we reveal a scrolled field.
  list.hidden = true;
  reveal = true;
  place();
  list.hidden = false;
  window.addEventListener("resize", resize);
  window.addEventListener("scroll", scroll);
  modal?.addEventListener("scroll", scroll);
  viewport?.addEventListener("resize", resize);
  viewport?.addEventListener("scroll", scroll);
  return () => {
    cancelAnimationFrame(frame);
    window.removeEventListener("resize", resize);
    window.removeEventListener("scroll", scroll);
    modal?.removeEventListener("scroll", scroll);
    viewport?.removeEventListener("resize", resize);
    viewport?.removeEventListener("scroll", scroll);
  };
}
