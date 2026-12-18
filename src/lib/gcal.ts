import { DateTime } from "luxon";

/**
 * "Import from Google Calendar": read the viewer's busy times (free/busy only,
 * never event titles) and mark every poll slot that doesn't clash as free.
 *
 * The token comes from Google Identity Services, not Firebase sign-in, so
 * importing never changes which account owns someone's answers. The token is
 * kept in memory only and is never saved or sent anywhere but Google.
 */

import { canUseGooglePopups } from "./native";

const SCOPE = "https://www.googleapis.com/auth/calendar.freebusy";
const GIS_SRC = "https://accounts.google.com/gsi/client";

// The OAuth web client ID is public (it only identifies the app). Same
// accidental "VITE_…=" prefix guard as the Firebase config.
const CLIENT_ID = (import.meta.env.VITE_GOOGLE_CLIENT_ID ?? "")
  .replace(/^\s*VITE_[A-Z0-9_]*=\s*/, "")
  .trim();

export const isCalendarImportConfigured = CLIENT_ID.length > 0 && canUseGooglePopups;

export interface Busy {
  start: number;
  end: number;
}

// ---- Pure helpers (tested) -------------------------------------------------

/**
 * Weekly polls are stored on a reference week that may be in the past, so
 * read the calendar for the next upcoming copy of that week instead.
 * Returns how many weeks to move the slots forward (0 for date polls).
 */
export function weeksAhead(slots: number[], weekly: boolean, nowMs: number): number {
  if (!weekly || slots.length === 0) return 0;
  // Move until the last slot of the copied week hasn't passed yet.
  const last = Math.max(...slots);
  return last >= nowMs ? 0 : Math.ceil((nowMs - last) / (7 * 86_400_000));
}

/** Shift a slot by whole weeks in `tz`, so 9:00 stays 9:00 across a DST change. */
export function shiftWeeks(ms: number, weeks: number, tz: string): number {
  return weeks === 0 ? ms : DateTime.fromMillis(ms, { zone: tz }).plus({ weeks }).toMillis();
}

/** Slots (original instants) whose [start, start + granularity) overlaps no busy block. */
export function freeSlots(
  slots: number[],
  granularityMin: number,
  busy: Busy[],
  weeks: number,
  tz: string
): Set<number> {
  const step = granularityMin * 60_000;
  const free = new Set<number>();
  for (const ms of slots) {
    const s = shiftWeeks(ms, weeks, tz);
    const e = s + step;
    if (!busy.some((b) => b.start < e && b.end > s)) free.add(ms);
  }
  return free;
}

// ---- Google ----------------------------------------------------------------

interface TokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
}
interface TokenClient {
  requestAccessToken: (o?: { prompt?: string }) => void;
}
declare global {
  interface Window {
    google?: {
      accounts: {
        oauth2: {
          initTokenClient: (cfg: {
            client_id: string;
            scope: string;
            callback: (r: TokenResponse) => void;
            error_callback?: (e: { type?: string; message?: string }) => void;
          }) => TokenClient;
        };
      };
    };
  }
}

let gisLoading: Promise<void> | null = null;
function loadGis(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  gisLoading ??= new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = GIS_SRC;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      gisLoading = null;
      reject(new Error("Couldn't load Google sign-in."));
    };
    document.head.appendChild(s);
  });
  return gisLoading;
}

/** One token per permission, in memory only. */
const tokens = new Map<string, { token: string; expires: number }>();

/** An access token for `scope`; opens Google's consent popup when needed. */
async function getToken(scope: string = SCOPE): Promise<string> {
  const cached = tokens.get(scope);
  if (cached && cached.expires > Date.now() + 60_000) return cached.token;
  await loadGis();
  return new Promise((resolve, reject) => {
    const client = window.google!.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID,
      scope,
      callback: (r) => {
        if (!r.access_token) {
          reject(new Error(r.error || "No access"));
          return;
        }
        tokens.set(scope, { token: r.access_token, expires: Date.now() + (r.expires_in ?? 3600) * 1000 });
        resolve(r.access_token);
      },
      error_callback: (e) => reject(Object.assign(new Error(e.message || "Cancelled"), { code: e.type })),
    });
    client.requestAccessToken();
  });
}

async function fetchBusy(token: string, timeMin: number, timeMax: number): Promise<Busy[]> {
  const res = await fetch("https://www.googleapis.com/calendar/v3/freeBusy", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      timeMin: new Date(timeMin).toISOString(),
      timeMax: new Date(timeMax).toISOString(),
      items: [{ id: "primary" }],
    }),
  });
  if (res.status === 401) tokens.delete(SCOPE);
  if (!res.ok) throw new Error(`Google Calendar error ${res.status}`);
  const data = (await res.json()) as {
    calendars?: Record<string, { busy?: { start: string; end: string }[]; errors?: unknown[] }>;
  };
  const cal = data.calendars?.primary;
  if (cal?.errors?.length) throw new Error("Google Calendar couldn't read this calendar.");
  return (cal?.busy ?? []).map((b) => ({ start: Date.parse(b.start), end: Date.parse(b.end) }));
}

export interface CalendarImport {
  free: Set<number>;
  /** Weeks the slots were moved forward to read the calendar (weekly polls). */
  weeks: number;
  /** Monday of the week that was read (weekly polls), as an ISO date. */
  weekOf?: string;
}

/** Read the viewer's calendar for a poll's slots and return the free ones. */
export async function importFromGoogleCalendar(
  slots: number[],
  granularityMin: number,
  tz: string,
  weekly: boolean
): Promise<CalendarImport> {
  if (slots.length === 0) return { free: new Set(), weeks: 0 };
  const weeks = weeksAhead(slots, weekly, Date.now());
  const shifted = slots.map((ms) => shiftWeeks(ms, weeks, tz));
  const timeMin = Math.min(...shifted);
  const timeMax = Math.max(...shifted) + granularityMin * 60_000;
  const token = await getToken();
  const busy = await fetchBusy(token, timeMin, timeMax);
  return {
    free: freeSlots(slots, granularityMin, busy, weeks, tz),
    weeks,
    weekOf: weekly ? DateTime.fromMillis(timeMin, { zone: tz }).startOf("week").toISODate()! : undefined,
  };
}

// ---- Create the meeting in Google Calendar, with a Meet link ----------------

/**
 * "Create in Google Calendar": put the confirmed meeting into the organizer's
 * own Google Calendar with a Google Meet link, and let Google email the
 * invitation to the guests who left an address.
 *
 * This needs a permission Google classes as sensitive, so the feature stays
 * off until Google has verified the app for it (see
 * ops/MeetSpan-Google-verification-Meet.md). Turn it on with VITE_GOOGLE_MEET=1.
 */
const EVENTS_SCOPE = "https://www.googleapis.com/auth/calendar.events.owned";

export const isMeetConfigured =
  isCalendarImportConfigured && String(import.meta.env.VITE_GOOGLE_MEET ?? "").trim() === "1";

export interface EventInput {
  title: string;
  description: string;
  /** IANA zone the times are anchored to (matters for weekly meetings across daylight-saving changes). */
  tz: string;
  startMs: number;
  endMs: number;
  /** Guests to invite; Google emails them. */
  attendees: string[];
  /** An RRULE line for a weekly meeting, e.g. "RRULE:FREQ=WEEKLY;COUNT=10". */
  recur?: string;
  /** The organizer's own link (Zoom…), used as the location when no Meet link is made. */
  location?: string;
}

/** The request body for Calendar's events.insert. `meet` asks Google for a new Meet link. */
export function eventBody(e: EventInput, meet: { requestId: string } | { copy: unknown } | null): Record<string, unknown> {
  const at = (ms: number) => ({
    dateTime: DateTime.fromMillis(ms, { zone: e.tz }).toISO({ suppressMilliseconds: true }),
    timeZone: e.tz,
  });
  return {
    summary: e.title,
    description: e.description,
    start: at(e.startMs),
    end: at(e.endMs),
    ...(e.attendees.length ? { attendees: e.attendees.map((email) => ({ email })) } : {}),
    ...(e.recur ? { recurrence: [e.recur] } : {}),
    ...(e.location ? { location: e.location } : {}),
    ...(meet && "requestId" in meet
      ? { conferenceData: { createRequest: { requestId: meet.requestId, conferenceSolutionKey: { type: "hangoutsMeet" } } } }
      : meet
      ? { conferenceData: meet.copy }
      : {}),
  };
}

interface CreatedEvent {
  htmlLink?: string;
  hangoutLink?: string;
  conferenceData?: { entryPoints?: { entryPointType?: string; uri?: string }[] };
}

export interface CreatedMeeting {
  /** The Meet address, when one was made. */
  meetLink: string;
  /** Each event's page in Google Calendar. */
  eventLinks: string[];
}

/**
 * Create one calendar event per session. With `withMeet`, the first event
 * gets a new Meet link and the others share it, so a meeting that happens
 * twice a week has one room.
 */
export async function createGoogleCalendarEvents(events: EventInput[], withMeet: boolean): Promise<CreatedMeeting> {
  const token = await getToken(EVENTS_SCOPE);
  const out: CreatedMeeting = { meetLink: "", eventLinks: [] };
  let conference: unknown = null;
  for (const [i, e] of events.entries()) {
    const meet = !withMeet
      ? null
      : conference
      ? { copy: conference }
      : { requestId: `meetspan-${e.startMs}-${Date.now().toString(36)}-${i}` };
    const res = await fetch(
      // sendUpdates=all: Google emails every guest, not only those outside Google Calendar.
      "https://www.googleapis.com/calendar/v3/calendars/primary/events?conferenceDataVersion=1&sendUpdates=all",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(eventBody(e, meet)),
      }
    );
    if (res.status === 401) tokens.delete(EVENTS_SCOPE);
    if (!res.ok) throw new Error(`Google Calendar error ${res.status}`);
    const data = (await res.json()) as CreatedEvent;
    if (data.htmlLink) out.eventLinks.push(data.htmlLink);
    const link =
      data.hangoutLink ?? data.conferenceData?.entryPoints?.find((p) => p.entryPointType === "video")?.uri ?? "";
    if (link && !out.meetLink) out.meetLink = link;
    if (withMeet && !conference && data.conferenceData) conference = data.conferenceData;
  }
  return out;
}
