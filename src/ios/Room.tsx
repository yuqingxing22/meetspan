import { useEffect, type MutableRefObject, type ReactNode } from "react";
import { Link } from "react-router-dom";
import Icon from "../components/Icon";
import { tick } from "../lib/native";
import { say } from "../lib/social";
import type { GroupDetail, GroupReply } from "../lib/socialTypes";
import { BottomBar, NavBar } from "./kit";
import { place } from "./system";

/** What the group page hands over: its state and actions. */
export interface RoomView {
  id: string;
  name: string;
  group?: GroupDetail;
  /** The conversation, already laid out. */
  messages: ReactNode;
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

/** A group in the app: one conversation, with the fixed replies always at hand. */
export default function Room({ view: v }: { view: RoomView }) {
  const { group, followLatest } = v;
  const count = group?.messages.length ?? 0;
  useEffect(() => {
    if (!count) return;
    // The reply bar takes its place a frame later and lengthens the page.
    const frame = requestAnimationFrame(() => followLatest.current && place(Infinity));
    return () => cancelAnimationFrame(frame);
  }, [count, v.reply, followLatest]);
  useEffect(() => {
    const look = () => {
      followLatest.current = end() - window.scrollY - window.innerHeight < 64;
    };
    window.addEventListener("scroll", look, { passive: true });
    return () => window.removeEventListener("scroll", look);
  }, [followLatest]);

  return (
    <div className="ios-room">
      <NavBar title={v.name} back="/contacts" stacked pinned>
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
          <h2>{say("还没有排期", "No polls yet")}</h2>
          <p>{say("发起一场排期，大家会在这里回复。", "Start a poll and everyone replies here.")}</p>
          <Link className="btn btn-primary" to={"/new?group=" + v.id}>{say("一起约时间", "Plan together")}</Link>
        </section>
      )}
      {count > 0 && <section className="ms-stack ios-thread" aria-label={say("排期交流", "Group conversation")}>{v.messages}</section>}
      {v.polls.length > 0 && (
        <BottomBar>
          <div className="room-compose">
            {v.polls.length > 1 ? (
              <label className="room-target">
                <span>{say("回复", "Reply about")}</span>
                <select value={v.target} onChange={(e) => v.setTarget(e.target.value)}>
                  {v.polls.map(([value, title]) => <option key={value} value={value}>{title}</option>)}
                </select>
              </label>
            ) : <p className="room-target"><span>{say("回复", "Reply about")}</span> <b>{v.polls[0][1]}</b></p>}
            {v.reply === "link" && (
              <input type="url" inputMode="url" value={v.link} aria-label={say("会议链接", "Meeting link")} placeholder="https://meet.google.com/…" onChange={(e) => v.setLink(e.target.value)} />
            )}
            <div className="room-send">
              <div className="flow-chips" role="group" aria-label={say("选择回复", "Choose a reply")}>
                {v.replies.map((r) => (
                  <button type="button" key={r.id} aria-pressed={v.reply === r.id} onClick={() => { tick(); v.setReply(r.id); }}>{r.label}</button>
                ))}
              </div>
              <button type="button" className="room-go" aria-label={say("发送", "Send")} disabled={v.busy || !v.target || (v.reply === "link" && !v.link.trim())} onClick={() => { tick(); v.send(); }}>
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
