import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import DeletePollModal from "../components/DeletePollModal";
import { ask, setAskHost } from "../lib/ask";
import { withLang } from "../lib/i18n";
import type { Card, PrivateMeeting } from "../lib/socialTypes";
import { computeSchedule } from "../lib/overlap";
import type { Participant, PollMeta } from "../lib/types";
import Best from "./Best";
import Notices from "./Notices";
import PrivateDetail, { type PrivateView } from "./PrivateDetail";

vi.mock("../firebase", () => ({
  isFirebaseConfigured: false,
  currentUid: () => null,
  authReady: Promise.resolve(null),
}));

const html = (node: JSX.Element) => withLang("zh", () => renderToStaticMarkup(<MemoryRouter>{node}</MemoryRouter>));
const at = Date.now() + 3 * 86400000;
const meeting: PrivateMeeting = {
  id: "m1", title: "论文互评", owner: "b", host: "Morgan", start: 0, minutes: 60, state: "open", status: "waiting",
  changed: 2, seen: 1, available: 1, total: 2, first: at, last: at, revision: 1, deadline: 0,
  options: [at], link: "", selection: [],
  members: [{ id: "a", name: "林晓", avatar: 0, zone: "", status: "waiting", selection: [] }],
};
const nothing = () => {};
const view = (over: Partial<PrivateView> = {}): PrivateView => ({
  m: meeting, zone: "Asia/Shanghai", host: false, confirmed: false, cancelled: false, ended: false, closed: false,
  days: [["1月5日", [at]]], counts: new Map([[at, 1]]), best: 1, chosen: [], saved: false, editing: false, setEditing: nothing,
  select: nothing, addTime: () => true, reopen: nothing, canReopen: true, reply: nothing, submit: nothing, snooze: nothing,
  copyLink: nothing, addToCalendar: nothing, busy: false, toast: null, ...over,
});

describe("confirming something final", () => {
  afterEach(() => setAskHost(undefined));
  it("deletes a poll after one tap, without typing anything", () => {
    const out = html(<DeletePollModal title="周会" busy={false} error={null} onCancel={nothing} onConfirm={nothing} />);
    expect(out).not.toContain("<input");
    expect(out).toContain("删除排期");
    expect(out).not.toMatch(/btn-danger"[^>]*disabled/);
  });
  it("uses the app's alert when there is one", async () => {
    const host = vi.fn().mockResolvedValue(true);
    setAskHost(host);
    const question = { title: "删除？", yes: "删除", danger: true };
    await expect(ask(question)).resolves.toBe(true);
    expect(host).toHaveBeenCalledWith(question);
  });
});

describe("invite-only polls in the app", () => {
  it("lets a guest choose times, and shows a host who can make each one", () => {
    const guest = html(<PrivateDetail view={view()} />);
    expect(guest).toContain("哪些时间你可以");
    expect(guest).toContain('aria-pressed="false"');
    expect(guest).not.toContain("受邀人 ·");
    const host = html(<PrivateDetail view={view({ host: true })} />);
    expect(host).toContain("点一个时间来确定");
    expect(host).toContain("1/2 人可以");
    expect(host).toContain("林晓");
  });
  it("offers no times once the poll is cancelled", () => {
    const out = html(<PrivateDetail view={view({ cancelled: true, ended: true, closed: true })} />);
    expect(out).toContain("已取消");
    expect(out).not.toContain("哪些时间你可以");
  });
});

describe("notifications in the app", () => {
  const show = (card: Partial<Card>) => html(<Notices view={{ filters: ["待处理", "全部"], filter: 0, setFilter: nothing, cards: [{ ...meeting, ...card }] }} />);
  it("asks for an answer while one is missing", () => {
    expect(show({})).toContain("待回复");
    expect(show({ state: "confirmed", start: at })).toContain("待确认");
    expect(show({ state: "confirmed", status: "ack", start: at })).toContain("已确认");
  });
  it("says so when there is nothing to do", () => {
    expect(html(<Notices view={{ filters: ["待处理"], filter: 0, setFilter: nothing, cards: [] }} />)).toContain("都处理好了");
  });
});

describe("the recommended time in the app", () => {
  const start = Date.UTC(2027, 0, 5, 7); // 15:00 in Shanghai, 7:00 in London, 23:00 the day before in Los Angeles
  const slots = [start, start + 1800000];
  const person = (id: string, tz: string, selectedSlots = slots) => ({ id, codename: id, tz, ownerUid: id, selectedSlots, updatedAt: 0 }) as Participant;
  const show = (people: Participant[]) => {
    const meta = { organizerTz: "Asia/Shanghai", dateMode: "specific", granularityMin: 30, slots } as unknown as PollMeta;
    const result = computeSchedule({ slots, granularityMin: 30, participants: people, durationMin: 60, sessionsPerWeek: 1 });
    return html(<Best result={result} meta={meta} participants={people} nameOf={(id) => id} onUse={nothing} confirmed={[]} />);
  };
  it("gives each time zone one line, with the day where it differs", () => {
    const out = show([person("苏念", "Asia/Shanghai"), person("林晓", "Asia/Shanghai"), person("陈默", "Europe/London"), person("Morgan", "America/Los_Angeles")]);
    expect(out).toContain("所有人都有空");
    expect(out.match(/<li data-comfort/g)).toHaveLength(3);
    expect(out).toMatch(/周一 23:00<small>深夜/);
    expect(out).toMatch(/陈默<\/span><b>7:00/);
  });
  it("says nothing about zones when everyone shares the organizer's clock in the daytime", () => {
    const out = show([person("苏念", "Asia/Shanghai"), person("林晓", "Asia/Shanghai")]);
    expect(out).not.toContain("best-zones");
  });
  it("names who can't come when no time suits everyone", () => {
    const out = show([person("苏念", "Asia/Shanghai"), person("林晓", "Asia/Shanghai", [])]);
    expect(out).toContain("没有所有人都合适的时间");
    expect(out).toContain("林晓");
    expect(out).toContain("选这个时间");
  });
});
