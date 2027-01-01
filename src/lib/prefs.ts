import { accountKey, onAccountChange } from "./accountStorage";
import { useEffect, useState } from "react";
import { MEETING_TYPES, type MeetingType } from "./types";
import { cleanMeetingLink } from "./meetingLink";

/**
 * Personal settings (Settings page): look and feel, plus a few things
 * MeetSpan remembers for the next poll. Kept in this browser; prefsSync.ts
 * copies them to the visitor's Google account so they follow them around.
 */
export type Accent = "indigo" | "blue" | "teal" | "violet" | "rose";
export type TextSize = "sm" | "md" | "lg" | "xl";
/** "auto" follows the device's light or dark appearance. */
export type Theme = "auto" | "light" | "dark";
/** "auto" follows the language: 12-hour in English, 24-hour in Chinese. */
export type Clock = "auto" | "12" | "24";

export interface CustomHours {
  start: number;
  end: number;
}

/** One language's text of a template (see fillTemplate in email.ts). */
export interface TemplateText {
  subject: string;
  /** Email for a confirmed time. Empty: this language isn't written (see EmailTemplate). */
  body: string;
  /** Email when several times are sent as options; empty uses `body`. */
  optionsBody: string;
}

/**
 * A user-defined email category, or the user's edited copy of a built-in one,
 * with an English and a Chinese version: the email uses the version in its
 * own language. A version left empty falls back to the built-in text (for a
 * built-in category) or to the other language (for the user's own).
 */
export interface EmailTemplate {
  id: string;
  /** Set when this is the user's edited copy of a built-in category; it replaces the built-in text. */
  builtin?: MeetingType;
  /** The category name shown in the template lists, e.g. "Lab meeting". */
  name: string;
  en: TemplateText;
  zh: TemplateText;
}

export const EMPTY_TEXT: TemplateText = { subject: "", body: "", optionsBody: "" };

export interface Prefs {
  /** What to call the user: the default organizer name and answer name. */
  name: string;
  accent: Accent;
  spacing: "comfortable" | "compact";
  reduceMotion: boolean;
  reduceTransparency: boolean;
  theme: Theme;
  textSize: TextSize;
  clock: Clock;
  /** First day of the week in calendars: 0 = Sunday, 1 = Monday. */
  weekStart: 0 | 1;
  /** Timezone picked last when creating a poll ("" = never picked). */
  tz: string;
  /** Custom daily hours used for recent polls, newest first, at most MAX_CUSTOM_HOURS. */
  customHours: CustomHours[];
  /** The meeting link new polls start with (the user's usual Zoom room, say); "" for none. */
  meetingLink: string;
  /** The user's own email categories and templates. */
  templates: EmailTemplate[];
  /** When these were last changed (ms); the newer copy wins when syncing. */
  updatedAt: number;
}

export const ACCENTS: Accent[] = ["indigo", "blue", "teal", "violet", "rose"];
export const TEXT_SIZES: TextSize[] = ["sm", "md", "lg", "xl"];
export const MAX_CUSTOM_HOURS = 3;
export const MAX_TEMPLATES = 20;
/** Keeps the synced settings document under Firestore's 1 MB limit even when every template is full. */
export const MAX_TEMPLATE_TEXT = 2500;

export const DEFAULT_PREFS: Prefs = {
  name: "",
  accent: "indigo",
  spacing: "comfortable",
  reduceMotion: false,
  reduceTransparency: false,
  theme: "auto",
  textSize: "md",
  clock: "auto",
  weekStart: 0,
  tz: "",
  customHours: [],
  meetingLink: "",
  templates: [],
  updatedAt: 0,
};

const KEY = "meetspan.prefs";
/** The name typed last before settings existed (adminStore.ts wrote it here). */
const OLD_NAME_KEY = "meetspan.organizerName";
/** Older browsers kept the timezone list here; its first entry seeds `tz`. */
const RECENT_TZS_KEY = "meetspan.recentTzs";

/** Keep only known values, so a hand-edited or older copy can't break the page. */
export function cleanPrefs(raw: unknown): Prefs {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<Record<keyof Prefs, unknown>>;
  const hours = Array.isArray(r.customHours) ? r.customHours : [];
  const templates = Array.isArray(r.templates) ? r.templates : [];
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
  return {
    name: str(r.name, 80),
    spacing: r.spacing === "compact" ? "compact" : "comfortable",
    reduceMotion: r.reduceMotion === true,
    reduceTransparency: r.reduceTransparency === true,
    accent: ACCENTS.includes(r.accent as Accent) ? (r.accent as Accent) : DEFAULT_PREFS.accent,
    theme: r.theme === "light" || r.theme === "dark" ? r.theme : "auto",
    textSize: TEXT_SIZES.includes(r.textSize as TextSize) ? (r.textSize as TextSize) : DEFAULT_PREFS.textSize,
    clock: r.clock === "12" || r.clock === "24" ? r.clock : "auto",
    weekStart: r.weekStart === 1 ? 1 : 0,
    tz: typeof r.tz === "string" ? r.tz : "",
    customHours: hours
      .filter(
        (h): h is CustomHours =>
          !!h &&
          Number.isInteger((h as CustomHours).start * 2) &&
          Number.isInteger((h as CustomHours).end * 2) &&
          (h as CustomHours).start >= 0 &&
          (h as CustomHours).end <= 24 &&
          (h as CustomHours).start < (h as CustomHours).end
      )
      .slice(0, MAX_CUSTOM_HOURS)
      .map(({ start, end }) => ({ start, end })),
    meetingLink: (typeof r.meetingLink === "string" && cleanMeetingLink(r.meetingLink)) || "",
    templates: templates
      .filter((x): x is EmailTemplate => !!x && typeof (x as EmailTemplate).id === "string")
      // Room for an edited copy of each built-in category on top of the user's own.
      .slice(0, MAX_TEMPLATES + MEETING_TYPES.length)
      .map((x) => ({
        id: str(x.id, 40),
        ...(MEETING_TYPES.some((m) => m.value === x.builtin) ? { builtin: x.builtin } : {}),
        name: str(x.name, 60),
        ...bothLanguages(x as unknown as Record<string, unknown>, str),
      })),
    updatedAt: typeof r.updatedAt === "number" ? r.updatedAt : 0,
  };
}

/** A template's two versions. Templates saved before there were two get theirs by the language they're written in. */
function bothLanguages(
  x: Record<string, unknown>,
  str: (v: unknown, max: number) => string
): { en: TemplateText; zh: TemplateText } {
  const text = (v: unknown): TemplateText => {
    const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
    return {
      subject: str(o.subject, 300),
      body: str(o.body, MAX_TEMPLATE_TEXT),
      optionsBody: str(o.optionsBody, MAX_TEMPLATE_TEXT),
    };
  };
  if (x.en || x.zh) return { en: text(x.en), zh: text(x.zh) };
  const old = text(x);
  const chinese = /[\u4e00-\u9fff]/.test(old.subject + old.body);
  return chinese ? { en: { ...EMPTY_TEXT }, zh: old } : { en: old, zh: { ...EMPTY_TEXT } };
}

function read(): Prefs {
  try {
    const raw = localStorage.getItem(accountKey(KEY));
    const saved = raw ? cleanPrefs(JSON.parse(raw)) : null;
    // First visit since settings existed: keep the zone picked last.
    const recent = JSON.parse(localStorage.getItem(accountKey(RECENT_TZS_KEY)) ?? "[]");
    const base = saved ?? { ...DEFAULT_PREFS, tz: Array.isArray(recent) && typeof recent[0] === "string" ? recent[0] : "" };
    // …and the name typed last, from before the name was a setting.
    return base.name ? base : { ...base, name: (localStorage.getItem(accountKey(OLD_NAME_KEY)) ?? "").trim() };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

let current: Prefs = typeof window === "undefined" ? { ...DEFAULT_PREFS } : read();
/** `fromAccount` is true when the change came from the account copy (don't write it back). */
type Listener = (p: Prefs, fromAccount: boolean) => void;
const listeners = new Set<Listener>();

onAccountChange(() => {
  current = read();
  applyPrefs(current);
  listeners.forEach(fn => fn(current, true));
});

export function getPrefs(): Prefs {
  return current;
}

/** Change some settings. `fromAccount` replaces them with the account's copy as-is. */
export function setPrefs(patch: Partial<Prefs>, opts: { fromAccount?: boolean } = {}): void {
  current = cleanPrefs({ ...current, ...patch, updatedAt: opts.fromAccount ? patch.updatedAt : Date.now() });
  try {
    localStorage.setItem(accountKey(KEY), JSON.stringify(current));
  } catch {
    /* private mode: settings last for this visit */
  }
  applyPrefs(current);
  listeners.forEach((fn) => fn(current, !!opts.fromAccount));
}

// Settings changed in another tab (e.g. a template added in Settings while an
// email draft is open) show up here too.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key !== accountKey(KEY) || !e.newValue) return;
    try {
      current = cleanPrefs(JSON.parse(e.newValue));
    } catch {
      return;
    }
    applyPrefs(current);
    listeners.forEach((fn) => fn(current, true));
  });
}

export function subscribePrefs(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** The current settings, re-rendering on change. */
export function usePrefs(): Prefs {
  const [p, set] = useState(current);
  useEffect(() => {
    set(current);
    return subscribePrefs((next) => set(next));
  }, []);
  return p;
}

/** Put `h` first in the recent custom hours (no duplicates, at most MAX_CUSTOM_HOURS). */
export function withCustomHours(list: CustomHours[], h: CustomHours): CustomHours[] {
  return [h, ...list.filter((x) => x.start !== h.start || x.end !== h.end)].slice(0, MAX_CUSTOM_HOURS);
}

export function rememberCustomHours(h: CustomHours): void {
  setPrefs({ customHours: withCustomHours(current.customHours, h) });
}

/** Theme colour, light/dark and text size live on <html> as data attributes (see styles.css). */
export function applyPrefs(p: Prefs): void {
  if (typeof document === "undefined") return;
  const el = document.documentElement;
  el.dataset.accent = p.accent;
  el.dataset.spacing = p.spacing;
  el.dataset.motion = p.reduceMotion ? "reduced" : "system";
  el.dataset.transparency = p.reduceTransparency ? "reduced" : "system";
  el.dataset.textsize = p.textSize;
  const dark = p.theme === "dark" || (p.theme === "auto" && systemDark());
  el.dataset.theme = dark ? "dark" : "light";
  // The browser chrome (and the iOS status bar area) follows the page.
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#0e0f15" : "#f7f7fb");
}

function systemDark(): boolean {
  return typeof window !== "undefined" && !!window.matchMedia?.("(prefers-color-scheme: dark)").matches;
}

/** Light or dark, as shown right now. */
export function resolvedTheme(): "light" | "dark" {
  return current.theme === "dark" || (current.theme === "auto" && systemDark()) ? "dark" : "light";
}

applyPrefs(current);
// "Automatic" follows the device when it switches at sunset.
if (typeof window !== "undefined") {
  window.matchMedia?.("(prefers-color-scheme: dark)").addEventListener?.("change", () => applyPrefs(current));
}
