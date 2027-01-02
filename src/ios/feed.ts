import { DateTime } from "luxon";
import { replyLabel } from "../components/Inbox";
import { finalizedSessions } from "../lib/finalized";
import { datesPassed, deadlinePassed, readyToDecide, waitingOn } from "../lib/progress";
import { sessionsInFirstWeek } from "../lib/repeat";
import { localRange } from "../lib/slots";
import { say } from "../lib/social";
import type { Card, GroupSummary, Overview, PrivateMeeting } from "../lib/socialTypes";
import type { PollCard } from "../lib/usePollCards";

export interface Somebody { id: string; name: string }

/** One thing that happened, or one thing to do about it. */
export interface Notice {
  /** Stays the same while it moves from "to do" to the days below. */
  key: string;
  to: string;
  /** When it happened; 0 when only the service knows. */
  at: number;
  /** Who did it, latest first. */
  who: Somebody[];
  kind: "friend" | "group" | "invite" | "reply" | "set" | "cancelled" | "ready";
  /** Empty where the title says it all. */
  text: string;
  /** What it is about. */
  title?: string;
  detail?: string;
  fresh: boolean;
  count?: number;
  /** What to do. The first two are done from the list itself. */
  ask?: { ack: Card } | { join: GroupSummary } | { open: string };
}

export interface Feed {
  todo: Notice[];
  days: { label: string; items: Notice[] }[];
  fresh: number;
}

/** Days of news kept in one list; the polls themselves are all on the first tab. */
const MOST = 60;
/** How long the service keeps a friend request. */
const REQUEST_LIFE = 86400000;

/** "林晓、Ana 等 5 人" / "Lin, Ana and 3 others" */
export function names(who: Somebody[]): string {
  const [a, b] = who.map((p) => p.name);
  if (who.length < 2) return a ?? "";
  if (who.length === 2) return say(a + "、" + b, a + " and " + b);
  return say(`${a}、${b} 等 ${who.length} 人`, `${a}, ${b} and ${who.length - 2} other${who.length > 3 ? "s" : ""}`);
}

/** Minutes and hours today, the time of day yesterday, then the day. */
export function ago(at: number, now: number, zone: string): string {
  if (!at) return "";
  const then = DateTime.fromMillis(at, { zone }), today = DateTime.fromMillis(now, { zone }).startOf("day");
  const minutes = Math.floor((now - at) / 60000);
  if (minutes < 1) return say("刚刚", "now");
  if (then >= today) return minutes < 60 ? say(minutes + " 分钟前", minutes + "m ago") : say(Math.floor(minutes / 60) + " 小时前", Math.floor(minutes / 60) + "h ago");
  if (then >= today.minus({ days: 1 })) return then.toFormat("h:mm a");
  return then.toFormat(then >= today.minus({ days: 6 }) ? "ccc" : "LLL d");
}

/** A day and its hours, tight enough for one line beside a button. */
export const span = (start: number, end: number, zone: string, weekly = false) => localRange(start, end, zone, weekly).replace(" – ", "–");

const day = (ms: number, zone: string) => DateTime.fromMillis(ms, { zone }).toFormat("LLL d");

function dayLabel(at: number, now: number, zone: string): string {
  const today = DateTime.fromMillis(now, { zone }).startOf("day");
  return at >= +today ? say("今天", "Today")
    : at >= +today.minus({ days: 1 }) ? say("昨天", "Yesterday")
    : at >= +today.minus({ days: 6 }) ? say("过去 7 天", "Previous 7 days") : say("更早", "Earlier");
}

/** Replies to a link poll, one line for each day they came in, and the time its organizer chose. */
function fromLink(c: PollCard, uid: string, now: number, zone: string): { news: Notice[]; todo?: Notice } {
  const { meta, participants = [] } = c;
  if (!meta) return { news: [] };
  const to = c.role === "guest" ? "/p/" + c.pollId : "/o/" + c.pollId + (c.token ? "?k=" + c.token : "");
  const title = c.title || say("未命名投票", "Untitled poll");
  const final = sessionsInFirstWeek(meta, finalizedSessions(meta, participants))[0];
  if (c.role === "guest") {
    if (!final) return { news: [] };
    return { news: [{
      key: c.pollId, to, title, kind: "set", fresh: false, at: meta.lastActivityAt ?? meta.createdAt,
      who: [{ id: meta.organizerUid, name: meta.organizerName || say("发起人", "The organizer") }],
      text: say("定了时间", "set the time"),
      detail: span(final.startMs, final.endMs, zone, meta.dateMode === "weekly"),
    }] };
  }
  const others = participants
    .filter((p) => p.ownerUid !== meta.organizerUid && p.ownerUid !== uid)
    .sort((a, b) => b.updatedAt - a.updatedAt);
  const missing = waitingOn(meta, participants);
  const people = (n: number) => say("已有 " + n + " 人回复", n === 1 ? "1 reply so far" : n + " replies so far");
  const state = final ? span(final.startMs, final.endMs, zone, meta.dateMode === "weekly")
    : missing.length ? say("还差 ", "Waiting for ") + names(missing.map((name) => ({ id: name, name })))
    : meta.expected?.length ? say("所有人都回复了", "Everyone has replied") : people(participants.length);
  const byDay = new Map<string, typeof others>();
  for (const p of others) {
    const key = DateTime.fromMillis(p.updatedAt, { zone }).toISODate()!;
    byDay.set(key, [...(byDay.get(key) ?? []), p]);
  }
  let unseen = c.fresh;
  const news = [...byDay].map(([key, list], i): Notice => {
    const fresh = unseen > 0;
    unseen -= list.length;
    return {
      key: c.pollId + "." + key, to, title, kind: "reply", fresh, at: list[0].updatedAt,
      who: list.map((p) => ({ id: p.id, name: p.codename })),
      text: say("回复了", "replied"),
      detail: i ? undefined : state,
    };
  });
  return { news, todo: readyToDecide(meta, participants, now) && !datesPassed(meta, now) ? {
    key: c.pollId, to, title, kind: "ready", fresh: false, at: others[0]?.updatedAt ?? 0, who: [],
    text: say("可以定时间了", "Ready to set a time"),
    detail: deadlinePassed(meta, now) && missing.length ? say("已截止 · ", "Deadline passed · ") + people(participants.length) : say("所有人都回复了", "Everyone has replied"),
    ask: { open: say("定时间", "Set") },
  } : undefined };
}

/** An invite-only poll has one line: the last thing that changed. */
function fromCard(c: Card, kept: PrivateMeeting | undefined, later: boolean, now: number, zone: string): { news?: Notice; todo?: Notice } {
  const fresh = c.changed > c.seen;
  const end = c.start + c.minutes * 60000;
  const base = { key: "private-" + c.id, to: "/private/" + c.id, title: c.title, at: c.changed, fresh };
  const time = span(c.start, end, zone);
  const live = c.last > now;
  if (c.status === "host") {
    const all = c.total > 0 && c.available === c.total;
    const over = !!c.deadline && c.deadline <= now;
    // Once it is set, what matters is who has seen that.
    const said = (kept?.members ?? []).filter((p) => c.state === "confirmed" ? p.status === "ack" : p.status !== "waiting");
    const progress = say(`${c.available}/${c.total} 人已选时间`, `${c.available} of ${c.total} chose times`);
    if (c.state === "open" && live && (all || (over && c.available))) return { todo: {
      ...base, who: [], kind: "ready", text: say("可以定时间了", "Ready to set a time"),
      detail: all ? say("所有人都选好了", "Everyone chose times") : say("已截止 · ", "Deadline passed · ") + progress,
      ask: { open: say("定时间", "Set") },
    } };
    // Nothing has happened yet to a poll I just started or changed myself.
    if (!fresh && !c.available) return {};
    return { news: {
      ...base, who: said.map(({ id, name }) => ({ id, name })), kind: "reply",
      text: !said.length ? say("有新回应", "New response")
        : c.state === "confirmed" ? say("确认收到", "got it")
        : said.every((p) => p.status === "available") ? say("选好了时间", "chose times") : say("回复了", "replied"),
      detail: c.state === "confirmed" ? time : c.state === "cancelled" ? say("已取消", "Cancelled") : progress,
    } };
  }
  const who = [{ id: c.owner, name: c.host }];
  if (c.state === "cancelled") return { news: { ...base, who, kind: "cancelled", text: say("取消了投票", "cancelled the poll") } };
  if (c.state === "confirmed" && c.status !== "declined") {
    const line: Notice = { ...base, who, kind: "set", text: say("定了时间", "set the time"), detail: time };
    return c.status !== "ack" && end > now && !later ? { todo: { ...line, ask: { ack: c } } } : { news: line };
  }
  const waiting = c.state === "open" && c.status === "waiting" && live && (!c.deadline || c.deadline > now);
  const line: Notice = {
    ...base, who, kind: "invite",
    // It was open here before: the times changed, or they sent a reminder.
    text: waiting && fresh && c.seen ? say("在等你选时间", "is waiting for your times") : say("邀请你选时间", "invited you to choose times"),
    detail: !waiting ? c.status === "waiting" ? say("已结束", "Ended") : replyLabel(c.status)
      : c.deadline ? say("", "Due ") + day(c.deadline, zone) + say(" ", ", ") + DateTime.fromMillis(c.deadline, { zone }).toFormat("h:mm a") + say(" 截止", "")
      : day(c.first, zone) === day(c.last, zone) ? day(c.first, zone) : day(c.first, zone) + "–" + day(c.last, zone),
  };
  return waiting && !later ? { todo: { ...line, ask: { open: say("选时间", "Choose") } } } : { news: line };
}

/** What the alerts tab shows: things to do first, then what happened, newest first. */
export function buildFeed({ data, polls, uid, now, zone, kept, later, read }: {
  data?: Overview;
  polls: PollCard[];
  uid: string;
  now: number;
  zone: string;
  /** An invite-only poll in full, if this phone has it as it is now: it knows who replied. */
  kept: (c: Card) => PrivateMeeting | undefined;
  /** Put off for an hour. */
  later: (c: Card) => boolean;
  /** Marked as read just now, by `mark`. */
  read: (mark: string) => boolean;
}): Feed {
  const first: Notice[] = [], todo: Notice[] = [], last: Notice[] = [], news: Notice[] = [];
  const asking = (data?.requests ?? []).filter((p) => p.incoming).sort((a, b) => b.expires - a.expires);
  if (asking.length) first.push({
    key: "friends", to: "/contacts?tab=friends&requests=1", kind: "friend", fresh: false, at: asking[0].expires - REQUEST_LIFE,
    who: asking.map(({ id, name }) => ({ id, name })), text: say("想加你为好友", asking.length > 1 ? "want to connect" : "wants to connect"),
    detail: say("同意后可以互发邀请", "Accept to invite each other"), ask: { open: say("查看", "View") },
  });
  for (const g of data?.groups ?? []) {
    const who = g.members.filter((p) => p.id !== uid).map(({ id, name }) => ({ id, name }));
    if (g.status === "invited") first.push({
      key: "group-" + g.id, to: "/contacts", kind: "group", fresh: false, at: 0, who,
      text: say("邀请你加入小组", "You’re invited to a group"), title: g.name, ask: { join: g },
    });
    else if (g.unread) last.push({
      key: "group-" + g.id, to: "/contacts?group=" + g.id, kind: "group", fresh: false, at: 0, who, count: g.unread,
      text: "", title: g.name, detail: say(g.unread + " 条新回复", g.unread === 1 ? "1 new reply" : g.unread + " new replies"),
    });
  }
  const unread = (n: Notice): Notice => n.fresh && read(mark(n)) ? { ...n, fresh: false } : n;
  for (const c of data?.cards ?? []) {
    const r = fromCard(c, kept(c), later(c), now, zone);
    if (r.todo) todo.push(unread(r.todo));
    if (r.news) news.push(unread(r.news));
  }
  for (const c of polls) {
    const r = fromLink(c, uid, now, zone);
    if (r.todo) todo.push(r.todo);
    news.push(...r.news.map(unread));
  }
  const days: Feed["days"] = [];
  for (const n of news.sort((a, b) => b.at - a.at).slice(0, MOST)) {
    const label = dayLabel(n.at, now, zone);
    if (days[days.length - 1]?.label === label) days[days.length - 1].items.push(n);
    else days.push({ label, items: [n] });
  }
  todo.sort((a, b) => b.at - a.at);
  return { todo: [...first, ...todo, ...last], days, fresh: [...todo, ...news].filter((n) => n.fresh).length };
}

/** Names one piece of news, so the next one about the same poll is new again. */
export const mark = (n: Pick<Notice, "key" | "at">) => n.key + "@" + n.at;
