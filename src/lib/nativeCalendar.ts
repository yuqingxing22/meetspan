import { DateTime } from "luxon";
import { toFirstWeek } from "./repeat";
import { addToCalendar } from "./native";
import { t } from "./i18n";
import type { PollMeta } from "./types";

/**
 * In the app: put the confirmed meeting(s) into the phone's calendar through
 * the system's new-event sheet (the counterpart of the .ics download on the
 * web). Resolves with how many were added.
 */
export function addSessionsToCalendar(
  meta: PollMeta,
  title: string,
  sessions: { startMs: number; endMs: number }[]
): Promise<number> {
  const weekly = meta.dateMode === "weekly";
  const end = weekly ? meta.repeatEnd : undefined;
  const notes = meta.organizerName
    ? t("Scheduled with MeetSpan by {name}.", { name: meta.organizerName })
    : t("Scheduled with MeetSpan.");
  return addToCalendar(
    sessions.map((s) => ({
      title,
      notes: meta.meetingLink ? `${notes}\n${meta.meetingLink}` : notes,
      ...(meta.meetingLink ? { location: meta.meetingLink } : {}),
      startMs: toFirstWeek(meta, s.startMs),
      endMs: toFirstWeek(meta, s.endMs),
      weekly,
      ...(end && "count" in end ? { count: end.count } : {}),
      ...(end && "until" in end
        ? { untilMs: DateTime.fromISO(end.until, { zone: meta.organizerTz }).endOf("day").toMillis() }
        : {}),
    }))
  );
}
