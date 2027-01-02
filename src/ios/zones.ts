import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import type { ZoneRow } from "../components/TimezonePicker";
import { getLang, t } from "../lib/i18n";
import { canonicalTz, isOffsetQuery, tzInfo, type TzInfo } from "../lib/slots";
import { say } from "../lib/social";

/** A city Apple Maps knows, with its time zone. */
export interface Place {
  name: string;
  /** What tells it apart from others of that name: the state or country. */
  detail: string;
  tz: string;
}
interface Line {
  id: string;
  tz: string;
  name: string;
  detail: string;
  time: string;
  selected: boolean;
}
export interface Section {
  id: string;
  title: string;
  rows: Line[];
}

/** The system's list of time zones (ios/App/App/ZonePicker.swift). */
export const zones = registerPlugin<{
  open(words: { title: string; close: string; prompt: string; none: string; loading: string; tint: number[] }): Promise<{ tz?: string }>;
  /** The rows for `text`, which must still be what is typed. */
  show(rows: { text: string; ready: boolean; sections: Section[] }): Promise<void>;
  places(options: { text: string }): Promise<{ places: Place[] }>;
  close(): Promise<void>;
  addListener(event: "query", handler: (event: { text: string }) => void): Promise<PluginListenerHandle>;
}>("MeetSpanZone");

export const hasSystemList = () => Capacitor.isPluginAvailable("MeetSpanZone");

/** Red, green and blue from 0 to 255. A mixed color computes to "color(srgb 0.7 0.7 1)", counted from 0 to 1. */
export function rgbOf(color: string): number[] {
  const scale = color.startsWith("color(") ? 255 : 1;
  return (color.replace(/^color\(\S+/, "").match(/[\d.]+/g) ?? []).slice(0, 3).map((n) => Number(n) * scale);
}

/** The brand color for text, as it is drawn now (light or dark). */
export function inkColor(): number[] {
  const probe = document.createElement("span");
  probe.style.cssText = "display:none;color:var(--brand-ink)";
  document.body.append(probe);
  const rgb = rgbOf(getComputedStyle(probe).color);
  probe.remove();
  return rgb;
}

/**
 * What to ask Apple Maps, or "" for nothing: an offset or a code such as PST is
 * no place, and would only bring up villages that happen to start that way.
 */
export function placeQuery(query: string, rows: ZoneRow[]): string {
  const text = query.trim();
  if (text.length < 2 || isOffsetQuery(text)) return "";
  const code = text.toLowerCase();
  return rows.some((r) => r.kind === "option" && (r.info.abbrName === code || (code.length < 4 && r.info.names.includes(code)))) ? "" : text;
}

const offset = (z: TzInfo) => z.offsetLabel + (/^(GMT|UTC)/.test(z.abbr) ? "" : " · " + z.abbr);

/** Our own rows first, then the cities that lead to a zone not listed yet. */
export function zoneSections(rows: ZoneRow[], time: (offsetMin: number) => string, selected?: string, places: Place[] = []): Section[] {
  const out: Section[] = [];
  const listed = new Set<string>();
  for (const row of rows) {
    if (row.kind === "header") {
      out.push({ id: row.key, title: t(row.label), rows: [] });
      continue;
    }
    if (!out.length) out.push({ id: "found", title: "", rows: [] });
    const z = row.info;
    listed.add(z.key);
    out[out.length - 1].rows.push({ id: z.key, tz: z.tz, name: z.city, detail: offset(z), time: time(z.offsetMin), selected: z.key === selected });
  }
  const more: Line[] = [];
  for (const p of places) {
    const key = canonicalTz(p.tz);
    let name = [p.name, p.detail].filter(Boolean).join(", ");
    // Apple writes "尔湾, CA" on a Chinese phone.
    if (getLang() === "zh") name = name.replace(/, */g, "，");
    if (listed.has(key) || more.some((m) => m.name === name)) continue;
    const z = tzInfo(p.tz);
    more.push({ id: "place:" + name, tz: p.tz, name, detail: z.city, time: time(z.offsetMin), selected: false });
  }
  if (more.length) out.push({ id: "places", title: say("来自 Apple 地图的城市", "Cities from Apple Maps"), rows: more });
  return out.filter((s) => s.rows.length);
}
