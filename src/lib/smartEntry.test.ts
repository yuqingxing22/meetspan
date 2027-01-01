import { describe, expect, it } from "vitest";
import { recognizeEntry } from "./smartEntry";
const now = Date.UTC(2027, 0, 1, 12);
describe("meeting text extraction", () => {
  it("does not turn a response deadline into a meeting date or time", () => {
    const result = recognizeEntry(
      "主题：讨论\n2027-01-08 14:00–15:00\n回复截止：2027-01-06 18:00",
      "UTC",
      now
    );
    expect(result.dates).toEqual(["2027-01-08"]);
    expect(result.windows).toEqual([{ start: 14, end: 15 }]);
    expect(result.warnings).toContain("deadline");
  });
  it("reads Chinese relative dates and afternoon hours in the stated zone", () => {
    expect(
      recognizeEntry(
        "主题：项目讨论\n下周五下午两点到三点\n北京时间",
        "UTC",
        now
      )
    ).toMatchObject({
      title: "项目讨论",
      dates: ["2027-01-08"],
      windows: [{ start: 14, end: 15 }],
      zone: "Asia/Shanghai",
      explicitZone: true,
    });
  });
  it("keeps explicit ISO dates, English meridiem and durations", () => {
    expect(
      recognizeEntry(
        "Subject: Review\n2027-01-08 2 pm to 3 pm\nfor 60 minutes\nPacific time",
        "UTC",
        now
      )
    ).toMatchObject({
      title: "Review",
      dates: ["2027-01-08"],
      windows: [{ start: 14, end: 15 }],
      minutes: 60,
      zone: "America/Los_Angeles",
    });
  });
  it("does not invent an end time, year rollover or ambiguous zone", () => {
    const result = recognizeEntry(
      "12月30日 下午两点 CST",
      "Europe/London",
      now
    );
    expect(result.windows).toEqual([]);
    expect(result.explicitZone).toBe(false);
    expect(result.warnings).toContain("endMissing");
    expect(result.warnings).toContain("zoneAmbiguous");
    expect(
      recognizeEntry("2027-02-30 14:00 to 15:00", "UTC", now).warnings
    ).toContain("dateInvalid");
  });
  it("warns before applying several ranges to several dates", () => {
    const result = recognizeEntry(
      "2027-01-08 09:00–10:00\n2027-01-09 14:00–15:30",
      "UTC",
      now
    );
    expect(result.dates).toHaveLength(2);
    expect(result.windows).toHaveLength(2);
    expect(result.warnings).toContain("multiple");
  });
  it("bounds input and rejects partial slots without rounding", () => {
    expect(
      recognizeEntry("tomorrow 14:15–15:45", "UTC", now).warnings
    ).toContain("halfHour");
    expect(
      recognizeEntry("January 8, 2027 12 am to 1 am", "UTC", now).windows
    ).toEqual([{ start: 0, end: 1 }]);
    expect(
      recognizeEntry(" ".repeat(16000) + "2027-01-08", "UTC", now).dates
    ).toEqual([]);
  });
});

it("preserves half-hour input through hour labels, preferences and slot generation", async () => {
  const { hourLabel } = await import("../components/useHourOptions");
  const { cleanPrefs } = await import("./prefs");
  const { buildSlots } = await import("./slots");
  const entry = recognizeEntry("2027-01-08 14:30–15:30", "UTC", now);
  expect(entry.windows).toEqual([{ start: 14.5, end: 15.5 }]);
  expect(hourLabel(14.5, true)).toContain(":30");
  expect(cleanPrefs({ customHours: entry.windows }).customHours).toEqual(
    entry.windows
  );
  expect(
    buildSlots(entry.dates, { startHour: 14.5, endHour: 15.5 }, 30, "UTC")
  ).toEqual([Date.UTC(2027, 0, 8, 14, 30), Date.UTC(2027, 0, 8, 15)]);
});
