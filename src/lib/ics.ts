import { DateTime, IANAZone } from "luxon";
import { calendarZone, localStamp } from "./icalZone";
import { hashToken } from "./ids";
import type { Session } from "./overlap";
import type { Participant, PollMeta } from "./types";
import { sessionsInFirstWeek, weeklyRRule } from "./repeat";

export interface IcsInput {
  /** Opaque poll identifier, shared across downloads and independent of meeting time. */
  calendarId: string;
  meta: PollMeta;
  meetingName: string;
  sessions: Session[];
  participants: Participant[];
  /** True for weekly/recurring polls → each event repeats weekly, from the start week to the end (if any). */
  recurring: boolean;
}

/** Escape TEXT values per RFC 5545 (backslash, comma, semicolon, newline). */
function esc(s: string): string {
  return s
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n?|\n/g, "\\n");
}

/** UTC timestamp in iCalendar basic format: 20260707T160000Z. */
function stamp(ms: number): string {
  return DateTime.fromMillis(ms, { zone: "utc" }).toFormat("yyyyLLdd'T'HHmmss'Z'");
}

/** Fold lines to <=75 octets with a leading space on continuations (RFC 5545). */
function fold(line: string): string {
  let bytes = 0;
  let result = "";
  // Iterate Unicode code points so a fold cannot split a surrogate pair.
  for (const ch of line) {
    const code = ch.codePointAt(0)!;
    const size = code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
    if (bytes + size > 75) {
      result += "\r\n ";
      bytes = 1;
    }
    result += ch;
    bytes += size;
  }
  return result;
}

/**
 * A one-off is an instant. A weekly event repeats in the organizer's time zone.
 * `nowMs` is passed in (not read from the clock) to keep output deterministic.
 */
export function buildICS(input: IcsInput, nowMs: number): string {
  const { meta, meetingName, sessions, participants, recurring } = input;
  const dtstamp = stamp(nowMs);
  const title = meetingName || meta.title || "Meeting";
  // Use the stored edit time, not the download time. Seconds since 2020 fit
  // the iCalendar signed integer range even after the Unix 2038 boundary.
  const revision = Math.floor(((meta.lastActivityAt ?? meta.createdAt) - Date.UTC(2020, 0, 1)) / 1000);
  const sequence = Math.min(2147483647, Math.max(0, revision || 0));

  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//MeetSpan//Meeting Scheduler//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
  ];

  // Assign IDs before moving to the first week, which can reorder weekdays.
  const ordered = [...sessions].sort((a, b) => a.startMs - b.startMs).map((s, index) => ({ ...s, index }));
  const events = recurring ? sessionsInFirstWeek(meta, ordered) : ordered;
  const zone = recurring && meta.organizerTz !== "UTC" && IANAZone.isValidZone(meta.organizerTz)
    ? meta.organizerTz : null;
  if (zone && events.length) {
    const start = Math.min(...events.map(s => s.startMs));
    const end = meta.repeatEnd;
    const untilYear = !end ? undefined : "until" in end ? Number(end.until.slice(0, 4))
      : DateTime.fromMillis(start, { zone }).plus({ weeks: end.count + 1 }).year;
    lines.push(...calendarZone(zone, start, untilYear));
  }
  events.forEach(s => {
    const free = new Set(s.freeIds);
    const flexible = new Set(s.flexibleIds);
    const names = participants.flatMap(p => free.has(p.id) ? [p.codename]
      : flexible.has(p.id) ? [`${p.codename} (if needed)`] : []).join(", ");
    const desc = [
      "Scheduled with MeetSpan.",
      names ? `Attendees: ${names}.` : "",
      meta.organizerName ? `Organizer: ${meta.organizerName}.` : "",
      meta.meetingLink ? `Join: ${meta.meetingLink}` : "",
    ]
      .filter(Boolean)
      .join(" ");
    lines.push("BEGIN:VEVENT");
    lines.push(`UID:${input.calendarId}-${s.index}@meetspan.app`);
    lines.push(`SEQUENCE:${sequence}`);
    lines.push(`DTSTAMP:${dtstamp}`);
    if (zone) {
      lines.push(`DTSTART;TZID=${zone}:${localStamp(s.startMs, zone)}`);
      // Across a fall-back the local end may be identical to the start.
      // An elapsed duration also avoids an ambiguous local end on that day.
      const tz = IANAZone.create(zone);
      if (tz.offset(s.startMs) !== tz.offset(s.endMs)) {
        lines.push(`DURATION:PT${(s.endMs - s.startMs) / 1000}S`);
      } else {
        lines.push(`DTEND;TZID=${zone}:${localStamp(s.endMs, zone)}`);
      }
    } else {
      lines.push(`DTSTART:${stamp(s.startMs)}`, `DTEND:${stamp(s.endMs)}`);
    }
    lines.push(`SUMMARY:${esc(title)}`);
    if (desc) lines.push(`DESCRIPTION:${esc(desc)}`);
    if (meta.meetingLink) {
      // Calendar apps show LOCATION up front and make a link in it tappable.
      lines.push(`LOCATION:${esc(meta.meetingLink)}`);
      lines.push(`URL:${meta.meetingLink.replace(/[\r\n]/g, "")}`);
    }
    if (recurring) lines.push(weeklyRRule(meta));
    lines.push("END:VEVENT");
  });

  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n");
}

/**
 * A Google Calendar "add event" link for one session — opens a prefilled event
 * in the viewer's own calendar (and timezone). `recur` is an RRULE line for
 * weekly meetings (see weeklyRRule).
 */
export function googleCalendarLink(
  title: string,
  startMs: number,
  endMs: number,
  details: string,
  recur?: string,
  location?: string,
  organizerTz?: string
): string {
  const q = new URLSearchParams({
    action: "TEMPLATE",
    text: title,
    dates: `${stamp(startMs)}/${stamp(endMs)}`,
    details: location ? `${details}\n${location}` : details,
  });
  if (recur) q.set("recur", recur);
  if (recur && organizerTz) q.set("ctz", organizerTz);
  if (location) q.set("location", location);
  return `https://calendar.google.com/calendar/render?${q.toString()}`;
}

export function calendarFilename(title: string): string {
  const slug = title.trim().normalize("NFC").replace(/\.ics$/i, "").toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}_-]+/gu, "-").replace(/^-+/, "");
  // At most 60 Unicode code points, even with four-byte characters.
  const base = Array.from(slug).slice(0, 60).join("").replace(/-+$/, "");
  return `${base || "meeting"}.ics`;
}

/** Share a stable event identifier without embedding the poll's access link. */
export async function downloadICS(
  pollId: string, meta: PollMeta, meetingName: string, sessions: Session[], participants: Participant[]
): Promise<void> {
  const calendarId = (await hashToken("meetspan:calendar:" + pollId)).slice(0, 32);
  const ics = buildICS({
    calendarId, meta, meetingName, sessions, participants, recurring: meta.dateMode === "weekly",
  }, Date.now());
  const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = calendarFilename(meetingName || meta.title);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
