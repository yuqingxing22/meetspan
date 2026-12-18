import { describe, expect, it } from "vitest";
import { freeSlots, shiftWeeks, weeksAhead } from "./gcal";

const tz = "America/Los_Angeles";
const h = 3600_000;
const nine = Date.parse("2026-10-14T16:00:00Z"); // Wed 9:00 AM PDT

describe("calendar import helpers", () => {
  it("marks slots that don't overlap a busy block", () => {
    const slots = [nine, nine + h / 2, nine + h, nine + 1.5 * h];
    const busy = [{ start: nine + h / 2 + 10 * 60_000, end: nine + h + 5 * 60_000 }];
    expect([...freeSlots(slots, 30, busy, 0, tz)]).toEqual([nine, nine + 1.5 * h]);
  });

  it("a busy block ending exactly at a slot start doesn't block it", () => {
    expect(freeSlots([nine], 30, [{ start: nine - h, end: nine }], 0, tz).has(nine)).toBe(true);
  });

  it("moves a past weekly reference week to the upcoming copy", () => {
    expect(weeksAhead([nine], false, nine + 30 * 86_400_000)).toBe(0);
    expect(weeksAhead([nine], true, nine - h)).toBe(0);
    expect(weeksAhead([nine], true, nine + 10 * 86_400_000)).toBe(2);
  });

  it("keeps the local clock time across a DST change", () => {
    // Oct 14 → Nov 4: LA leaves daylight time on Nov 1, so 9:00 PDT → 9:00 PST.
    const moved = shiftWeeks(nine, 3, tz);
    expect(moved - nine).toBe(21 * 86_400_000 + h);
  });
});

describe("eventBody", () => {
  const base = {
    title: "Sync",
    description: "Scheduled with MeetSpan.",
    tz: "America/Los_Angeles",
    startMs: Date.UTC(2026, 9, 14, 16, 0),
    endMs: Date.UTC(2026, 9, 14, 17, 0),
    attendees: ["mei@example.com"],
  };

  it("anchors the time to the organizer's timezone and asks for a Meet link", async () => {
    const { eventBody } = await import("./gcal");
    const body = eventBody(base, { requestId: "r1" }) as Record<string, never>;
    expect(body.start).toEqual({ dateTime: "2026-10-14T09:00:00-07:00", timeZone: "America/Los_Angeles" });
    expect(body.attendees).toEqual([{ email: "mei@example.com" }]);
    expect(body.conferenceData).toEqual({
      createRequest: { requestId: "r1", conferenceSolutionKey: { type: "hangoutsMeet" } },
    });
  });

  it("repeats weekly, reuses a Meet room, and leaves out what isn't set", async () => {
    const { eventBody } = await import("./gcal");
    const room = { conferenceId: "abc" };
    const weekly = eventBody({ ...base, attendees: [], recur: "RRULE:FREQ=WEEKLY;COUNT=10" }, { copy: room }) as Record<string, never>;
    expect(weekly.recurrence).toEqual(["RRULE:FREQ=WEEKLY;COUNT=10"]);
    expect(weekly.conferenceData).toBe(room);
    expect(weekly.attendees).toBeUndefined();
    const plain = eventBody({ ...base, location: "https://zoom.us/j/1" }, null) as Record<string, never>;
    expect(plain.conferenceData).toBeUndefined();
    expect(plain.location).toBe("https://zoom.us/j/1");
  });
});

