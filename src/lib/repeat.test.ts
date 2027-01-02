import { describe, expect, it } from "vitest";
import { DateTime } from "luxon";
import { buildICS } from "./ics";
import { generateEmail } from "./email";
import { firstWeekMonday, nextOccurrence, repeatEndError, schedulableSlots, sessionInFirstWeek, sessionsInFirstWeek, invitationError, toFirstWeek, weeklyRRule } from "./repeat";
import type { PollMeta } from "./types";

const LA = "America/Los_Angeles";
// A weekly poll built in the week of Mon Oct 12 2026 (PDT), Mondays 9 AM.
const meta = (over: Partial<PollMeta> = {}): PollMeta => ({
  title: "Lab sync",
  createdAt: 0,
  status: "open",
  adminTokenHash: "",
  organizerUid: "u",
  organizerName: "",
  organizerTz: LA,
  granularityMin: 30,
  dailyWindow: { startHour: 9, endHour: 12 },
  dateMode: "weekly",
  dates: ["2026-10-12"],
  weekdays: [1],
  slots: [],
  ...over,
});
const nineAm = DateTime.fromISO("2026-10-12T09:00", { zone: LA }).toMillis();
const session = { startMs: nineAm, endMs: nineAm + 3600_000, slotCount: 2, count: 1, freeIds: [], missing: [], blockId: 0 };

describe("weekly repeat", () => {
  it.each([
    ["2027-03-07", "2027-03-08", "03:30"],
    ["2027-10-31", "2027-11-01", "01:30"],
  ])("preserves elapsed duration when moving %s onto a clock change", (date, firstWeek, endTime) => {
    const m = meta({ dates: [date], firstWeek });
    const startMs = DateTime.fromISO(date + "T01:30", { zone: LA }).toMillis();
    const moved = sessionInFirstWeek(m, { startMs, endMs: startMs + 3600000 });
    expect(moved.endMs - moved.startMs).toBe(3600000);
    expect(DateTime.fromMillis(moved.endMs, { zone: LA }).toFormat("HH:mm")).toBe(endTime);
  });

  it("writes COUNT or an end-of-day UNTIL into the RRULE", () => {
    expect(weeklyRRule(meta())).toBe("RRULE:FREQ=WEEKLY");
    expect(weeklyRRule(meta({ repeatEnd: { count: 10 } }))).toBe("RRULE:FREQ=WEEKLY;COUNT=10");
    // Dec 18 ends at 23:59:59 PST = 07:59:59 UTC the next day.
    expect(weeklyRRule(meta({ repeatEnd: { until: "2026-12-18" } }))).toBe("RRULE:FREQ=WEEKLY;UNTIL=20261219T075959Z");
  });

  it("moves the schedule to a later start week, keeping 9 AM across DST", () => {
    const m = meta({ firstWeek: "2027-01-11" });
    expect(firstWeekMonday(m).toISODate()).toBe("2027-01-11");
    const moved = DateTime.fromMillis(toFirstWeek(m, nineAm), { zone: LA });
    expect(moved.toFormat("yyyy-MM-dd HH:mm ccc")).toBe("2027-01-11 09:00 Mon");
    expect(toFirstWeek(meta(), nineAm)).toBe(nineAm); // no start week set: unchanged
  });

  it("puts both sides of a rolling week in the requested week, in local order", () => {
    const dates = ["2027-01-01", "2027-01-04"];
    const original = dates.map((date, i) => {
      const startMs = DateTime.fromISO(date + "T21:00", { zone: LA }).toMillis();
      return { ...session, startMs, endMs: startMs + 3600000, freeIds: [String(i)] };
    });
    expect(sessionsInFirstWeek(meta({ dates }), original)).toEqual(original);
    const m = meta({ dates, firstWeek: "2027-03-15" });
    const times = sessionsInFirstWeek(m, original);
    expect(times.map(s => DateTime.fromMillis(s.startMs, { zone: LA }).toFormat("yyyy-MM-dd HH:mm")))
      .toEqual(["2027-03-15 21:00", "2027-03-19 21:00"]);
    expect(times.map(s => s.freeIds)).toEqual([["1"], ["0"]]);
    const slots = original.map(s => s.startMs);
    expect(schedulableSlots({ ...m, slots, repeatEnd: { until: "2027-03-15" } })).toEqual([slots[1]]);
    expect(schedulableSlots({ ...m, slots, firstWeek: undefined, repeatEnd: { until: dates[0] } })).toEqual([slots[0]]);
    expect(original[0].freeIds).toEqual(["0"]);
    const ics = buildICS({ calendarId: "unique", meta: m, meetingName: "Sync", sessions: original, participants: [], recurring: true }, 0);
    expect(ics.match(/^DTSTART;TZID=.*$/gm)).toEqual([
      "DTSTART;TZID=America/Los_Angeles:20270315T210000",
      "DTSTART;TZID=America/Los_Angeles:20270319T210000",
    ]);
  });

  it("requires every weekly series to start by the inclusive local end date", () => {
    const times = [session, { ...session, startMs: nineAm + 4 * 86400000, endMs: nineAm + 4 * 86400000 + 3600000 }];
    const m = meta({ repeatEnd: { until: "2026-10-14" } });
    expect(invitationError(m, times)).not.toBe("");
    expect(invitationError(m, [session])).toBe("");
    expect(invitationError({ ...m, repeatEnd: { until: "2026-10-16" } }, times)).toBe("");
    expect(invitationError({ ...m, dateMode: "specific" }, times)).toBe("");
  });

  it("allows overlapping options but blocks an overlapping final invitation", () => {
    const times = [session, { ...session, startMs: nineAm + 1800000, endMs: nineAm + 5400000 }];
    expect(invitationError(meta(), times)).not.toBe("");
    expect(invitationError(meta(), times, true)).toBe("");
  });

  it("checks the end setting", () => {
    expect(repeatEndError(undefined, "2026-10-12")).toBe("");
    expect(repeatEndError({ count: 0 }, "2026-10-12")).not.toBe("");
    expect(repeatEndError({ count: 200 }, "2026-10-12")).not.toBe("");
    expect(repeatEndError({ until: "2027-02-29" }, "2026-10-12")).not.toBe("");
    expect(repeatEndError({ until: "" }, "2026-10-12")).not.toBe("");
    expect(repeatEndError({ until: "2026-10-01" }, "2026-10-12")).not.toBe("");
    expect(repeatEndError({ until: "2026-12-18" }, "2026-10-12")).toBe("");
  });

  it("carries the start week and end into the .ics and the email", () => {
    const m = meta({ firstWeek: "2027-01-11", repeatEnd: { count: 10 } });
    const ics = buildICS({ calendarId: "unique", meta: m, meetingName: "Lab sync", sessions: [session], participants: [], recurring: true }, 0);
    expect(ics).toContain("DTSTART;TZID=America/Los_Angeles:20270111T090000"); // 9 AM PST
    expect(ics).toContain("RRULE:FREQ=WEEKLY;COUNT=10");
    const input = { meta: m, meetingName: "Lab sync", durationMin: 60, sessionsPerWeek: 1, type: "team" as const, sessions: [session], participants: [] };
    expect(generateEmail({ ...input, lang: "en" }).body).toContain("Starting the week of Jan 11, for 10 weeks.");
    expect(generateEmail({ ...input, lang: "zh" }).body).toContain("从 1月11日 那周开始，共 10 周。");
  });
});

describe("the next occurrence", () => {
  const at = (iso: string, zone = LA) => DateTime.fromISO(iso, { zone }).toMillis();
  const hour = (iso: string) => ({ startMs: at(iso), endMs: at(iso) + 3600_000 });
  const local = (s?: { startMs: number }) => s && DateTime.fromMillis(s.startMs, { zone: LA }).toFormat("yyyy-MM-dd HH:mm");

  it("is the first one before the series starts, and stays until it ends", () => {
    expect(local(nextOccurrence(meta(), [hour("2026-10-12T09:00")], at("2026-10-01T00:00")))).toBe("2026-10-12 09:00");
    expect(local(nextOccurrence(meta(), [hour("2026-10-12T09:00")], at("2026-10-12T09:59")))).toBe("2026-10-12 09:00");
    expect(local(nextOccurrence(meta(), [hour("2026-10-12T09:00")], at("2026-10-12T10:00")))).toBe("2026-10-19 09:00");
  });
  it("keeps the local clock time across a clock change", () => {
    expect(local(nextOccurrence(meta(), [hour("2026-10-12T09:00")], at("2026-11-02T08:30")))).toBe("2026-11-02 09:00");
    expect(local(nextOccurrence(meta(), [hour("2026-10-12T09:00")], at("2026-11-02T09:59")))).toBe("2026-11-02 09:00");
    expect(local(nextOccurrence(meta(), [hour("2026-10-12T09:00")], at("2027-03-15T09:30")))).toBe("2027-03-15 09:00");
  });
  it("picks the earlier of several meetings a week", () => {
    const two = [hour("2026-10-12T09:00"), hour("2026-10-14T15:00")];
    expect(local(nextOccurrence(meta(), two, at("2026-10-20T00:00")))).toBe("2026-10-21 15:00");
  });
  it("ends after the last week or the last day", () => {
    const one = [hour("2026-10-12T09:00")];
    expect(local(nextOccurrence(meta({ repeatEnd: { count: 3 } }), one, at("2026-10-26T09:30")))).toBe("2026-10-26 09:00");
    expect(nextOccurrence(meta({ repeatEnd: { count: 3 } }), one, at("2026-10-26T10:00"))).toBeUndefined();
    expect(local(nextOccurrence(meta({ repeatEnd: { until: "2026-10-26" } }), one, at("2026-10-22T10:00")))).toBe("2026-10-26 09:00");
    expect(nextOccurrence(meta({ repeatEnd: { until: "2026-10-25" } }), one, at("2026-10-22T10:00"))).toBeUndefined();
  });
  it("does not repeat a one-time meeting", () => {
    const m = meta({ dateMode: "specific" });
    expect(local(nextOccurrence(m, [hour("2026-10-12T09:00"), hour("2026-10-13T09:00")], at("2026-10-12T12:00")))).toBe("2026-10-13 09:00");
    expect(nextOccurrence(m, [hour("2026-10-12T09:00")], at("2026-10-12T12:00"))).toBeUndefined();
    expect(nextOccurrence(m, [], 0)).toBeUndefined();
  });
});
