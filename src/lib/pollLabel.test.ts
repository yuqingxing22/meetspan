import { DateTime } from "luxon";
import { describe, expect, it } from "vitest";
import { withLang } from "./i18n";
import { pollDatesLabel } from "./pollLabel";
import type { PollMeta } from "./types";

const SH = "Asia/Shanghai", LA = "America/Los_Angeles";
const at = (day: string, hour: number) => DateTime.fromISO(day, { zone: SH }).set({ hour }).toMillis();
const meta = (over: Partial<PollMeta> = {}): PollMeta => ({
  title: "", createdAt: 0, status: "open", adminTokenHash: "", organizerUid: "u", organizerName: "", organizerTz: SH,
  granularityMin: 30, dailyWindow: { startHour: 9, endHour: 12 }, dateMode: "specific",
  dates: ["2027-01-04", "2027-01-08"], weekdays: [], slots: [at("2027-01-04", 9), at("2027-01-08", 9)], ...over,
});
const label = (m: PollMeta, tz?: string) => withLang("en", () => pollDatesLabel(m, { short: true, tz }));

describe("the days a poll covers", () => {
  it("are the organizer's, unless another zone is asked for", () => {
    expect(label(meta())).toBe("Jan 4 – Jan 8");
    expect(label(meta(), SH)).toBe("Jan 4 – Jan 8");
    expect(label(meta(), LA)).toBe("Jan 3 – Jan 7");
  });
  it("name the reader's weekdays for a weekly poll", () => {
    const weekly = meta({ dateMode: "weekly", dates: ["2027-01-04"], weekdays: [1], slots: [at("2027-01-04", 9)] });
    expect(label(weekly)).toContain("Mon");
    expect(label(weekly, LA)).toContain("Sun");
  });
  it("fall back to the saved dates when a poll has no times", () => {
    expect(label(meta({ slots: [] }), LA)).toBe("Jan 4 – Jan 8");
  });
});
