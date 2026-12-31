import { describe, expect, it } from "vitest";
import { generateEmail } from "./email";
import { attendance, confirmedTiming, finalizedSessions, sameTimes, sessionAt } from "./finalized";
import type { Participant, PollMeta } from "./types";

const step = 30 * 60_000;
const meta = { granularityMin: 30, slots: [0, step, 2 * step, 3 * step] } as PollMeta;
const session = (start: number, min = 30) => sessionAt(start, min, meta, []);
function person(id: string, selectedSlots: number[], maybeSlots: number[] = []): Participant {
  return { id, codename: id, ownerUid: id, updatedAt: 0, tz: "UTC", selectedSlots, maybeSlots };
}

describe("meeting confirmation", () => {
  it("restores a shortened suggestion using its own duration", () => {
    const times = [session(step)];
    const timing = confirmedTiming(times);
    expect(timing.durationMin).toBe(30);
    const restored = finalizedSessions({
      ...meta, finalized: { ...timing, type: "team", meetingName: "Sync" },
    }, []);
    expect(sameTimes(times, restored)).toBe(true);
    expect(sameTimes([session(step, 60)], restored)).toBe(false);
  });

  it("keeps every part of a split meeting, independent of display order", () => {
    const times = [session(2 * step), session(0)];
    expect(confirmedTiming(times)).toEqual({ durationMin: 30, chosenSlots: [0, 2 * step], sessionsPerWeek: 2 });
    expect(sameTimes([...times].reverse(), times)).toBe(true);
    expect(sameTimes([session(0)], times)).toBe(false);
    expect(sameTimes([session(0), session(step)], times)).toBe(false);
  });

  it("distinguishes if-needed times from partial attendance across sessions", () => {
    const people = [
      person("Free", [0, step, 2 * step]),
      person("Partial", [0, 2 * step]),
      person("Flexible", [step, 2 * step], [0]),
      person("Missing", [], [0, step]),
      person("Unavailable", []),
    ];
    expect(attendance([session(0, 60), session(2 * step)], people, 30)).toEqual({
      flexible: ["Flexible"],
      unavailable: ["Partial", "Missing", "Unavailable"],
    });
  });

  it("restores flexible attendees and includes their local time in confirmed emails", () => {
    const participants = [
      person("Free", [0, step]),
      { ...person("Jo", [0], [step]), tz: "Asia/Shanghai" },
      person("Partial", [0]),
    ];
    const poll = { ...meta, organizerTz: "UTC", organizerName: "Free", dateMode: "specific" as const,
      finalized: { ...confirmedTiming([session(0, 60)]), meetingName: "Test", type: "team" as const } };
    const sessions = finalizedSessions(poll, participants);
    expect(sessions[0]).toMatchObject({ freeIds: ["Free"], flexibleIds: ["Jo"], missing: ["Partial"] });
    const input = { meta: poll, sessions, participants, ...poll.finalized };
    const body = generateEmail({ ...input, lang: "en" }).body;
    expect(body).toMatch(/Jo — .*8:00.*9:00.*\(if needed\)/);
    expect(body).not.toContain("Partial —");
    expect(generateEmail({ ...input, lang: "zh" }).body).toMatch(/Jo — .*备选/);
  });

  it("cannot confirm an empty selection", () => {
    expect(() => confirmedTiming([])).toThrow();
  });
});
