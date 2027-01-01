import { useMemo } from "react";
import { DateTime } from "luxon";
import { getLang, t, uses24h } from "../lib/i18n";

// These are wall-clock choices. A DST transition on the device today must
// not turn a selectable hour into a duplicate of the next one.
export function hourLabel(h: number, compact = false): string {
  const time = DateTime.utc(2000, 1, 1, Math.floor(h) % 24, Math.round((h % 1) * 60)).toFormat(compact && h !== 24 && Number.isInteger(h) ? "h a" : "h:mm a");
  return h === 24 ? t("{time} (next day)", { time }) : time;
}

export function useHourOptions(enabled = true) {
  const lang = getLang();
  const clock = uses24h();
  return useMemo(() => {
    if (!enabled) return;
    const hours = Array.from({ length: 49 }, (_, i) => { const h = i / 2; return (
      <option key={h} value={h}>{hourLabel(h)}</option>
    ); });
    return { from: hours.slice(0, 48), to: hours.slice(1) };
  }, [enabled, lang, clock]);
}
