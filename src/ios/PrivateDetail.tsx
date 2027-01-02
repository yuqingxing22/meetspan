import { useState, type ReactNode } from "react";
import { DateTime } from "luxon";
import { Avatar } from "../components/Avatar";
import Dialog from "../components/Dialog";
import Icon from "../components/Icon";
import { localTime, replyLabel } from "../components/Inbox";
import Menu from "../components/Menu";
import type { Question } from "../lib/ask";
import { t, uses24h } from "../lib/i18n";
import { meetingService } from "../lib/meetingLink";
import { tick } from "../lib/native";
import { tzInfo } from "../lib/slots";
import { say } from "../lib/social";
import type { Command, PrivateMeeting, Reply } from "../lib/socialTypes";
import { BottomBar, NavBar, RowButton } from "./kit";

/** What the private poll page hands over: its state and actions. */
export interface PrivateView {
  m: PrivateMeeting;
  zone: string;
  host: boolean;
  confirmed: boolean;
  cancelled: boolean;
  ended: boolean;
  /** No more answers, whatever the reason. */
  closed: boolean;
  days: [string, number[]][];
  counts: Map<number, number>;
  best: number;
  chosen: number[];
  saved: boolean;
  editing: boolean;
  setEditing: (v: boolean) => void;
  select: (time: number) => void;
  addTime: (local: string) => boolean;
  reopen: () => void;
  canReopen: boolean;
  reply: (r: Reply) => void;
  submit: (c: Command, notice?: string, question?: Question) => void;
  snooze: () => void;
  copyLink: () => void;
  share?: () => void;
  addToCalendar: () => void;
  busy: boolean;
  toast: ReactNode;
}

const clock = (ms: number, zone: string) => {
  const when = DateTime.fromMillis(ms, { zone });
  return when.toFormat(uses24h() ? "H:mm" : "h:mm a") + (when.getPossibleOffsets().length > 1 ? " " + when.toFormat("ZZ") : "");
};

/** An invite-only poll in the app, for the person who sent it and for guests. */
export default function PrivateDetail({ view: v }: { view: PrivateView }) {
  const { m } = v;
  const [person, setPerson] = useState<string>();
  const [other, setOther] = useState(false);
  const [extra, setExtra] = useState("");
  const guest = m.members.find((p) => p.id === person);
  const choosing = !v.host && !v.closed;
  const id = m.id, revision = m.revision;
  const closePerson = () => setPerson(undefined);

  if (v.editing) return (
    <div className="poll-app">
      <NavBar title={say("调整时段", "Change times")} onBack={() => v.setEditing(false)} pinned />
      <p className="page-sub">{say("点一下移除时段。重新征集会清除上一轮选择和截止日期。", "Tap a time to remove it. Reopening clears earlier answers and the deadline.")}</p>
      <div className="ios-rows private-add">
        <input aria-label={say("增加时段", "Add a time")} type="datetime-local" step={900} value={extra} onChange={(e) => setExtra(e.target.value)} />
        <button type="button" className="btn" disabled={!extra} onClick={() => v.addTime(extra) && setExtra("")}>
          <Icon name="plus" size={18} /> {say("增加", "Add")}
        </button>
      </div>
      <Times v={v} remove />
      <BottomBar>
        <button type="button" className="btn btn-primary" disabled={!v.canReopen || v.busy} onClick={v.reopen}>{say("重新征集", "Ask again")}</button>
      </BottomBar>
      {v.toast}
    </div>
  );

  return (
    <div className="poll-app">
      <NavBar title={m.title} back="/" stacked>
        {v.host && !v.ended && v.share && (
          <button type="button" className="bar-btn" aria-label={say("分享", "Share")} onClick={v.share}><Icon name="share" size={20} /></button>
        )}
        <Menu items={[
          { label: say("复制私密链接", "Copy private link"), icon: "copy", onSelect: v.copyLink, hidden: !v.host || v.ended },
          { label: say("调整时段", "Change times"), icon: "clock", onSelect: () => v.setEditing(true), hidden: !v.host || v.ended },
          { label: say("取消排期", "Cancel poll"), icon: "x", danger: true, hidden: !v.host || v.ended, onSelect: () => v.submit({ op: "cancel", id, revision }, say("已取消", "Cancelled"), {
            title: say("取消这场排期？", "Cancel this poll?"), body: say("受邀人会收到通知。", "Guests will be notified."),
            yes: say("取消排期", "Cancel poll"), no: say("返回", "Go back"), danger: true,
          }) },
          { label: say("删除排期", "Delete poll"), icon: "trash", danger: true, hidden: !v.host || !v.cancelled, onSelect: () => v.submit({ op: "delete", id, revision }, "", {
            title: say("删除这场排期？", "Delete this poll?"), body: say("所有人都将看不到它，无法恢复。", "It will be gone for everyone. This can’t be undone."),
            yes: say("删除", "Delete"), danger: true,
          }) },
          { label: say("1 小时后提醒我", "Remind me in an hour"), icon: "bell", hidden: !choosing, onSelect: v.snooze },
          { label: say("举报发起人", "Report organizer"), icon: "flag", hidden: v.host, onSelect: () => v.submit({ op: "report", peer: m.owner }, say("举报已提交", "Report submitted"), {
            title: say("举报发起人？", "Report this organizer?"), body: say("我们会人工审核这个账号。", "We’ll review this account."), yes: say("举报", "Report"),
          }) },
          { label: say("屏蔽发起人", "Block organizer"), icon: "ban", danger: true, hidden: v.host, onSelect: () => v.submit({ op: "block", peer: m.owner }, "", {
            title: say("屏蔽发起人？", "Block this organizer?"), body: say("双方互发的邀请都会移除。", "Invitations between you will be removed."), yes: say("屏蔽", "Block"), danger: true,
          }) },
        ]} />
      </NavBar>
      <header className="poll-head">
        <h1 className="page-title">{m.title}</h1>
        <p className="invited-by">
          <Avatar person={{ id: m.owner, name: m.host }} />
          <span>{[
            v.host ? say("我发起的", "You’re the organizer") : t("{name} invited you", { name: m.host }),
            m.minutes + say(" 分钟", " min"),
          ].join(" · ")}</span>
        </p>
        <p className="poll-facts">
          <span className={`status-pill ${v.cancelled ? "muted" : v.confirmed ? "set" : v.closed ? "muted" : "ok"}`}>
            <span className="dot" />
            {v.cancelled ? say("已取消", "Cancelled") : v.confirmed ? t("Time set") : v.closed ? say("已截止", "Closed") : say("收集中", "Collecting")}
          </span>
          {m.deadline > 0 && m.state === "open" && <span className="deadline">{localTime(m.deadline)}{say(" 截止", " deadline")}</span>}
          {!v.host && m.status !== "waiting" && <span>{replyLabel(m.status)}</span>}
        </p>
      </header>

      {v.confirmed && (
        <section className="poll-set">
          <small>{say("已定时间", "Confirmed")}</small>
          <strong>{localTime(m.start, v.zone)} – {clock(m.start + m.minutes * 60000, v.zone)}</strong>
          {m.status !== "declined" && <>
            {m.link && (
              <a className="btn" target="_blank" rel="noopener noreferrer" href={m.link}>
                <Icon name="video" size={18} /> {t("Join on {service}", { service: t(meetingService(m.link)) })}
              </a>
            )}
            <button type="button" className="btn" onClick={v.addToCalendar}><Icon name="calendar" size={18} /> {say("加入日历", "Add to calendar")}</button>
          </>}
        </section>
      )}

      {!v.ended && !v.confirmed && (choosing || v.host) && <>
        <h2 className="private-ask">{v.host ? say("点一个时间来确认", "Tap a time to confirm it") : say("哪些时间你可以？", "Which times work for you?")}<small>{tzInfo(v.zone).city}{say("时间", " time")}</small></h2>
        {v.host ? v.days.map(([date, times]) => (
          <section className="ios-section" key={date}>
            <h2>{date}</h2>
            <div className="ios-rows">
              {times.map((time) => {
                const n = v.counts.get(time) ?? 0;
                const top = v.best > 0 && n === v.best;
                return (
                  <button type="button" className="ios-line" key={time} disabled={v.busy} onClick={() => v.select(time)}>
                    <span className="ios-line-label private-time">{clock(time, v.zone)}{top && <b className="poll-badge" data-tone="set">{say("人最多", "Most free")}</b>}</span>
                    <span className="ios-line-value">{n}/{m.total}{say(" 人可以", " can")}</span>
                    <Icon name="chevronRight" size={16} className="ios-line-chevron" />
                  </button>
                );
              })}
            </div>
          </section>
        )) : <Times v={v} />}
      </>}

      {v.host && (
        <section className="ios-section">
          <h2>{say("受邀人", "Guests")} · {m.total}</h2>
          <div className="ios-rows">
            {m.members.map((p) => (
              <button type="button" className="ios-line" key={p.id} disabled={v.ended} onClick={() => { tick(); setPerson(p.id); }}>
                <Avatar person={p} />
                <span className="ios-line-label">{p.name}{p.zone && <small>{tzInfo(p.zone).city} · {localTime(m.start || m.first, p.zone)}</small>}</span>
                <span className="ios-line-value">{replyLabel(p.status)}</span>
                {!v.ended && <Icon name="chevronRight" size={16} className="ios-line-chevron" />}
              </button>
            ))}
          </div>
        </section>
      )}

      {choosing && (
        <BottomBar note={<>
          <span role="status">{v.chosen.length ? say("已选 ", "") + v.chosen.length + say(" 个时间", v.chosen.length === 1 ? " time" : " times") + (v.saved ? say("，还没提交", " not sent yet") : "") : say("可以多选", "Choose as many as you like")}</span>
          <button type="button" onClick={() => { tick(); setOther(true); }}>{say("都不行？", "None work?")}</button>
        </>}>
          <button type="button" className="btn btn-primary" disabled={!v.chosen.length || v.busy} onClick={() => v.reply("available")}>{say("提交选择", "Send my times")}</button>
        </BottomBar>
      )}
      {v.confirmed && !v.host && !v.ended && m.status !== "ack" && m.status !== "declined" && (
        <BottomBar>
          <button type="button" className="btn btn-primary" disabled={v.busy} onClick={() => v.reply("ack")}>{say("收到，我会参加", "Got it, I’ll be there")}</button>
        </BottomBar>
      )}

      {other && (
        <Dialog title={say("告诉发起人", "Tell the organizer")} onClose={() => setOther(false)}>
          <div className="ios-rows sheet-rows">
            {([["none", "x"], ["more", "calendar"], ["declined", "leave"]] as const).map(([r, icon]) => (
              <RowButton key={r} icon={icon} label={replyLabel(r)} chevron={false} onClick={() => { setOther(false); v.reply(r); }} />
            ))}
          </div>
        </Dialog>
      )}
      {guest && (
        <Dialog title={guest.name} onClose={closePerson}>
          <div className="ios-rows sheet-rows">
            {guest.status === "waiting" && !v.closed && (
              <RowButton icon="bell" label={say("提醒回复", "Send a reminder")} chevron={false} onClick={() => {
                closePerson();
                v.submit({ op: "remind", id, revision, peer: guest.id }, say("已提醒", "Reminder sent"));
              }} />
            )}
            <RowButton icon="userMinus" label={say("撤销邀请", "Withdraw invitation")} danger chevron={false} onClick={() => {
              closePerson();
              v.submit({ op: "revoke", id, revision, peer: guest.id }, say("已撤销", "Withdrawn"), {
                title: say("撤销对 ", "Withdraw ") + guest.name + say(" 的邀请？", "’s invitation?"), body: say("对方将无法再打开这场排期。", "They won’t be able to open this poll."),
                yes: say("撤销", "Withdraw"), danger: true,
              });
            }} />
          </div>
        </Dialog>
      )}
      {v.toast}
    </div>
  );
}

function Times({ v, remove }: { v: PrivateView; remove?: boolean }) {
  return (
    <>
      {v.days.map(([date, times]) => (
        <section className="private-day" key={date}>
          <h3>{date}</h3>
          <div>
            {times.map((time) => {
              const on = !remove && v.chosen.includes(time);
              return (
                <button type="button" key={time} aria-pressed={remove ? undefined : on} onClick={() => { tick(); v.select(time); }}
                  aria-label={remove ? say("移除 ", "Remove ") + clock(time, v.zone) : undefined}>
                  {clock(time, v.zone)}
                  {remove && <Icon name="x" size={15} />}
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </>
  );
}
