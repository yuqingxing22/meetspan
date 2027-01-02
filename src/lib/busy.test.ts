import { DateTime } from "luxon";
import { describe, expect, it } from "vitest";
import { busyTimes, meetingsOf, nextMeeting } from "./busy";
import type { Participant, PollMeta } from "./types";

const HOUR = 3600_000, DAY = 24 * HOUR;
const NOW = DateTime.fromISO("2027-01-04T08:00", { zone: "UTC" }).toMillis();
const poll = (startMs: number, more: Partial<PollMeta> = {}): PollMeta => ({
  title: "Group", createdAt: 0, status: "open", adminTokenHash: "", organizerTz: "UTC", organizerUid: "me", granularityMin: 30,
  dailyWindow: { startHour: 9, endHour: 18 }, dateMode: "specific", dates: [], weekdays: [], slots: [startMs, startMs + HOUR / 2],
  finalized: { meetingName: "Group", durationMin: 60, sessionsPerWeek: 1, type: "study", chosenSlots: [startMs] }, ...more,
} as PollMeta);
const person = (id: string, selectedSlots: number[]) => ({ id, codename: id, tz: "UTC", ownerUid: id, selectedSlots, updatedAt: 0 } as unknown as Participant);

describe("confirmed meetings", () => {
  const soon = NOW + DAY, later = NOW + 21 * DAY;
  it("take up this person’s time when they go", () => {
    const meta = poll(soon);
    expect(meetingsOf({ meta, participants: [person("me", meta.slots)] }, "me", NOW)).toEqual([{ startMs: soon, endMs: soon + HOUR }]);
    expect(meetingsOf({ meta, participants: [person("me", []), person("you", meta.slots)] }, "me", NOW)).toEqual([]);
  });
  it("count without the replies too, as for older polls on the list", () =>
    expect(busyTimes([{ meta: poll(soon) }], [], "me", NOW)).toEqual([{ startMs: soon, endMs: soon + HOUR }]));
  it("repeat each week, in an old poll as well", () => {
    const meta = poll(NOW - 70 * DAY + HOUR, { dateMode: "weekly", createdAt: NOW - 80 * DAY });
    expect(busyTimes([{ meta }], [], "me", NOW).map((w) => (w.startMs - NOW) / HOUR)).toEqual([1, 169]);
  });
  it("can be handed over however far away, and whoever goes", () => {
    const meta = poll(later);
    expect(meetingsOf({ meta }, "me", NOW)).toEqual([]);
    expect(nextMeeting({ meta, participants: [person("me", [])] }, NOW)).toEqual({ startMs: later, endMs: later + HOUR });
    expect(nextMeeting({ meta: poll(NOW - DAY) }, NOW)).toBeUndefined();
    expect(nextMeeting({ meta: { ...meta, finalized: undefined } }, NOW)).toBeUndefined();
  });
});
