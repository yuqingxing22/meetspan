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
    expect(result.starts).toEqual([14]);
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

// Friday, January 1, 2027, noon in Los Angeles.
const noon = Date.UTC(2027, 0, 1, 20);
const LA = "America/Los_Angeles";
const read = (text: string) => recognizeEntry(text, LA, noon);

describe("invitations as services and people write them", () => {
  it.each([
    ["Topic: Weekly review\nTime: Jan 15, 2027 02:00 PM Pacific Time (US and Canada)\nJoin Zoom Meeting\nhttps://us02web.zoom.us/j/12345678901?pwd=abc\nMeeting ID: 123 4567 8901\nPasscode: 123456",
      { title: "Weekly review", dates: ["2027-01-15"], windows: [], starts: [14], zone: LA, link: "https://us02web.zoom.us/j/12345678901?pwd=abc" }],
    ["Project sync\nFriday, January 15 · 2:00 – 3:00pm\nTime zone: America/Los_Angeles\nhttps://meet.google.com/abc-defg-hij",
      { title: "Project sync", dates: ["2027-01-15"], windows: [{ start: 14, end: 15 }], explicitZone: true }],
    ["林晓 邀请您参加腾讯会议\n会议主题：项目讨论\n会议时间：2027/01/15 14:00-15:00 (GMT+08:00) 中国标准时间 - 北京\nhttps://meeting.tencent.com/dm/AbCd1234\n#腾讯会议：123-456-789",
      { title: "项目讨论", dates: ["2027-01-15"], windows: [{ start: 14, end: 15 }], zone: "Asia/Shanghai", warnings: [] }],
    ["主题：周会\n时间：2027年1月15日 (周五) 14:00 - 15:00 (GMT+8)",
      { title: "周会", dates: ["2027-01-15"], windows: [{ start: 14, end: 15 }], zone: "Asia/Shanghai" }],
    ["组会 1月15日星期五下午2-3点 北京时间",
      { title: "组会", dates: ["2027-01-15"], windows: [{ start: 14, end: 15 }], zone: "Asia/Shanghai" }],
    ["下周三上午11点到1点", { dates: ["2027-01-06"], windows: [{ start: 11, end: 13 }] }],
    ["Jan 15 10-11:30am ET", { dates: ["2027-01-15"], windows: [{ start: 10, end: 11.5 }], zone: "America/New_York" }],
    ["15 January 2027, 14:00 to 15:30 London time", { dates: ["2027-01-15"], windows: [{ start: 14, end: 15.5 }], zone: "Europe/London" }],
    ["1/15/2027 2:30 PM - 4:00 PM", { dates: ["2027-01-15"], windows: [{ start: 14.5, end: 16 }] }],
    ["1月12日至14日 每天上午9点到11点", { dates: ["2027-01-12", "2027-01-13", "2027-01-14"], windows: [{ start: 9, end: 11 }] }],
    ["January 5, 6, and 7, 2027, 9am to 10am", { dates: ["2027-01-05", "2027-01-06", "2027-01-07"], windows: [{ start: 9, end: 10 }] }],
    ["noon to 1pm on Jan 20", { dates: ["2027-01-20"], windows: [{ start: 12, end: 13 }] }],
    ["2027年1月15日下午3点半到5点，3号楼205会议室", { dates: ["2027-01-15"], windows: [{ start: 15.5, end: 17 }] }],
  ])("%s", (text, expected) => expect(read(text)).toMatchObject(expected));

  it("uses a weekday to confirm a date, not to add one", () => {
    expect(read("1月8日 周五 9:00-10:30")).toMatchObject({ dates: ["2027-01-08"], warnings: [] });
    expect(read("1月8日 周四 9:00-10:30")).toMatchObject({ dates: ["2027-01-08"], warnings: ["weekday"] });
  });
  it("says when it filled in the half of the day, the year or the date order", () => {
    expect(read("明天3点到4点")).toMatchObject({ windows: [{ start: 15, end: 16 }], warnings: ["timeGuessed"] });
    expect(read("明天03:00-04:00")).toMatchObject({ windows: [{ start: 3, end: 4 }], warnings: [] });
    expect(recognizeEntry("1月5日 10:00-11:00", LA, Date.UTC(2026, 11, 20, 20))).toMatchObject({ dates: ["2027-01-05"], warnings: ["yearGuessed"] });
    expect(read("5/6/2027 10:00-11:00 London time").warnings).toEqual(["dateOrder"]);
  });
  it("leaves out reply-by dates and replaced times", () => {
    expect(read("1月8日下午3点到4点，请在1月6日前回复")).toMatchObject({ dates: ["2027-01-08"], warnings: ["deadline"] });
    expect(read("Please reply by Jan 6, 2027. Meeting Jan 8 10-11am")).toMatchObject({ dates: ["2027-01-08"], warnings: ["deadline"] });
    expect(read("周会改到周三下午4:30-5:30，原来是周二").dates).toEqual(["2027-01-06"]);
  });
  it("keeps lengths, reminders, phone numbers and IDs out of the times", () => {
    expect(read("提前10分钟入场，1月9日 10:00，一个半小时")).toMatchObject({ windows: [{ start: 10, end: 11.5 }], minutes: 90 });
    expect(read("Jan 9 at 10:00, 45 minutes")).toMatchObject({ windows: [], starts: [10], warnings: ["halfHour"] });
    expect(read("Call +1 (213) 555-0199, Jan 8 1:00-2:00 PM PT")).toMatchObject({ dates: ["2027-01-08"], windows: [{ start: 13, end: 14 }] });
    expect(read("May I ask you something? I will march on.")).toMatchObject({ title: "", dates: [], windows: [], starts: [] });
  });
  it("matches an offset to the current zone on the meeting date", () => {
    expect(read("July 20, 2027 9:00-10:00 (GMT-7)")).toMatchObject({ zone: LA, explicitZone: true });
    expect(read("July 20, 2027 9:00-10:00 (GMT-8)")).toMatchObject({ explicitZone: false, warnings: ["zoneAmbiguous"] });
  });
});

it("keeps syntax that iOS 16.0 cannot parse out of the app", async () => {
  const files = import.meta.glob("../**/*.{ts,tsx}", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
  const lookbehind = new RegExp("\\(\\?<" + "[!=]");
  expect(Object.keys(files).length).toBeGreaterThan(50);
  expect(Object.keys(files).filter((name) => lookbehind.test(files[name]))).toEqual([]);
});
