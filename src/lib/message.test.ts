import { DateTime } from "luxon";
import { describe, expect, it } from "vitest";
import { sessionAt } from "./finalized";
import { meetingMessage } from "./message";
import type { Participant, PollMeta } from "./types";

const at = (iso: string) => DateTime.fromISO(iso, { zone: "Asia/Shanghai" }).toMillis();
const start = at("2027-01-05T15:00");
const person = (codename: string, tz: string) =>
  ({ id: codename, codename, tz, ownerUid: codename, selectedSlots: [start, start + 1800000, start + 3600000], updatedAt: 0 }) as Participant;
const meta = (over: Partial<PollMeta> = {}) =>
  ({ title: "组会", organizerTz: "Asia/Shanghai", dateMode: "specific", granularityMin: 30, slots: [start], ...over }) as PollMeta;
const url = "https://meetspan.app/#/p/abc";
function write(people: Participant[], lang: "zh" | "en", over: Partial<PollMeta> = {}, starts = [start], options = false) {
  const m = meta(over);
  return meetingMessage({
    meta: m, meetingName: "组会", durationMin: 60, sessionsPerWeek: 1, type: "team",
    sessions: starts.map((ms) => sessionAt(ms, 60, m, people)), participants: people, options,
  }, url, lang);
}

describe("the message sent to everyone", () => {
  it("gives each clock one line, the organizer's first, and ends with the link", () => {
    const text = write([person("林晓", "Asia/Shanghai"), person("A", "Asia/Singapore"), person("Morgan", "America/Los_Angeles"), person("陈默", "Europe/London")], "zh");
    const lines = text.split("\n");
    expect(lines[0]).toBe("“组会”的时间定好了。");
    expect(lines.slice(2, 5).map((l) => l.split("：")[0])).toEqual(["中国 · 北京、上海", "美西 · 洛杉矶", "英国 · 伦敦"]);
    expect(lines[2]).toMatch(/1月5日.*15:00 – 16:00$/);
    expect(lines[3]).toMatch(/1月4日.*23:00/);
    expect(text).not.toContain("新加坡");
    expect(lines[lines.length - 1]).toBe(url);
  });
  it("names the zone once when everyone shares it, and includes the meeting link", () => {
    const text = write([person("林晓", "Asia/Shanghai")], "en", { meetingLink: "https://zoom.us/j/1" });
    expect(text).toContain("“组会” is set.");
    expect(text).toContain("(China · Beijing, Shanghai time)");
    expect(text.split("\n")).toContain("https://zoom.us/j/1");
  });
  it("lists options to choose from without saying anything is set", () => {
    const text = write([person("林晓", "Asia/Shanghai"), person("陈默", "Europe/London")], "zh", { meetingLink: "https://zoom.us/j/1" }, [start, start + 86400000], true);
    expect(text).toContain("有几个时间可以选");
    expect(text).toMatch(/\n1\. .*\n[\s\S]*\n2\. /);
    expect(text).not.toContain("定好了");
    expect(text).not.toContain("zoom.us");
  });
  it("joins back-to-back options into one window", () => {
    const text = write([person("林晓", "Asia/Shanghai")], "zh", {}, [start, start + 1800000], true);
    expect(text).toContain("定在这个时间可以吗");
    expect(text).toContain("任选 60 分钟");
  });
  it("says when a weekly meeting starts and ends", () => {
    const text = write([person("林晓", "Asia/Shanghai")], "zh", { dateMode: "weekly", repeatEnd: { count: 10 } });
    expect(text).toMatch(/周开始.*10/);
  });
});
