import { hashToken } from "./ids";
import { buildICS } from "./ics";
import type { PrivateMeeting } from "./socialTypes";

type ConfirmedEvent = Pick<
  PrivateMeeting,
  "id" | "state" | "title" | "start" | "minutes" | "revision" | "link" | "changed" | "host"
>;

/** Export just the confirmed event. Guests, selections and access links stay in MeetSpan. */
export async function privateCalendar(m: ConfirmedEvent, now = Date.now()) {
  if (m.state !== "confirmed" || !m.start) throw new Error("Unconfirmed meeting");
  const startMs = m.start;
  const endMs = startMs + m.minutes * 60000;
  const calendarId = (await hashToken("meetspan:private:" + m.id)).slice(0, 32);
  const input = {
    calendarId,
    meta: {
      title: m.title,
      createdAt: m.changed,
      status: "closed" as const,
      adminTokenHash: "",
      organizerUid: "",
      organizerName: m.host,
      organizerTz: "UTC",
      granularityMin: 30,
      dailyWindow: { startHour: 0, endHour: 24 },
      dateMode: "specific" as const,
      dates: [],
      weekdays: [],
      slots: [startMs],
      meetingLink: m.link,
    },
    meetingName: m.title,
    recurring: false,
    participants: [],
    sessions: [{ startMs, endMs, slotCount: m.minutes / 30, count: 0, freeIds: [], missing: [], blockId: 0 }],
  };
  // The same invitation should update the same calendar event after a reschedule.
  return buildICS(input, now).replace(
    /^UID:[^\r\n]+(?:\r\nSEQUENCE:\d+)?/m,
    `UID:${calendarId}-0@meetspan.app\r\nSEQUENCE:${m.revision}`,
  );
}

export async function savePrivateCalendar(meeting: ConfirmedEvent) {
  const contents = await privateCalendar(meeting);
  const url = URL.createObjectURL(new Blob([contents], { type: "text/calendar;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "MeetSpan.ics";
  document.body.appendChild(a);
  try {
    a.click();
  } finally {
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
