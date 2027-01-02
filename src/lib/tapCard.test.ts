import { DateTime } from "luxon";
import { describe, expect, it } from "vitest";
import { byDay, freeTimes, line, readCard, sharedTimes, startsIn, without, writeCard, type TapCard } from "./tapCard";

const ms = (iso: string, zone = "UTC") => DateTime.fromISO(iso, { zone }).toMillis();
const show = (w: { startMs: number; endMs: number }[], zone = "UTC") =>
  w.map((x) => DateTime.fromMillis(x.startMs, { zone }).toFormat("LL-dd HH:mm") + "–" + DateTime.fromMillis(x.endMs, { zone }).toFormat("HH:mm"));
const hours = (days: number[], from: number, to: number) => days.flatMap((d) => Array.from({ length: (to - from) * 2 }, (_, i) => `${d}-${from * 60 + i * 30}`));

describe("the next two weeks", () => {
  it("follow the usual week, from the next half hour on", () => {
    // Monday, 9:10.
    const free = freeTimes({ tz: "Asia/Shanghai", blocks: hours([1, 3], 9, 11), updatedAt: 0 }, [], ms("2027-01-04T09:10", "Asia/Shanghai"));
    expect(show(free, "Asia/Shanghai")).toEqual(["01-04 09:30–11:00", "01-06 09:00–11:00", "01-11 09:00–11:00", "01-13 09:00–11:00", "01-18 09:00–09:30"]);
  });
  it("leave out meetings, to the half hour", () => {
    const busy = [{ startMs: ms("2027-01-04T09:45"), endMs: ms("2027-01-04T10:15") }];
    expect(show(freeTimes({ tz: "UTC", blocks: hours([1], 9, 12), updatedAt: 0 }, busy, ms("2027-01-04T00:00"))).slice(0, 2)).toEqual(["01-04 09:00–09:30", "01-04 10:30–12:00"]);
  });
  it("keep local hours when the clocks change", () => {
    const free = freeTimes({ tz: "America/Los_Angeles", blocks: hours([6, 7], 9, 10), updatedAt: 0 }, [], ms("2027-03-12T00:00", "America/Los_Angeles"));
    expect(show(free, "America/Los_Angeles").slice(0, 2)).toEqual(["03-13 09:00–10:00", "03-14 09:00–10:00"]);
    expect(free[1].startMs - free[0].startMs).toBe(23 * 3600_000);
    // 2:00–3:00 doesn't exist that Sunday.
    expect(show(freeTimes({ tz: "America/Los_Angeles", blocks: hours([7], 1, 4), updatedAt: 0 }, [], ms("2027-03-13T12:00", "America/Los_Angeles")), "America/Los_Angeles")[0]).toBe("03-14 01:00–04:00");
  });
  it("work where the clock is 45 minutes off", () => {
    const free = freeTimes({ tz: "Asia/Kathmandu", blocks: hours([1], 9, 11), updatedAt: 0 }, [], ms("2027-01-04T09:10", "Asia/Kathmandu"));
    expect(show(free, "Asia/Kathmandu")).toEqual(["01-04 09:30–11:00", "01-11 09:00–11:00", "01-18 09:00–09:30"]);
  });
  it("are empty for an empty week", () => expect(freeTimes({ tz: "UTC", blocks: [], updatedAt: 0 }, [])).toEqual([]));
});

describe("times both have", () => {
  const w = (from: string, to: string) => ({ startMs: ms("2027-01-05T" + from), endMs: ms("2027-01-05T" + to) });
  const now = ms("2027-01-05T00:00");
  it("are where the two overlap long enough", () => {
    const a = [w("09:00", "12:00"), w("14:00", "18:00")], b = [w("08:00", "09:30"), w("11:30", "14:20"), w("15:00", "15:30"), w("17:00", "20:00")];
    expect(show(sharedTimes(a, b, now))).toEqual(["01-05 09:00–09:30", "01-05 11:30–12:00", "01-05 15:00–15:30", "01-05 17:00–18:00"]);
    expect(sharedTimes(b, a, now)).toEqual(sharedTimes(a, b, now));
    expect(show(sharedTimes(a, b, now, 60))).toEqual(["01-05 17:00–18:00"]);
  });
  it("start no earlier than the next half hour", () =>
    expect(show(sharedTimes([w("09:00", "12:00")], [w("09:00", "12:00")], ms("2027-01-05T10:01")))).toEqual(["01-05 10:30–12:00"]));
  it("can be none", () => expect(sharedTimes([w("09:00", "10:00")], [w("10:00", "11:00")], now)).toEqual([]));
  it("lose what was agreed", () =>
    expect(show(without([w("09:00", "12:00"), w("13:00", "14:00")], [w("10:00", "10:30"), w("13:00", "14:00")]))).toEqual(["01-05 09:00–10:00", "01-05 10:30–12:00"]));
  it("offer a start every half hour that leaves room", () => {
    expect(startsIn(w("09:00", "10:30"), 60)).toEqual([ms("2027-01-05T09:00"), ms("2027-01-05T09:30")]);
    expect(startsIn(w("09:00", "09:30"), 60)).toEqual([]);
  });
  it("are listed by the reader’s own days", () => {
    const days = byDay([{ startMs: ms("2027-01-05T14:00"), endMs: ms("2027-01-05T17:00") }], "Asia/Tokyo");
    expect(days.map((d) => [d.day, ...show(d.windows, "Asia/Tokyo")])).toEqual([["2027-01-05", "01-05 23:00–00:00"], ["2027-01-06", "01-06 00:00–02:00"]]);
  });
});

describe("a card", () => {
  const now = ms("2027-01-04T09:00");
  const card: TapCard = {
    name: "小林 👩🏽‍💻", zone: "Asia/Tokyo", account: "abcDEF123456", free: [{ startMs: now, endMs: now + 3600_000 }],
    polls: [{ id: "abc_-123", title: "读书会", at: undefined }, { id: "weekly1", title: "Weekly", at: { startMs: now, endMs: now + 1800_000, weekly: true } }],
  };
  const sent = (c: unknown) => JSON.parse(JSON.stringify(c));
  it("arrives as it was sent", () => expect(readCard(sent(writeCard(card)), now)).toEqual(card));
  it("says when free times weren’t shared", () => {
    expect(readCard(sent(writeCard({ ...card, free: undefined })), now)!.free).toBeUndefined();
    expect(readCard(sent(writeCard({ ...card, free: [] })), now)!.free).toEqual([]);
  });
  it("needs a name", () => {
    for (const c of [null, 1, "x", [], {}, { name: "" }, { name: " \n\u202e " }, { name: 5 }]) expect(readCard(c, now)).toBeUndefined();
  });
  it("drops what makes no sense", () => {
    const c = readCard({
      name: "x".repeat(500), zone: "Mars/Base", account: "../../etc",
      free: [[now, now - 1], ["a", "b"], null, [now, now + 99 * 86_400_000], [now + 1e15, now + 2e15], [now + 7200_000, now + 9000_000], [now, now + 3600_000], [now + 1800_000, now + 5400_000]],
      polls: [{ id: "javascript:alert(1)" }, { id: "okay-id", title: 7, at: [now, now + 5 * 86_400_000] }, null, "x"],
    }, now)!;
    expect(c.name).toHaveLength(40);
    expect(c.zone).toBe("UTC");
    expect(c.account).toBeUndefined();
    expect(c.free).toEqual([{ startMs: now, endMs: now + 5400_000 }, { startMs: now + 7200_000, endMs: now + 9000_000 }]);
    expect(c.polls).toEqual([{ id: "okay-id", title: "", at: undefined }]);
  });
  it("has limits", () => {
    const many = readCard({ name: "a", polls: Array(500).fill({ id: "abcd", title: "t" }), free: Array.from({ length: 5000 }, (_, i) => [now + i * 7200_000, now + i * 7200_000 + 60_000]) }, now)!;
    expect(many.polls).toHaveLength(10);
    expect(many.free!.length).toBeLessThanOrEqual(400);
  });
  it("keeps text on one plain line", () => {
    expect(line("a\u202eb\u0000c\n\td", 40)).toBe("a b c d");
    expect(line("👨‍👩‍👧".repeat(3), 40)).toBe("👨‍👩‍👧".repeat(3));
    expect([...line("😀".repeat(50), 10)]).toHaveLength(10);
  });
});
