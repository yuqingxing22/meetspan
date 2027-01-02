import { DateTime } from "luxon";
import { blockOf, type WeeklySchedule } from "./schedule";
import type { TimeWindow } from "./ranges";

/**
 * What two phones hand each other in "Tap phones": a name, a time zone, when
 * someone is free in the next two weeks, and the polls they picked. Only free
 * times are sent, never what fills the others.
 *
 * A card comes from another phone, so `readCard` takes nothing for granted.
 */
export interface TapCard {
  name: string;
  zone: string;
  /** Their MeetSpan account, when signed in: whether you are friends already. */
  account?: string;
  /** Absent when they chose not to share it or haven't set their usual times. */
  free?: TimeWindow[];
  polls: TapPoll[];
}

export interface TapPoll {
  id: string;
  title: string;
  /** The confirmed time; without one the poll is still open. */
  at?: TimeWindow & { weekly?: boolean };
}

export const DAYS = 14;
const STEP = 30 * 60_000;
const DAY = 86_400_000;
export const MAX_POLLS = 10;
const MAX_WINDOWS = 400;

/** The next half hour that hasn't started. */
export const nextHalfHour = (now: number) => Math.ceil(now / STEP) * STEP;

const overlap = (a: TimeWindow, b: TimeWindow) => a.startMs < b.endMs && b.startMs < a.endMs;

/** Someone's usual week laid over the next two, less the meetings MeetSpan knows about. */
export function freeTimes(schedule: WeeklySchedule, busy: readonly TimeWindow[], now = Date.now()): TimeWindow[] {
  const usual = new Set(schedule.blocks);
  const out: TimeWindow[] = [];
  // Half hours on their clock: in Nepal, at UTC+5:45, these fall between everyone else's.
  const aside = (DateTime.fromMillis(now, { zone: schedule.tz }).offset % 30) * 60_000;
  // Instants, not wall times: the hour a clock change repeats or skips comes out right by itself.
  for (let at = nextHalfHour(now + aside) - aside; at < now + DAYS * DAY; at += STEP) {
    const slot = { startMs: at, endMs: at + STEP };
    if (!usual.has(blockOf(at, schedule.tz)) || busy.some((b) => overlap(b, slot))) continue;
    const last = out[out.length - 1];
    if (last?.endMs === at) last.endMs = slot.endMs;
    else out.push(slot);
  }
  return out;
}

/** Times both have, each at least `minutes` long, from the next half hour on. */
export function sharedTimes(a: readonly TimeWindow[], b: readonly TimeWindow[], now = Date.now(), minutes = 30): TimeWindow[] {
  const from = nextHalfHour(now), out: TimeWindow[] = [];
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    const startMs = Math.max(a[i].startMs, b[j].startMs, from), endMs = Math.min(a[i].endMs, b[j].endMs);
    if (endMs - startMs >= minutes * 60_000) out.push({ startMs, endMs });
    if (a[i].endMs < b[j].endMs) i++;
    else j++;
  }
  return out;
}

/** What is left once these times are taken. */
export function without(windows: readonly TimeWindow[], taken: readonly TimeWindow[]): TimeWindow[] {
  return taken.reduce<TimeWindow[]>((left, t) => left.flatMap((w) => overlap(w, t) ? [
    { startMs: w.startMs, endMs: t.startMs }, { startMs: t.endMs, endMs: w.endMs },
  ].filter((x) => x.endMs - x.startMs >= STEP) : [w]), [...windows]);
}

/** When a meeting of this length can start inside a window, every half hour. */
export function startsIn(w: TimeWindow, minutes: number): number[] {
  const out: number[] = [];
  for (let at = w.startMs; at + minutes * 60_000 <= w.endMs; at += STEP) out.push(at);
  return out;
}

/** Windows by calendar day where the reader is. One that runs past midnight is split there. */
export function byDay(windows: readonly TimeWindow[], tz: string): { day: string; windows: TimeWindow[] }[] {
  const days = new Map<string, TimeWindow[]>();
  for (const w of windows) {
    for (let startMs = w.startMs; startMs < w.endMs;) {
      const start = DateTime.fromMillis(startMs, { zone: tz });
      const endMs = Math.min(w.endMs, start.plus({ days: 1 }).startOf("day").toMillis());
      const day = start.toISODate()!;
      days.set(day, [...days.get(day) ?? [], { startMs, endMs }]);
      startMs = endMs;
    }
  }
  return [...days].map(([day, list]) => ({ day, windows: list }));
}

// ---- Reading what arrives ----

const record = (v: unknown): Record<string, unknown> | undefined =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : undefined;

/** One line of plain text. Direction marks could make a name read as something else. */
export function line(v: unknown, max: number): string {
  if (typeof v !== "string") return "";
  const text = v.slice(0, max * 4).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, (m) => m === "\u200d" ? m : " ").replace(/\s+/g, " ").trim();
  return [...text].slice(0, max).join("").trim();
}

const sane = (ms: unknown, now: number): ms is number =>
  typeof ms === "number" && Number.isSafeInteger(ms) && ms > now - 366 * DAY && ms < now + 2 * 366 * DAY;

function readWindow(v: unknown, now: number, longest: number): TimeWindow | undefined {
  const [startMs, endMs] = Array.isArray(v) ? v : [];
  return sane(startMs, now) && sane(endMs, now) && endMs > startMs && endMs - startMs <= longest ? { startMs, endMs } : undefined;
}

export function zoneOr(v: unknown, fallback: string): string {
  return typeof v === "string" && v.length < 64 && DateTime.local({ zone: v }).isValid ? v : fallback;
}

const pair = (w: TimeWindow) => [w.startMs, w.endMs];

export function writeCard(c: TapCard): unknown {
  return {
    name: c.name, zone: c.zone, account: c.account, free: c.free?.slice(0, MAX_WINDOWS).map(pair),
    polls: c.polls.slice(0, MAX_POLLS).map((p) => ({ id: p.id, title: p.title, at: p.at && pair(p.at), weekly: p.at?.weekly || undefined })),
  };
}

/** Undefined when it isn't a card at all; parts that make no sense are left out. */
export function readCard(v: unknown, now = Date.now()): TapCard | undefined {
  const c = record(v);
  const name = line(c?.name, 40);
  if (!c || !name) return;
  const free = Array.isArray(c.free) ? c.free.slice(0, MAX_WINDOWS).flatMap((w) => readWindow(w, now, 15 * DAY) ?? [])
    .sort((a, b) => a.startMs - b.startMs)
    // One that starts inside the one before would count twice.
    .reduce<TimeWindow[]>((all, w) => {
      const last = all[all.length - 1];
      if (last && w.startMs <= last.endMs) last.endMs = Math.max(last.endMs, w.endMs);
      else all.push({ ...w });
      return all;
    }, []) : undefined;
  return {
    name,
    zone: zoneOr(c.zone, "UTC"),
    account: typeof c.account === "string" && /^[\w-]{6,128}$/.test(c.account) ? c.account : undefined,
    free,
    polls: (Array.isArray(c.polls) ? c.polls.slice(0, MAX_POLLS) : []).flatMap((x): TapPoll[] => {
      const p = record(x);
      if (!p || typeof p.id !== "string" || !/^[\w-]{4,64}$/.test(p.id)) return [];
      const at = readWindow(p.at, now, DAY);
      return [{ id: p.id, title: line(p.title, 120), at: at && { ...at, ...(p.weekly === true ? { weekly: true } : {}) } }];
    }),
  };
}
