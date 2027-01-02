import { Capacitor, registerPlugin } from "@capacitor/core";
import { Haptics, ImpactStyle, NotificationType } from "@capacitor/haptics";
import { Share } from "@capacitor/share";

/**
 * The thin layer between the web app and the iPhone / iPad app (Capacitor).
 * On the website every function here quietly falls back to what a browser can
 * do, so pages call these without checking where they run.
 */
export const isNative = Capacitor.isNativePlatform();

/**
 * Google Calendar import and "Create in Google Calendar" open Google's own
 * popup, which the app's web view can't show: they stay on the website.
 */
export const canUseGooglePopups = !isNative;

const flag = (v: unknown) => String(v ?? "").trim() === "1";
const text = (v: unknown) =>
  String(v ?? "")
    .replace(/^\s*VITE_[A-Z0-9_]*=\s*/, "")
    .trim();

/** The iOS OAuth client of the Firebase project (from GoogleService-Info.plist, CLIENT_ID). Not a secret. */
export const GOOGLE_IOS_CLIENT_ID = text(import.meta.env.VITE_GOOGLE_IOS_CLIENT_ID);

/**
 * Which sign-in buttons exist here. On the website Google always works, and
 * Apple once its web setup is done (VITE_APPLE_SIGNIN_WEB=1). In the app both
 * are native. Apple can ship first (VITE_APP_SIGNIN=1 in .env.ios) when the
 * Apple capability and the Firebase providers are in place: Apple's rules
 * want Sign in with Apple next to Google, never Google alone.
 */
export const signInOptions = {
  google: isNative ? flag(import.meta.env.VITE_APP_SIGNIN) && /^[\w-]+\.apps\.googleusercontent\.com$/.test(GOOGLE_IOS_CLIENT_ID) : true,
  apple: isNative
    ? flag(import.meta.env.VITE_APP_SIGNIN)
    : flag(import.meta.env.VITE_APPLE_SIGNIN_WEB),
};
export const canSignIn = signInOptions.google || signInOptions.apple;

/**
 * The public site. Invite links always point here (never at the app's own
 * capacitor:// address), so they open for people who don't have the app.
 */
export const SITE_URL = "https://meetspan.app/";

/** Base for links to share: this page on the web, the public site inside the app. */
export function linkBase(): string {
  if (isNative || typeof window === "undefined") return SITE_URL;
  if (window.location.origin === "https://meetspan.app") return SITE_URL;
  return window.location.href.split("#")[0];
}

export function isLocalPreview(): boolean {
  return !isNative && typeof window !== "undefined" && ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname);
}

export function inviteLink(pollId: string): string {
  return `${linkBase()}#/p/${pollId}`;
}

export function organizerLink(pollId: string, token: string): string {
  return `${linkBase()}#/o/${pollId}?k=${token}`;
}

/** Pull a MeetSpan route ("/p/abc", "/o/abc?k=…") out of a link opened from outside the app. */
export function routeFromUrl(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.hash.startsWith("#/")) return u.hash.slice(1);
    // meetspan://p/abc and https://meetspan.app/p/abc
    const path = u.protocol === "meetspan:" ? `/${u.host}${u.pathname}` : u.pathname;
    if (path==="/contacts") return path+u.search;
    const m = path.match(/^\/(p|o|private)\/([\w-]+)/);
    return m ? `/${m[1]}/${m[2]}${u.search}` : null;
  } catch {
    return null;
  }
}

export function reducedMotion(): boolean {
  return typeof window !== "undefined" && (document.documentElement.dataset.motion === "reduced" || !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
}

/** A light tick, e.g. each block painted or a switch flipped. */
export function tick(): void {
  if (isNative) void Haptics.selectionChanged().catch(() => {});
}

/** A soft tap for a button that commits something. */
export function tap(): void {
  if (isNative) void Haptics.impact({ style: ImpactStyle.Light }).catch(() => {});
}

/** The "done" buzz: poll created, time locked in. */
export function success(): void {
  if (isNative) void Haptics.notification({ type: NotificationType.Success }).catch(() => {});
  else if (!reducedMotion()) navigator.vibrate?.(12);
}

export const canShare =
  isNative || (typeof navigator !== "undefined" && typeof navigator.share === "function");

/**
 * Open the system share sheet. Resolves false when there is none (desktop
 * browsers), so the caller can show its own menu.
 */
export async function shareLink(opts: { title: string; text: string; url: string }): Promise<boolean> {
  try {
    if (isNative) {
      await Share.share({ title: opts.title, text: opts.text, url: opts.url, dialogTitle: opts.title });
      return true;
    }
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      await navigator.share(opts);
      return true;
    }
  } catch {
    // Closing the sheet is not an error.
    return true;
  }
  return false;
}

/** A written message ending in a link. The link travels on its own, for apps that only take links. */
export async function shareMessage(title: string, message: string, url: string): Promise<boolean> {
  const text = message.trim();
  return text.endsWith(url)
    ? shareLink({ title, text: text.slice(0, -url.length).trim(), url })
    : shareText(title, text);
}

async function shareText(title: string, text: string): Promise<boolean> {
  try {
    if (isNative) await Share.share({ title, text, dialogTitle: title });
    else await navigator.share({ title, text });
  } catch { /* Closing the sheet is not an error. */ }
  return true;
}

/** MeetSpan's own native plugin (ios/App/App/CapacitorView.swift). */
interface CalendarPlugin {
  addEvent(opts: {
    title: string;
    notes?: string;
    /** Shown as the event's location and link (the meeting link). */
    location?: string;
    startMs: number;
    endMs: number;
    weekly?: boolean;
    /** Weekly: stop after this many meetings… */
    count?: number;
    /** …or on this instant. Neither: no end. */
    untilMs?: number;
  }): Promise<{ saved: boolean }>;
}

const MeetSpanCalendar = registerPlugin<CalendarPlugin>("MeetSpanCalendar");

/** True where "Add to Calendar" opens the system's own new-event sheet. */
export const canAddToCalendar = isNative;

/**
 * Show the system's new-event sheet for each meeting, one after another.
 * Resolves with how many the person added.
 */
export async function addToCalendar(
  events: { title: string; notes?: string; location?: string; startMs: number; endMs: number; weekly?: boolean; count?: number; untilMs?: number }[]
): Promise<number> {
  let saved = 0;
  for (const e of events) {
    const r = await MeetSpanCalendar.addEvent(e);
    if (r.saved) saved++;
  }
  if (saved > 0) success();
  return saved;
}

/** Native sign-in sheets (ios/App/App/CapacitorView.swift, MeetSpanAuthPlugin). */
interface AuthPlugin {
  apple(opts: { hashedNonce: string }): Promise<{ idToken: string; authorizationCode?: string; givenName?: string }>;
  google(opts: { clientId: string }): Promise<{ idToken: string }>;
}
const MeetSpanAuth = registerPlugin<AuthPlugin>("MeetSpanAuth");

export const nativeAppleSignIn = (hashedNonce: string) => MeetSpanAuth.apple({ hashedNonce });
export const nativeGoogleSignIn = () => MeetSpanAuth.google({ clientId: GOOGLE_IOS_CLIENT_ID });
