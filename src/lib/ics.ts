import { DateTime, IANAZone } from "luxon";
import { calendarZone, localStamp } from "./icalZone";
import type { Session } from "./overlap";
import type { Participant, PollMeta } from "./types";
import { sessionInFirstWeek, weeklyRRule } from "./repeat";

export interface IcsInput {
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
    .replace(/\r?\n/g, "\\n");
}

/** UTC timestamp in iCalendar basic format: 20260707T160000Z. */
function stamp(ms: number): string {
  return DateTime.fromMillis(ms, { zone: "utc" }).toFormat("yyyyLLdd'T'HHmmss'Z'");
}

/** Fold lines to <=75 octets with a leading space on continuations (RFC 5545). */
function fold(line: string): string {
  if (line.length <= 75) return line;
  const parts: string[] = [];
  let rest = line;
  parts.push(rest.slice(0, 75));
  rest = rest.slice(75);
  while (rest.length > 74) {
    parts.push(" " + rest.slice(0, 74));
    rest = rest.slice(74);
  }
  if (rest.length) parts.push(" " + rest);
  return parts.join("\r\n");
}

/**
 * A one-off is an instant. A weekly event repeats in the organizer's time zone.
 * `nowMs` is passed in (not read from the clock) to keep output deterministic.
 */
export function buildICS(input: IcsInput, nowMs: number): string {
  const { meta, meetingName, sessions, participants, recurring } = input;
  const dtstamp = stamp(nowMs);
  const names = participants.map((p) => p.codename).join(", ");
  const title = meetingName || meta.title || "Meeting";

  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//MeetSpan//Meeting Scheduler//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
  ];

  const events = sessions.map(s => recurring ? sessionInFirstWeek(meta, s) : s);
  const zone = recurring && meta.organizerTz !== "UTC" && IANAZone.isValidZone(meta.organizerTz)
    ? meta.organizerTz : null;
  if (zone && events.length) {
    const start = Math.min(...events.map(s => s.startMs));
    const end = meta.repeatEnd;
    const untilYear = !end ? undefined : "until" in end ? Number(end.until.slice(0, 4))
      : DateTime.fromMillis(start, { zone }).plus({ weeks: end.count + 1 }).year;
    lines.push(...calendarZone(zone, start, untilYear));
  }
  events.forEach((s, i) => {
    const desc = [
      `Proposed with MeetSpan.`,
      names ? `Attendees: ${names}.` : "",
      meta.organizerName ? `Organizer: ${meta.organizerName}.` : "",
      meta.meetingLink ? `Join: ${meta.meetingLink}` : "",
    ]
      .filter(Boolean)
      .join(" ");
    lines.push("BEGIN:VEVENT");
    lines.push(`UID:${s.startMs}-${i}@meetspan`);
    lines.push(`DTSTAMP:${dtstamp}`);
    if (zone) {
      lines.push(`DTSTART;TZID=${zone}:${localStamp(s.startMs, zone)}`);
      lines.push(`DTEND;TZID=${zone}:${localStamp(s.endMs, zone)}`);
    } else {
      lines.push(`DTSTART:${stamp(s.startMs)}`, `DTEND:${stamp(s.endMs)}`);
    }
    lines.push(fold(`SUMMARY:${esc(title)}`));
    if (desc) lines.push(fold(`DESCRIPTION:${esc(desc)}`));
    if (meta.meetingLink) {
      // Calendar apps show LOCATION up front and make a link in it tappable.
      lines.push(fold(`LOCATION:${esc(meta.meetingLink)}`));
      lines.push(fold(`URL:${meta.meetingLink}`));
    }
    if (recurring) lines.push(weeklyRRule(meta));
    lines.push("END:VEVENT");
  });

  lines.push("END:VCALENDAR");
  return lines.join("\r\n");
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

/** Trigger a browser download of an .ics file. */
export function downloadICS(filename: string, ics: string): void {
  const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename.endsWith(".ics") ? filename : `${filename}.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
