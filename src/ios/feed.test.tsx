import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { withLang } from "../lib/i18n";
import type { Card, GroupMessage, Overview, PrivateMeeting } from "../lib/socialTypes";
import type { Participant, PollMeta } from "../lib/types";
import type { PollCard as Poll } from "../lib/usePollCards";
import { ago, buildFeed, mark, names } from "./feed";
import { setAt } from "./PollsHome";
import { PollCard } from "./Room";
import { stampOf, talk } from "./talk";

vi.mock("../firebase", () => ({
  isFirebaseConfigured: false,
  currentUid: () => null,
  authReady: Promise.resolve(null),
}));

const zone = "Asia/Shanghai";
const now = Date.UTC(2027, 0, 2, 7); // 15:00 on Saturday in Shanghai
const HOUR = 3600000, DAY = 24 * HOUR;
const card: Card = {
  id: "m1", title: "论文互评", owner: "b", host: "Morgan", start: 0, minutes: 60, state: "open", status: "waiting",
  changed: now - HOUR, seen: 0, available: 1, total: 2, first: now + DAY, last: now + 2 * DAY, revision: 1, deadline: 0,
};
const person = (id: string, updatedAt: number) => ({ id, codename: id, tz: zone, ownerUid: id, selectedSlots: [], updatedAt }) as Participant;
const poll = (over: Partial<Poll> = {}, meta: Partial<PollMeta> = {}): Poll => ({
  pollId: "p1", token: "", role: "organizer", title: "周会", createdAt: now - 3 * DAY, fresh: 0, participants: [],
  meta: {
    title: "周会", createdAt: now - 3 * DAY, status: "open", organizerUid: "me", organizerName: "苏念", organizerTz: zone,
    granularityMin: 30, dateMode: "specific", dates: ["2027-01-05"], weekdays: [], slots: [now + 3 * DAY, now + 3 * DAY + 1800000], ...meta,
  } as PollMeta,
  ...over,
});
const feed = ({ cards = [], polls = [], read = [], later = false, kept, ...data }: Partial<Overview> & { polls?: Poll[]; read?: string[]; later?: boolean; kept?: PrivateMeeting }) =>
  withLang("zh", () => buildFeed({
    data: { me: null, contacts: [], blocked: [], requests: [], code: null, cards, ...data }, polls, uid: "me", now, zone,
    kept: () => kept, later: () => later, read: (m) => read.includes(m),
  }));
const news = (f: ReturnType<typeof feed>) => f.days.flatMap((d) => d.items);

describe("the alerts tab", () => {
  it("asks for times while an invitation is open, and files it below once answered", () => {
    const [n] = feed({ cards: [card] }).todo;
    expect(n).toMatchObject({ who: [{ name: "Morgan" }], text: "邀请你选时间", title: "论文互评", detail: "1月3日–1月4日", ask: { open: "选时间" }, fresh: true });
    const done = feed({ cards: [{ ...card, status: "available", seen: now }] });
    expect(done.todo).toHaveLength(0);
    expect(news(done)[0]).toMatchObject({ key: n.key, detail: "已选时间", fresh: false });
  });
  it("says someone is waiting when an invitation seen before comes back", () => {
    expect(feed({ cards: [{ ...card, seen: now - 2 * HOUR }] }).todo[0].text).toBe("在等你选时间");
  });
  it("doesn't ask when it is too late, or put off for an hour", () => {
    expect(feed({ cards: [{ ...card, deadline: now - 1 }] }).todo).toHaveLength(0);
    expect(feed({ cards: [{ ...card, first: now - DAY, last: now - HOUR }] }).todo).toHaveLength(0);
    expect(feed({ cards: [card], later: true }).todo).toHaveLength(0);
  });
  it("lets a confirmed time be acknowledged once", () => {
    const set: Card = { ...card, state: "confirmed", start: now + DAY };
    expect(feed({ cards: [set] }).todo[0]).toMatchObject({ text: "定了时间", ask: { ack: { id: "m1" } } });
    expect(feed({ cards: [set] }).todo[0].detail).toMatch(/15:00/);
    for (const c of [{ ...set, status: "ack" as const }, { ...set, start: now - DAY }]) {
      expect(feed({ cards: [c] }).todo).toHaveLength(0);
      expect(news(feed({ cards: [c] }))[0].text).toBe("定了时间");
    }
  });
  it("tells a host when everyone has chosen, and nothing about a poll nobody answered", () => {
    const mine: Card = { ...card, status: "host", owner: "me" };
    expect(feed({ cards: [{ ...mine, available: 2 }] }).todo[0].text).toBe("可以定时间了");
    expect(news(feed({ cards: [mine] }))[0]).toMatchObject({ text: "有新回应", detail: "1/2 人已选时间" });
    const quiet = feed({ cards: [{ ...mine, available: 0, seen: now }] });
    expect([...quiet.todo, ...news(quiet)]).toHaveLength(0);
  });
  it("names the people who replied to an invite-only poll once it has loaded", () => {
    const mine: Card = { ...card, status: "host", owner: "me", total: 3 };
    const full = (...status: Card["status"][]) => ({ ...mine, members: status.map((s, i) => ({ id: "p" + i, name: "P" + i, avatar: 0, zone: "", status: s, selection: [] })) }) as unknown as PrivateMeeting;
    const line = (c: Card, kept: PrivateMeeting) => news(feed({ cards: [c], kept })).map((n) => [names(n.who), n.text])[0];
    expect(line(mine, full("available", "waiting", "waiting"))).toEqual(["P0", "选好了时间"]);
    expect(line(mine, full("available", "none", "waiting"))).toEqual(["P0 and P1", "回复了"]);
    expect(line({ ...mine, state: "confirmed", start: now + DAY }, full("ack", "available", "waiting"))).toEqual(["P0", "确认收到"]);
  });
  it("gathers replies to a link poll by day, newest first, and marks only the new ones", () => {
    const f = feed({ polls: [poll({ fresh: 2, participants: [person("me", now), person("Ana", now - HOUR), person("林晓", now - 2 * HOUR), person("Bo", now - DAY)] })] });
    expect(f.days.map((d) => d.label)).toEqual(["今天", "昨天"]);
    expect(news(f).map((n) => [names(n.who), n.fresh])).toEqual([["Ana and 林晓", true], ["Bo", false]]);
    expect(f.fresh).toBe(1);
  });
  it("says who is missing, and when the poll is ready", () => {
    const participants = [person("Ana", now - HOUR)];
    expect(news(feed({ polls: [poll({ participants }, { expected: ["Ana", "Bo"] })] }))[0].detail).toBe("还差 Bo");
    expect(feed({ polls: [poll({ participants }, { expected: ["Ana", "Bo"] })] }).todo).toHaveLength(0);
    expect(feed({ polls: [poll({ participants }, { expected: ["Ana"] })] }).todo[0]).toMatchObject({ text: "可以定时间了", to: "/o/p1" });
  });
  it("tells a guest the time once it is set", () => {
    const final = { finalized: { meetingName: "", durationMin: 30, sessionsPerWeek: 1, type: "team" as const, chosenSlots: [now + 3 * DAY] }, lastActivityAt: now - HOUR };
    expect(news(feed({ polls: [poll({ role: "guest" }, final)] }))[0]).toMatchObject({ text: "定了时间", who: [{ name: "苏念" }], to: "/p/p1", at: now - HOUR });
    expect(news(feed({ polls: [poll({ role: "guest" })] }))).toHaveLength(0);
  });
  it("puts people and groups where they can be answered", () => {
    const f = feed({
      requests: [{ id: "x", name: "陈默", avatar: 0, zone: "", incoming: 1, expires: now + DAY }, { id: "y", name: "Bo", avatar: 0, zone: "", incoming: 0, expires: now + DAY }],
      groups: [
        { id: "g1", name: "读书会", owner: "x", status: "invited", muted: 0, unread: 0, members: [] },
        { id: "g2", name: "跨时区小组", owner: "x", status: "active", muted: 0, unread: 3, members: [] },
        { id: "g3", name: "安静", owner: "x", status: "active", muted: 0, unread: 0, members: [] },
      ],
      cards: [card],
    });
    expect(f.todo.map((n) => n.key)).toEqual(["friends", "group-g1", "private-m1", "group-g2"]);
    expect(f.todo[0].who).toHaveLength(1);
    expect(f.todo[3]).toMatchObject({ count: 3, to: "/contacts?group=g2" });
    // Friends and groups can't be marked as read from here.
    expect(f.fresh).toBe(1);
  });
  it("forgets a mark when something new happens to the same poll", () => {
    const read = [mark({ key: "private-m1", at: card.changed })];
    expect(feed({ cards: [card], read }).fresh).toBe(0);
    expect(feed({ cards: [{ ...card, changed: now }], read }).fresh).toBe(1);
  });
  it("says how long ago in the fewest words", () => {
    const at = (ms: number) => withLang("zh", () => ago(now - ms, now, zone));
    expect([at(1000), at(5 * 60000), at(3 * HOUR), at(DAY), at(3 * DAY), at(20 * DAY)]).toEqual(["刚刚", "5 分钟前", "3 小时前", "15:00", "周三", "12月13日"]);
  });
  it("names up to two people", () => {
    const who = ["Ana", "Bo", "Cy", "Di"].map((name) => ({ id: name, name }));
    expect(withLang("en", () => [1, 2, 3, 4].map((n) => names(who.slice(0, n))))).toEqual(["Ana", "Ana and Bo", "Ana, Bo and 1 other", "Ana, Bo and 2 others"]);
    expect(withLang("zh", () => names(who))).toBe("Ana、Bo 等 4 人");
  });
});

describe("a group's conversation", () => {
  const say = (id: number, sender: string, created: number, over: Partial<GroupMessage> = {}): GroupMessage =>
    ({ id, sender, name: sender, meeting: "m1", title: "论文互评", reply: "works", link: "", created, ...over });
  const lay = (list: GroupMessage[]) => withLang("zh", () => talk(list, "me", zone, now));
  it("names a speaker once and gives the time after a pause", () => {
    const turns = lay([
      say(1, "b", now - 5 * HOUR, { reply: "poll" }), say(2, "b", now - 5 * HOUR + 1), say(3, "b", now - 5 * HOUR + 2, { reply: "ack" }),
      say(4, "me", now - 5 * HOUR + 3), say(5, "me", now - HOUR),
    ]);
    expect(turns.map((x) => [x.kind, x.own, x.stamp])).toEqual([["poll", false, "今天 10:00"], ["said", false, undefined], ["said", true, undefined], ["said", true, "今天 14:00"]]);
    expect(turns[1]).toMatchObject({ key: 2, items: [{ id: 2 }, { id: 3 }], about: undefined });
  });
  it("says which poll a reply is about when it isn't the last one mentioned", () => {
    const turns = lay([say(1, "b", now - 9, { reply: "poll" }), say(2, "b", now - 8, { meeting: "m2", title: "读书会" }), say(3, "b", now - 7, { meeting: "m2", title: "读书会" }), say(4, "b", now - 6)]);
    expect(turns.map((x) => x.kind === "said" && x.about?.title)).toEqual([false, "读书会", "论文互评"]);
  });
  it("writes the day out once it is further back", () => {
    expect(withLang("zh", () => [stampOf(now - DAY, zone, now), stampOf(now - 3 * DAY, zone, now)])).toEqual(["昨天 15:00", "12月30日 周三 15:00"]);
  });
  const show = (c?: Partial<Card>) => withLang("zh", () => renderToStaticMarkup(
    <MemoryRouter><PollCard id="m1" title="论文互评" zone={zone} now={now} card={c && { ...card, ...c }} /></MemoryRouter>));
  it("shows how far a poll has come and what to do next", () => {
    expect(show({})).toMatch(/1\/2 人已选.*data-main="true">选时间/);
    expect(show({ status: "available" })).toContain("修改我的时间");
    expect(show({ status: "host", available: 2 })).toMatch(/都选好了.*data-main="true">定时间/);
    expect(show({ state: "confirmed", start: now + DAY })).toMatch(/时间定了.*data-main="true">查看并确认/);
    expect(show({ state: "confirmed", start: now - DAY })).toMatch(/已结束.*room-poll-go">查看详情/);
    expect(show({ state: "cancelled" })).toContain("已取消");
    expect(show({ deadline: now - 1 })).not.toContain("选时间");
    expect(show()).toContain("查看投票");
  });
});

describe("a row on the first tab", () => {
  it("leaves the date to the tile beside it, and still says it aloud", () => {
    const at = Date.UTC(2027, 0, 5, 6);
    expect(withLang("zh", () => setAt(at, at + HOUR, zone))).toEqual({ note: "周二 · 14:00–15:00", day: "1月5日" });
    expect(withLang("en", () => setAt(at, at + HOUR, zone))).toEqual({ note: "Tue · 2:00–3:00 PM", day: "Jan 5" });
  });
});
