import { useCallback, useEffect, useLayoutEffect, useRef, type MutableRefObject, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { DateTime } from "luxon";
import { Avatar } from "../components/Avatar";
import Icon, { type IconName } from "../components/Icon";
import { t } from "../lib/i18n";
import { meetingService } from "../lib/meetingLink";
import { reducedMotion, tick } from "../lib/native";
import { keyboardTop, watchKeyboard } from "../lib/nativeKeyboard";
import { usePrefs } from "../lib/prefs";
import { detectTz, localRange } from "../lib/slots";
import { say } from "../lib/social";
import type { Card, GroupDetail, GroupMessage, GroupReply } from "../lib/socialTypes";
import { BottomBar, DateTile, NavBar } from "./kit";
import { play, SPRING } from "./spring";
import { place } from "./system";
import { talk, type Turn } from "./talk";

/** What the group page hands over: its state and actions. */
export interface RoomView {
  id: string;
  uid: string;
  name: string;
  group?: GroupDetail;
  /** The invite-only polls this account can open. */
  cards: Card[];
  /** Loads what came before, when there is more. */
  older?: () => void;
  problem: ReactNode;
  loading: boolean;
  /** Polls a reply can be about, oldest first. */
  polls: [string, string][];
  target: string;
  setTarget: (id: string) => void;
  replies: { id: GroupReply; label: string }[];
  reply: GroupReply;
  setReply: (r: GroupReply) => void;
  link: string;
  setLink: (v: string) => void;
  send: () => void;
  busy: boolean;
  openSettings: () => void;
  /** Keep the newest message in view until the reader scrolls up. */
  followLatest: MutableRefObject<boolean>;
  dialogs: ReactNode;
}

const end = () => document.documentElement.scrollHeight;
const SIGNS: Partial<Record<GroupMessage["reply"], IconName>> = { ack: "check", works: "check", reschedule: "repeat", more: "clock" };

/** A poll in the conversation: how far it has come, and the one thing to do about it. */
export function PollCard({ id, title, card: c, zone, now = Date.now() }: { id: string; title: string; card?: Card; zone: string; now?: number }) {
  if (!c) return (
    <Link className="room-poll" to={"/private/" + id} onClick={tick}>
      <span className="room-poll-head"><span className="poll-date" data-icon><Icon name="calendar" size={22} /></span><span><strong>{title}</strong></span></span>
      <span className="room-poll-go">{say("查看投票", "View poll")}</span>
    </Link>
  );
  const day = (ms: number) => DateTime.fromMillis(ms, { zone }).toFormat("LLL d");
  const set = c.state === "confirmed";
  const ended = set ? c.start + c.minutes * 60000 <= now : c.last <= now || (!!c.deadline && c.deadline <= now);
  const host = c.status === "host";
  const all = c.total > 0 && c.available === c.total;
  const [go, main] = c.state === "cancelled" || c.status === "declined" ? [say("查看投票", "View poll"), false]
    : set ? !ended && !host && c.status !== "ack" ? [say("查看并确认", "View and confirm"), true] : [say("查看详情", "View details"), false]
    : host ? all && c.last > now ? [say("定时间", "Set the time"), true] : [c.available ? say("查看回复", "View replies") : say("查看投票", "View poll"), false]
    : ended ? [say("查看投票", "View poll"), false]
    : c.status === "waiting" ? [say("选时间", "Choose times"), true] : [say("修改我的时间", "Change my times"), false];
  return (
    <Link className="room-poll" to={"/private/" + id} data-state={c.state} onClick={tick}>
      <span className="room-poll-head">
        <DateTile at={set ? c.start : c.first} zone={zone} />
        <span>
          <strong>{c.title}</strong>
          <small>{set ? localRange(c.start, c.start + c.minutes * 60000, zone)
            : (day(c.first) === day(c.last) ? day(c.first) : day(c.first) + " – " + day(c.last)) + " · " + c.minutes + say(" 分钟", " min")}</small>
        </span>
      </span>
      {c.state === "cancelled" ? <span className="room-poll-state">{say("已取消", "Cancelled")}</span>
        : set ? <span className="room-poll-state" data-set><Icon name="check" size={15} strokeWidth={2.6} />{ended ? say("已结束", "Ended") : say("时间定了", "Time set")}</span>
        : <span className="room-poll-state">
            <span className="room-poll-bar" aria-hidden="true"><i style={{ width: (c.total ? c.available / c.total : 0) * 100 + "%" }} /></span>
            {all ? say("都选好了", "Everyone chose") : say(`${c.available}/${c.total} 人已选`, `${c.available} of ${c.total} chose`)}
          </span>}
      <span className="room-poll-go" data-main={main || undefined}>{go}</span>
    </Link>
  );
}

function Said({ turn, since, label }: { turn: Turn & { kind: "said" }; /** Messages after this one arrive while the screen is open. */ since: number; label: (reply: GroupMessage["reply"]) => string }) {
  return (
    <article className="room-said" data-self={turn.own || undefined}>
      {!turn.own && <Avatar person={{ id: turn.sender, name: turn.name }} />}
      <div>
        {turn.own ? <span className="sr-only">{say("我", "You")}</span> : <small>{turn.name}</small>}
        {turn.about && <Link className="room-about" to={"/private/" + turn.about.id} onClick={tick}>{turn.about.title}</Link>}
        {turn.items.map((m) => m.link ? (
          <a key={m.id} className="room-say room-link" data-new={m.id > since || undefined} href={m.link} target="_blank" rel="noopener noreferrer">
            <span><Icon name="video" size={19} /></span>
            <b>{t(meetingService(m.link))}<small>{say("加入会议", "Join meeting")}</small></b>
          </a>
        ) : (
          <p key={m.id} className="room-say" data-reply={m.reply} data-new={m.id > since || undefined}>{SIGNS[m.reply] && <Icon name={SIGNS[m.reply]!} size={16} strokeWidth={2.4} />}{label(m.reply)}</p>
        ))}
      </div>
    </article>
  );
}

/** How far it still is from its place, while it glides there. */
const drift = (el: Element) => new DOMMatrixReadOnly(getComputedStyle(el).transform).m42;

/** Its place just moved by `shift`: it glides there from where it is seen now. */
function glide(el: Element | null, shift: number) {
  const from = el && !reducedMotion() ? Math.round(shift + drift(el)) : 0;
  if (from) play(el, [{ transform: `translateY(${from}px)` }, { transform: "none" }], { duration: 420, easing: SPRING });
}

/**
 * The reply bar rides on the keyboard, and the conversation moves up with it.
 * Both are only shifted: scrolling or laying out the page at that moment
 * leaves it blank for a frame or two on iOS. Nobody scrolls meanwhile, as a
 * touch on the conversation puts the keyboard away.
 */
function useAboveKeyboard() {
  useEffect(() => {
    const root = document.documentElement;
    const fit = () => {
      const bar = document.querySelector<HTMLElement>(".ios-bar"), list = document.querySelector<HTMLElement>(".room-talk");
      // A sheet on top has the keyboard to itself.
      const keys = document.querySelector("dialog[open]") ? 0 : Math.max(0, window.innerHeight - keyboardTop());
      // The room it keeps for the home indicator goes behind the keyboard.
      const up = keys && bar ? Math.max(0, Math.round(keys - parseFloat(getComputedStyle(bar).paddingBottom) + 10)) : 0;
      // A short conversation only moves as far as the bar would cover it.
      const foot = list ? list.offsetTop + list.offsetHeight - window.scrollY : 0;
      const free = window.innerHeight - (bar?.offsetHeight ?? 0) - 12 - foot;
      root.style.setProperty("--room-keys", up + "px");
      root.style.setProperty("--room-lift", Math.round(Math.min(up, Math.max(0, up - free))) + "px");
    };
    const stop = watchKeyboard(fit);
    window.addEventListener("resize", fit);
    return () => {
      stop();
      window.removeEventListener("resize", fit);
      root.style.removeProperty("--room-keys");
      root.style.removeProperty("--room-lift");
    };
  }, []);
}

/** Pulling the conversation puts the keyboard away. */
const putAway = () => {
  if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
};

/** A group in the app: one conversation, with the fixed replies always at hand. */
export default function Room({ view: v }: { view: RoomView }) {
  const { group, followLatest } = v;
  const zone = usePrefs().tz || detectTz();
  useAboveKeyboard();
  const count = group?.messages.length ?? 0;
  const latest = group?.messages[count - 1]?.id ?? 0;
  // What is there when the screen opens is simply there; what comes later arrives.
  const opened = useRef(0);
  if (!opened.current) opened.current = latest;
  // Something new pushes the rest up, rather than the page jumping to it.
  const list = useRef<HTMLElement>(null);
  const shown = useRef(0);
  useLayoutEffect(() => {
    const arrived = !!shown.current && latest > shown.current;
    shown.current = latest;
    if (!arrived || !followLatest.current) return;
    const y = window.scrollY;
    place(Infinity);
    glide(list.current, window.scrollY - y);
  }, [latest, followLatest]);
  useEffect(() => {
    if (!latest) return;
    const frame = requestAnimationFrame(() => followLatest.current && place(Infinity));
    return () => cancelAnimationFrame(frame);
  }, [latest, followLatest]);
  // The page ends just above the reply bar, whatever it holds and however large the text is.
  const watch = useRef<ResizeObserver>();
  const bar = useCallback((el: HTMLElement | null) => {
    watch.current?.disconnect();
    const box = el?.closest<HTMLElement>(".ios-bar");
    if (!box || typeof ResizeObserver === "undefined") return;
    watch.current = new ResizeObserver(() => {
      const follow = followLatest.current;
      document.documentElement.style.setProperty("--room-bar", box.offsetHeight + "px");
      if (follow) place(Infinity);
    });
    watch.current.observe(box);
  }, [followLatest]);
  // Earlier messages go in above: what was being read stays where it is.
  const oldest = group?.messages[0]?.id;
  const below = useRef<number>();
  useLayoutEffect(() => {
    if (below.current !== undefined) place(end() - below.current);
    below.current = undefined;
  }, [oldest]);
  useEffect(() => {
    const look = () => {
      followLatest.current = end() - window.scrollY - window.innerHeight < 64;
    };
    window.addEventListener("scroll", look, { passive: true });
    return () => window.removeEventListener("scroll", look);
  }, [followLatest]);
  const ready = !v.busy && !!v.target && (v.reply !== "link" || !!v.link.trim());
  const send = () => {
    if (!ready) return;
    tick();
    putAway();
    v.send();
  };
  const label = (reply: GroupMessage["reply"]) => v.replies.find((r) => r.id === reply)?.label ?? "";

  return (
    <div className="ios-room">
      <NavBar
        title={<>{v.name}{group && <small className="room-count">{group.members.length}{group.members.length === 1 ? say(" 人", " member") : say(" 人", " members")}{group.muted ? say(" · 已静音", " · Muted") : ""}</small>}</>}
        back="/contacts" stacked pinned
      >
        {group && <>
          <Link className="bar-btn" to={"/new?group=" + v.id} aria-label={say("一起约时间", "Plan together")} onClick={tick}><Icon name="plus" size={22} /></Link>
          <button type="button" className="bar-btn" aria-label={say("成员与设置", "Members & settings")} onClick={() => { tick(); v.openSettings(); }}><Icon name="users" size={21} /></button>
        </>}
      </NavBar>
      <h1 className="sr-only">{v.name}</h1>
      {v.problem}
      {v.loading && <p role="status">{say("正在加载…", "Loading…")}</p>}
      {group && !count && (
        <section className="ios-blank">
          <span className="ms-symbol"><Icon name="calendar" size={26} /></span>
          <h2>{say("还没有投票", "No polls yet")}</h2>
          <p>{say("发起一个投票，大家会在这里回复。", "Start a poll and everyone replies here.")}</p>
          <Link className="btn btn-primary" to={"/new?group=" + v.id}>{say("一起约时间", "Plan together")}</Link>
        </section>
      )}
      {group && count > 0 && (
        <section ref={list} className="room-talk" onTouchMove={putAway} aria-label={say("小组对话", "Group conversation")}>
          {v.older && <button type="button" className="room-older" disabled={v.busy} onClick={() => { tick(); below.current = end() - window.scrollY; v.older!(); }}>{say("查看更早交流", "Earlier messages")}</button>}
          {talk(group.messages, v.uid, zone).map((turn) => (
            <div key={turn.key} className="room-turn">
              {turn.stamp && <p className="room-stamp">{turn.stamp}</p>}
              {turn.kind === "poll" ? (
                <article className="room-start" data-new={turn.key > opened.current || undefined}>
                  <p>{turn.own ? say("你发起了投票", "You started a poll") : turn.name + say(" 发起了投票", " started a poll")}</p>
                  <PollCard id={turn.poll.id} title={turn.poll.title} card={v.cards.find((c) => c.id === turn.poll.id)} zone={zone} />
                </article>
              ) : <Said turn={turn} since={opened.current} label={label} />}
            </div>
          ))}
        </section>
      )}
      {v.polls.length > 0 && (
        <BottomBar>
          <div className="room-compose" ref={bar}>
            {v.polls.length > 1 ? (
              <label className="room-target">
                <span>{say("回复", "Reply about")}</span>
                <select value={v.target} onChange={(e) => v.setTarget(e.target.value)}>
                  {v.polls.map(([value, title]) => <option key={value} value={value}>{title}</option>)}
                </select>
              </label>
            ) : <p className="room-target"><span>{say("回复", "Reply about")}</span> <b>{v.polls[0][1]}</b></p>}
            {v.reply === "link" && (
              <input type="url" inputMode="url" enterKeyHint="send" autoComplete="off" value={v.link} onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) send(); }} aria-label={say("会议链接", "Meeting link")} placeholder="https://meet.google.com/…" onChange={(e) => v.setLink(e.target.value)} />
            )}
            <div className="room-send">
              <div className="flow-chips" role="group" aria-label={say("选择回复", "Choose a reply")}>
                {v.replies.map((r) => (
                  <button type="button" key={r.id} aria-pressed={v.reply === r.id} onClick={() => { tick(); v.setReply(r.id); }}>{r.label}</button>
                ))}
              </div>
              <button type="button" className="room-go" aria-label={say("发送", "Send")} disabled={!ready} onClick={send}>
                <Icon name="arrowUp" size={22} />
              </button>
            </div>
          </div>
        </BottomBar>
      )}
      {v.dialogs}
    </div>
  );
}
