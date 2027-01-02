import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { DateTime } from "luxon";
import { Avatar } from "../components/Avatar";
import DayBand from "../components/DayBand";
import Icon from "../components/Icon";
import { replyLabel } from "../components/Inbox";
import { ask } from "../lib/ask";
import { finalizedSessions } from "../lib/finalized";
import { getLang, t } from "../lib/i18n";
import { mailerEnabled } from "../lib/mailer";
import { meetingService } from "../lib/meetingLink";
import { inviteLink, shareLink, tap } from "../lib/native";
import { copyOwner, keepPrivate, privateCopy } from "../lib/offlineCopy";
import { currentUid } from "../firebase";
import { pollDatesLabel } from "../lib/pollLabel";
import { usePrefs } from "../lib/prefs";
import { datesPassed, deadlinePassed, readyToDecide } from "../lib/progress";
import { nextOccurrence, sessionsInFirstWeek } from "../lib/repeat";
import { detectTz, localRange } from "../lib/slots";
import { say, useSocial } from "../lib/social";
import { deletePolls } from "../lib/useMyPolls";
import { useToast } from "../lib/useToast";
import { span } from "./feed";
import { OfflineNote } from "./kit";
import Ready from "./Ready";
import { Sky } from "./Sky";
import SwipeRow from "./SwipeRow";
import { useRefresh } from "./system";
import { useRowMotion } from "./useRowMotion";
import type { Card } from "../lib/socialTypes";
import { CARD_LIMIT, type PollCard, type usePollCards } from "../lib/usePollCards";

interface Item {
  key: string;
  to: string;
  title: string;
  /** First possible day, or the chosen one. */
  at?: DateTime;
  weekly?: boolean;
  /** One line: who and by when, or the time that was chosen. */
  note: string;
  /** The date, where the note leaves it to the one on the left. */
  day?: string;
  /** The deadline or the dates on their own. */
  when?: string;
  /** Who has replied so far. */
  people?: { id: string; name: string }[];
  /** Mine, open, and nobody else has replied. */
  quiet?: boolean;
  /** Only invited accounts can open it. */
  closed?: boolean;
  badge?: { text: string; tone: "new" | "set" | "muted" };
  section: "todo" | "open" | "done";
  /** Where it goes in its section: soonest first while open, latest first after. */
  order: number;
  /** A poll this account runs: it can be shared and deleted from the list. */
  mine?: PollCard;
  next?: { start: number; end: number; link?: string; weekly?: boolean; people: { id: string; name: string; tz: string }[] };
}

const zh = () => getLang() === "zh";
const replies = (n: number) => n ? t(n === 1 ? "1 reply" : "{n} replies", { n }) : t("No replies yet");

/** When a meeting is. The date is already on the left, so only the weekday and the hours follow, and VoiceOver hears the date. */
export function setAt(start: number, end: number, tz: string): Pick<Item, "note" | "day"> {
  const s = DateTime.fromMillis(start, { zone: tz });
  const day = s.toFormat("ccc, LLL d"), full = span(start, end, tz);
  return full.startsWith(day) ? { note: full.replace(day, s.toFormat("ccc")), day: s.toFormat("LLL d") } : { note: full };
}

function fromPoll(c: PollCard, tz: string): Item {
  const { meta, participants = [] } = c;
  const guest = c.role === "guest";
  const final = meta ? sessionsInFirstWeek(meta, finalizedSessions(meta, participants)) : [];
  const weekly = meta?.dateMode === "weekly";
  const upcoming = meta && nextOccurrence(meta, final, Date.now());
  const first = (upcoming ?? final[0])?.startMs ?? meta?.slots[0];
  const over = !!final.length && !upcoming;
  const passed = !!meta && !final.length && datesPassed(meta);
  const ended = over || passed || (meta?.status === "closed" && !final.length);
  const ready = !!meta && !guest && readyToDecide(meta, participants);
  // The first day is already on the left, so the dates only follow when there is no deadline to say.
  const when = !meta ? "" : meta.deadline && meta.status === "open"
    ? deadlinePassed(meta) ? say("已截止", "deadline passed") : say("", "due ") + DateTime.fromISO(meta.deadline).toFormat("LLL d") + say("截止", "")
    : pollDatesLabel(meta, { short: true, tz });
  const note = !meta ? (c.failed ? t("Open this poll to try again.") : t("Loading…"))
    : final.length ? span(final[0].startMs, final[0].endMs, tz, weekly)
    : [
        guest && meta.organizerName ? t("From {name}", { name: meta.organizerName })
          // Their faces come first, so the number can be short.
          : zh() && participants.length ? participants.length + " 人" : replies(participants.length),
        when,
      ].filter(Boolean).join(" · ");
  return {
    key: c.pollId,
    to: guest ? `/p/${c.pollId}` : c.token ? `/o/${c.pollId}?k=${c.token}` : `/o/${c.pollId}`,
    title: c.title || (meta || c.failed ? t("Untitled poll") : ""),
    at: first ? DateTime.fromMillis(first, { zone: tz }) : undefined,
    weekly,
    note,
    ...(final.length && !weekly && first === final[0].startMs ? setAt(first, final[0].endMs, tz) : undefined),
    when,
    badge: ready ? { text: say("可以定了", "Ready to set"), tone: "new" }
      : c.fresh ? { text: t("+{n} new", { n: c.fresh }), tone: "new" }
      : over ? { text: say("已结束", "Ended"), tone: "muted" }
      : final.length ? { text: say("已定", "Set"), tone: "set" }
      : meta?.status === "closed" ? { text: t("Closed"), tone: "muted" }
      : passed ? { text: say("日期已过", "Dates passed"), tone: "muted" } : undefined,
    section: ended ? "done" : c.fresh || ready ? "todo" : "open",
    order: first ?? Infinity,
    people: guest || final.length ? undefined : participants.map((p) => ({ id: p.id, name: p.codename })),
    quiet: !!meta && !guest && !ended && !final.length && meta.status === "open" && !(meta.deadline && deadlinePassed(meta))
      && !!c.participants && participants.every((p) => p.ownerUid === currentUid()),
    mine: guest || !meta ? undefined : c,
    next: upcoming ? {
      start: upcoming.startMs, end: upcoming.endMs, link: meta?.meetingLink, weekly,
      people: participants.map((p) => ({ id: p.id, name: p.codename, tz: p.tz })),
    } : undefined,
  };
}

/** The app's first tab: what needs an answer, the next meeting, then the rest. */
export default function PollsHome({ state }: { state: ReturnType<typeof usePollCards> }) {
  const tz = usePrefs().tz || detectTz();
  const { data, uid, run } = useSocial();
  const { show, node } = useToast();
  const [, fetched] = useState(0);
  // Pulling the list down waits until the polls have loaded again.
  const loaded = useRef<() => void>();
  useEffect(() => {
    if (!state.loading) loaded.current?.();
  }, [state.loading]);
  useRefresh(() => new Promise<void>((done) => {
    loaded.current = done;
    state.refresh();
  }));
  async function remove(c: PollCard) {
    if (!(await ask({
      title: c.title ? say("删除“" + c.title + "”？", "Delete “" + c.title + "”?") : say("删除这个投票？", "Delete this poll?"),
      body: say("所有回复会一起删除，无法恢复。", "All replies go with it. This can’t be undone."),
      yes: t("Delete"), danger: true,
    }))) return;
    const r = await deletePolls([{ pollId: c.pollId, token: c.token, title: c.title, createdAt: c.createdAt }]);
    show(r.failed ? t("{n} couldn't be changed. Please try again.", { n: r.failed }) : t("Deleted 1 poll"));
    if (r.done) state.refresh();
  }
  const row = (i: Item) => <Row key={i.key} item={i} remove={remove} />;
  const now = Date.now();
  const kept = (c: Card) => {
    const m = privateCopy(c.id, uid || copyOwner());
    return m?.changed === c.changed ? m : undefined;
  };
  const items = state.cards.map((c) => fromPoll(c, tz));
  for (const c of data?.cards ?? []) {
    const set = c.state === "confirmed";
    const end = c.start + c.minutes * 60000;
    const gone = c.state === "cancelled" || c.status === "declined" || (set ? end < now : c.last < now);
    const waiting = c.state === "open" && c.status === "waiting" && (!c.deadline || c.deadline > now);
    const host = c.status === "host";
    items.push({
      key: "private-" + c.id,
      to: "/private/" + c.id,
      title: c.title,
      at: DateTime.fromMillis(set ? c.start : c.first, { zone: tz }),
      note: host ? c.minutes + say(" 分钟 · ", " min · ") + c.available + "/" + c.total + say(" 人已选时间", " replied") : t("From {name}", { name: c.host }),
      ...(set ? setAt(c.start, end, tz) : undefined),
      closed: true,
      badge: c.state === "cancelled" ? { text: say("已取消", "Cancelled"), tone: "muted" }
        : gone ? { text: c.status === "declined" ? replyLabel(c.status) : say("已结束", "Ended"), tone: "muted" }
        : set ? { text: say("已定", "Set"), tone: "set" }
        : waiting ? { text: say("待回复", "Reply"), tone: "new" }
        : host ? undefined : { text: replyLabel(c.status), tone: "muted" },
      section: gone ? "done" : waiting || c.changed > c.seen ? "todo" : "open",
      order: set ? c.start : c.first,
      next: set && !gone ? { start: c.start, end, people: [], link: kept(c)?.link } : undefined,
    });
  }
  const requests = data?.requests.filter((r) => r.incoming).length ?? 0;
  const next = items.filter((i) => i.next).sort((a, b) => a.next!.start - b.next!.start)[0];
  // The list leaves out meeting links. Get the next one's now, so it is there when it starts, connected or not.
  const missing = data?.cards.find((c) => next?.key === "private-" + c.id && !kept(c));
  const wanted = uid && missing && missing.id + "." + missing.changed;
  useEffect(() => {
    if (!wanted) return;
    run({ op: "detail", id: wanted.slice(0, wanted.lastIndexOf(".")) }).then(({ meeting }) => {
      if (!meeting) return;
      keepPrivate(uid, meeting);
      fetched((n) => n + 1);
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted]);
  const offline = state.failed && (state.savedAt < Infinity
    ? <OfflineNote at={state.savedAt} retry={state.retry} />
    : <div className="notice notice-warn connection-notice">
        <span role="alert">{t("Some polls or replies couldn’t be loaded.")}</span>
        <button type="button" className="btn btn-sm" onClick={state.retry}>{t("Try again")}</button>
      </div>);
  // With nothing coming up, the newest poll still waiting for a first reply leads.
  const quiet = next ? undefined : items.filter((i) => i.quiet).sort((a, b) => b.mine!.createdAt - a.mine!.createdAt)[0];
  const pick = (section: Item["section"]) => items
    .filter((i) => i.section === section && i !== next && i !== quiet)
    .sort((a, b) => section === "done" ? b.order - a.order : a.order - b.order);
  const todo = pick("todo"), open = pick("open"), done = pick("done");
  const box = useRowMotion<HTMLDivElement>([...todo, ...open, ...done].map((i) => i.key).join());
  if (!items.length && !requests) return state.loading
    ? <p role="status" className="ios-footnote">{t("Loading…")}</p>
    : <>{offline || <Empty />}{node}</>;
  return (
    <div className="polls-home" ref={box}>
      {offline}
      {(next || quiet || todo.length > 0 || requests > 0) && <div className="polls-now">
        {next && <Next item={next} tz={tz} />}
        {quiet && <Quiet item={quiet} />}
        {(todo.length > 0 || requests > 0) && (
          <section className="ios-section">
            <h2>{say("等你处理", "Needs attention")}</h2>
            <div className="ios-rows">
              {requests > 0 && (
                <Link className="poll-row" to="/contacts?tab=friends&requests=1">
                  <span className="poll-date" data-icon><Icon name="userCheck" size={22} /></span>
                  <span className="poll-text"><strong>{say("好友申请", "Friend requests")}</strong><small>{say("确认后可以互发邀请", "Accept to invite each other")}</small></span>
                  <b className="poll-badge" data-tone="new">{requests}</b>
                  <Icon name="chevronRight" size={16} className="ios-line-chevron" />
                </Link>
              )}
              {todo.map(row)}
            </div>
          </section>
        )}
      </div>}
      {(open.length > 0 || done.length > 0 || state.more || state.total > CARD_LIMIT) && <div className="polls-rest">
        {open.length > 0 && <List title={say("进行中", "In progress")} rows={open.map(row)} />}
        {state.more && (
          <button type="button" className="btn" onClick={state.showMore}>{t("Show more invitations")}</button>
        )}
        {done.length > 0 && <List title={say("已结束", "Past")} rows={done.map(row)} />}
        {state.total > CARD_LIMIT && (
          <Link className="btn" to="/settings?tab=polls">{t("All {n} polls", { n: state.total })}</Link>
        )}
      </div>}
      {!offline && !state.loading && items.length < 4 && <Ready />}
      {state.loading && <span className="sr-only" role="status">{t("Loading…")}</span>}
      {node}
    </div>
  );
}

function Empty() {
  return (
    <section className="ios-empty">
      <Sky small />
      <h2>{say("还没有投票", "No polls yet")}</h2>
      <p>{say("选几个合适的日期，让大家在各自的时区里选时间。", "Pick a few dates. Everyone can reply in their own time zone.")}</p>
      <Link className="btn btn-primary" to="/new" onClick={tap}>{t("New poll")}</Link>
      <Link className="ios-tutorial" to="/new?tour=1">
        <Icon name="help" size={17} />{say("看看怎么用", "Take a quick tour")}
      </Link>
    </section>
  );
}

function List({ title, rows }: { title: string; rows: ReactNode }) {
  return (
    <section className="ios-section">
      <h2>{title}</h2>
      <div className="ios-rows">{rows}</div>
    </section>
  );
}

function Row({ item: i, remove }: { item: Item; remove: (c: PollCard) => void }) {
  const mine = i.mine;
  const navigate = useNavigate();
  const link = (
    <Link className="poll-row" to={i.to} data-row={mine ? undefined : i.key} data-done={i.section === "done" || undefined}>
      <span className="poll-date" aria-hidden="true">
        {i.weekly ? <Icon name="repeat" size={22} /> : i.at ? <>
          <small>{i.at.toFormat(zh() ? "M月" : "LLL")}</small><b>{i.at.toFormat("d")}</b>
        </> : <Icon name="calendar" size={22} />}
      </span>
      <span className="poll-text">
        <strong>{i.title || t("Loading…")}</strong>
        <small>
          {i.closed && <><Icon name="lock" size={13} /><span className="sr-only">{say("仅受邀账号 · ", "Invite only · ")}</span></>}
          {!!i.people?.length && <Faces people={i.people} />}
          {i.day && <span className="sr-only">{i.day + say("，", ", ")}</span>}
          {i.note.split(" · ").map((part, n) => n ? <Fragment key={n}> · <span>{part}</span></Fragment> : part)}
        </small>
      </span>
      {i.badge && <b className="poll-badge" data-tone={i.badge.tone}>{i.badge.text}</b>}
      <Icon name="chevronRight" size={16} className="ios-line-chevron" />
    </Link>
  );
  if (!mine) return link;
  return (
    <SwipeRow id={i.key} open={{ label: say("打开", "Open"), icon: "calendar", onSelect: () => navigate(i.to) }} actions={[
      ...(mine.meta?.status === "open" ? [{
        label: say("分享", "Share"), icon: "share" as const,
        onSelect: () => invite(i),
      }] : []),
      ...(mailerEnabled ? [{ label: t("Delete"), icon: "trash" as const, danger: true, onSelect: () => remove(mine) }] : []),
    ]}>
      {link}
    </SwipeRow>
  );
}

const Faces = ({ people }: { people: { id: string; name: string }[] }) => (
  <span className="faces" aria-hidden="true">{people.slice(0, 3).map((p) => <Avatar key={p.id} person={p} />)}</span>
);

const invite = (i: Item) => void shareLink({
  title: i.title,
  text: t("Choose the times you’re free in your own time zone. No sign-up needed."),
  url: inviteLink(i.mine!.pollId),
});

/** A poll nobody else has answered yet: sending it is the next step. */
function Quiet({ item: i }: { item: Item }) {
  return (
    <section className="poll-set poll-quiet" aria-label={say("等大家回复", "Waiting for replies")}>
      <Link to={i.to}>
        <small>{say("等大家回复", "Waiting for replies")}</small>
        <strong>{i.title}</strong>
        <span>{i.people?.length ? <><Faces people={i.people} />{say("只有你填了时间", "Only you have replied")}</> : say("还没有人回复", "No replies yet")}{i.when && " · " + i.when}</span>
      </Link>
      <button type="button" className="btn" onClick={() => { tap(); invite(i); }}>
        <Icon name="share" size={18} /> {say("分享邀请链接", "Share invite link")}
      </button>
    </section>
  );
}

/** "Tomorrow", "in 3 days": how far off a meeting is, by calendar day. */
function until(start: number, end: number, tz: string): string {
  const now = Date.now();
  if (start <= now && now < end) return say("正在进行", "Happening now");
  const minutes = Math.ceil((start - now) / 60000);
  if (minutes < 60) return minutes + say(" 分钟后", " min from now");
  const days = Math.round(DateTime.fromMillis(start, { zone: tz }).startOf("day")
    .diff(DateTime.now().setZone(tz).startOf("day"), "days").days);
  return days <= 0 ? say("今天", "Today") : days === 1 ? say("明天", "Tomorrow") : say(days + " 天后", "In " + days + " days");
}

function Next({ item: i, tz }: { item: Item; tz: string }) {
  const { start, end, link, weekly, people } = i.next!;
  return (
    <section className="poll-set poll-next" aria-label={say("下一场会议", "Next meeting")}>
      <Link to={i.to}>
        <small>{say("下一场 · ", "Up next · ") + until(start, end, tz) + (weekly ? say(" · 每周", " · Weekly") : "")}</small>
        <strong>{i.title}</strong>
        <span>{localRange(start, end, tz)}</span>
        {people.length > 1 && <DayBand compact startMs={start} people={people} />}
      </Link>
      {link && (
        <a className="btn" href={link} target="_blank" rel="noopener noreferrer">
          <Icon name="video" size={18} /> {t("Join on {service}", { service: t(meetingService(link)) })}
        </a>
      )}
    </section>
  );
}
