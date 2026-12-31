import { useMemo, useSyncExternalStore } from "react";
import { getLang, uses24h } from "../lib/i18n";
import { buildGridModel } from "../lib/slots";

const phone = typeof window !== "undefined" ? window.matchMedia?.("(max-width: 640px)") : undefined;

function subscribe(callback: () => void) {
  phone?.addEventListener("change", callback);
  return () => phone?.removeEventListener("change", callback);
}

// Only mount the picker appropriate for the current viewport. The parent owns
// the selection so rotating the device never loses an edit.
export function usePhoneLayout() {
  return useSyncExternalStore(subscribe, () => phone?.matches ?? false, () => false);
}

// Slot labels depend on the clock preference too, even for a fixed time zone.
export function useGridModel(slots: number[], tz: string, weekdayOnly?: boolean, granularityMin = 30) {
  const lang = getLang();
  const clock = uses24h();
  return useMemo(() => buildGridModel(slots, tz, { weekdayOnly, granularityMin }), [slots, tz, weekdayOnly, granularityMin, lang, clock]);
}
