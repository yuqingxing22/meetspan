import { describe, expect, it } from "vitest";
import { datesPassed, deadlinePassed, readyToDecide, waitingOn } from "./progress";
import type { Participant, PollMeta } from "./types";

const now = Date.UTC(2027, 0, 5, 20); // January 6 in Shanghai, still January 5 in Los Angeles
const day = 86400000;
const meta = (over: Partial<PollMeta> = {}) => ({
  status: "open", organizerUid: "me", organizerTz: "Asia/Shanghai", dateMode: "specific", granularityMin: 30,
  slots: [now + day, now + 2 * day], ...over,
}) as PollMeta;
const person = (codename: string, ownerUid = codename) => ({ id: codename, codename, ownerUid, tz: "UTC", selectedSlots: [], updatedAt: 0 }) as Participant;

describe("whether a poll is ready for a decision", () => {
  it("waits while someone expected is missing, whatever the case of the name", () => {
    const m = meta({ expected: ["Morgan", "林晓"] });
    expect(waitingOn(m, [person(" morgan ")])).toEqual(["林晓"]);
    expect(readyToDecide(m, [person("Morgan")], now)).toBe(false);
    expect(readyToDecide(m, [person("morgan"), person("林晓")], now)).toBe(true);
  });
  it("counts the deadline by the organizer's calendar", () => {
    expect(deadlinePassed(meta({ deadline: "2027-01-05" }), now)).toBe(true);
    expect(deadlinePassed(meta({ deadline: "2027-01-05", organizerTz: "America/Los_Angeles" }), now)).toBe(false);
    expect(readyToDecide(meta({ deadline: "2027-01-05" }), [person("A")], now)).toBe(true);
  });
  it("says nothing without an answer from someone else, or without anything to wait for", () => {
    expect(readyToDecide(meta({ deadline: "2027-01-01" }), [person("我", "me")], now)).toBe(false);
    expect(readyToDecide(meta(), [person("A")], now)).toBe(false);
  });
  it("is over once decided, closed or past its last date", () => {
    const due = { deadline: "2027-01-01" };
    expect(readyToDecide(meta({ ...due, status: "closed" }), [person("A")], now)).toBe(false);
    expect(readyToDecide(meta({ ...due, finalized: {} as PollMeta["finalized"] }), [person("A")], now)).toBe(false);
    expect(datesPassed(meta({ slots: [now - day, now - 1800000] }), now)).toBe(true);
    expect(datesPassed(meta({ slots: [now - day], dateMode: "weekly" }), now)).toBe(false);
    expect(readyToDecide(meta({ ...due, slots: [now - day] }), [person("A")], now)).toBe(false);
  });
});
