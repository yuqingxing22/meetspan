import { useEffect, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { DateTime } from "luxon";
import { Avatar } from "../components/Avatar";
import Confetti from "../components/Confetti";
import Dialog from "../components/Dialog";
import Icon from "../components/Icon";
import Menu from "../components/Menu";
import { getLang, t } from "../lib/i18n";
import { inviteLink, tick } from "../lib/native";
import { meetingService } from "../lib/meetingLink";
import type { Session } from "../lib/overlap";
import { localRange, tzInfo } from "../lib/slots";
import { say } from "../lib/social";
import waitArt from "../assets/illustrations/wait-in-line.svg";
import { BottomBar, Group, NavBar, RowButton, Segments, useTapHint } from "./kit";
import { useAirDrop } from "./tapPhone";

/** What the organizer page hands over: its state, actions and shared parts. */
export interface PollView {
  id: string;
  title: string;
  open: boolean;
  mine: boolean;
  canEdit: boolean;
  view: "times" | "dashboard";
  go: (view: "times" | "dashboard") => void;
  dates: string;
  hours: string;
  zone: string;
  deadline?: string;
  deadlinePassed: boolean;
  replies: number;
  others: number;
  copyInvite: () => void;
  copied: boolean;
  share: () => void;
  remind: () => void;
  showQR: () => void;
  edit: () => void;
  toggleOpen: () => void;
  remove?: () => void;
  hasTimes: boolean;
  saveLabel: string;
  timesSaved: boolean;
  notices: ReactNode;
  /** Shown while the organizer's own times could not be saved. */
  saveError: ReactNode;
  fillBox: ReactNode;
  myBoard: ReactNode;
  everyone: ReactNode;
  people: {
    id: string;
    name: string;
    tz: string;
    required: boolean;
    /** Answered that no time works. */
    none: boolean;
    /** Whether they can make the confirmed time. */
    attends?: "yes" | "maybe" | "no";
  }[];
  /** Expected names that haven't answered. */
  waitingOn: string[];
  toggleRequired?: (id: string) => void;
  requiredBusy: boolean;
  duration: number;
  setDuration: (min: number) => void;
  durations: { min: number; label: string }[];
  meetingDetails: ReactNode;
  suggestions: ReactNode;
  allTimes: ReactNode;
  locked?: {
    sessions: Session[];
    tz: string;
    weekly: boolean;
    /** For a weekly meeting: when it is next, and for how long it runs. */
    note: string;
    band: ReactNode;
    link?: string;
    fresh: boolean;
    notify: () => void;
    addToCalendar: () => void;
  };
  dialogs: ReactNode;
}

type Tab = "best" | "grid" | "people";

const day = (iso: string) => DateTime.fromISO(iso).toFormat(getLang() === "zh" ? "M月d日" : "LLL d");

/** One poll in the app: what was decided first, then the times, then the people. */
export default function PollDetail({ view: v }: { view: PollView }) {
  return v.view === "times" ? <MyTimes v={v} /> : <Dashboard v={v} />;
}

function MyTimes({ v }: { v: PollView }) {
  const hint = useTapHint();
  return (
    <div className="poll-app times-app">
      <NavBar title={say("我的时间", "My times")} onBack={() => v.go("dashboard")} />
      <header className="poll-head">
        <h1 className="page-title">{say("我的时间", "My times")}</h1>
        <p className="page-sub">{v.title} · {v.zone}</p>
      </header>
      {v.saveError}
      {v.canEdit && v.fillBox}
      {v.myBoard}
      <BottomBar note={<span role="status" className={v.saveLabel && v.timesSaved ? "ok" : undefined}>{v.saveLabel || hint}</span>}>
        <button type="button" className="btn btn-primary" onClick={() => v.go("dashboard")}>{say("完成", "Done")}</button>
      </BottomBar>
      {v.dialogs}
    </div>
  );
}

function Dashboard({ v }: { v: PollView }) {
  // Opened from “Manage polls”: go back there, not home.
  const listed = useLocation().state?.listed === true;
  const navigate = useNavigate();
  const [tab, setTab] = useState<Tab>("best");
  const [way, setWay] = useState<"on" | "back">();
  function choose(next: Tab) {
    const order: Tab[] = ["best", "grid", "people"];
    setWay(order.indexOf(next) > order.indexOf(tab) ? "on" : "back");
    setTab(next);
  }
  const [details, setDetails] = useState(false);
  const waiting = v.replies === 0;
  // Once the time is set the choices step back, until someone asks for them again.
  const [changing, setChanging] = useState(false);
  const chosen = v.locked?.sessions.map((s) => s.startMs).join();
  useEffect(() => setChanging(false), [chosen]);
  const settled = !!v.locked && !changing;
  useAirDrop(v.open || v.locked ? inviteLink(v.id) : undefined, v.title);
  return (
    <div className="poll-app">
      <NavBar title={v.title} back="/" stacked={listed}>
        {v.open && (
          <button type="button" className="bar-btn" aria-label={t("Share invite link")} onClick={v.share}>
            <Icon name="share" size={20} />
          </button>
        )}
        <Menu items={[
          { label: say("我的时间", "My times"), icon: "calendar", onSelect: () => v.go("times"), hidden: !v.canEdit },
          { label: t("Copy invite link"), icon: "copy", onSelect: v.copyInvite, hidden: !v.open },
          { label: say("邀请二维码", "Invite QR code"), icon: "qr", onSelect: v.showQR, hidden: !v.open },
          { label: say("贴一贴传给对方", "Tap phones to share"), icon: "tap", onSelect: () => navigate("/tap?poll=" + v.id), hidden: !v.open && !v.locked },
          { label: say("提醒大家回复", "Remind everyone"), icon: "bell", onSelect: v.remind, hidden: !v.canEdit || waiting },
          { label: say("修改投票", "Edit poll"), icon: "settings", onSelect: v.edit, hidden: !v.mine },
          { label: say("照这个再建一个", "Use as a template"), icon: "repeat", onSelect: () => navigate("/new?from=" + v.id), hidden: !v.mine },
          { label: v.open ? t("Close poll") : t("Reopen poll"), icon: v.open ? "lock" : "unlock", onSelect: v.toggleOpen, hidden: !v.mine },
          { label: t("Delete poll"), icon: "trash", danger: true, onSelect: () => v.remove?.(), hidden: !v.mine || !v.remove },
        ]} />
      </NavBar>
      <div className="detail-main">
        <header className="poll-head">
          <h1 className="page-title">{v.title}</h1>
          {!v.locked && <p className="page-sub">{[v.dates, v.hours].filter(Boolean).join(" · ")}</p>}
          <p className="poll-facts">
            <span className={`status-pill ${v.locked ? "set" : v.open ? "ok" : "muted"}`}>
              <span className="dot" />{v.locked ? t("Time set") : v.open ? say("收集中", "Collecting") : t("Closed")}
            </span>
            {v.open && v.deadline && !v.locked && (
              <span className={v.deadlinePassed ? "deadline passed" : "deadline"}>
                {v.deadlinePassed ? say("已于", "Was due ") + day(v.deadline) + say("截止", "") : day(v.deadline) + say("截止", " deadline")}
              </span>
            )}
            <span>{v.zone}</span>
          </p>
        </header>
        {v.notices}
        {v.saveError}
        {v.locked && (
          <section className="poll-set">
            {v.locked.fresh && <Confetti />}
            <small>{say("已定时间", "Confirmed")}</small>
            {v.locked.sessions.map((s) => <strong key={s.startMs}>{localRange(s.startMs, s.endMs, v.locked!.tz, v.locked!.weekly)}</strong>)}
            {v.locked.note && <span>{v.locked.note}</span>}
            {v.locked.band}
            {v.locked.link && (
              <a className="btn" href={v.locked.link} target="_blank" rel="noopener noreferrer">
                <Icon name="video" size={18} /> {t("Join on {service}", { service: t(meetingService(v.locked.link)) })}
              </a>
            )}
            <div className="set-actions">
              <button type="button" className="btn" onClick={v.locked.notify}>
                <Icon name="mail" size={18} /> {say("通知大家", "Notify all")}
              </button>
              <button type="button" className="btn" onClick={v.locked.addToCalendar}>
                <Icon name="calendar" size={18} /> {say("添加到日历", "Add to calendar")}
              </button>
            </div>
          </section>
        )}
        {v.canEdit && (v.locked ? !v.locked.link : !v.hasTimes) && (
          <div className="ios-rows">
            {!v.locked && (
              <RowButton icon="calendar" label={say("我的时间", "My times")} value={say("去填写", "Add")} onClick={() => v.go("times")} />
            )}
            {v.locked && !v.locked.link && (
              <RowButton icon="video" label={say("会议链接", "Meeting link")} value={say("添加", "Add")} onClick={v.edit} />
            )}
          </div>
        )}
        {waiting && (
          <section className="poll-wait">
            <img src={waitArt} alt="" />
            <h2>{v.open ? say("等大家回复", "Waiting for replies") : say("没有收到回复", "No replies")}</h2>
            <p>{v.open
              ? say("把邀请链接发给大家，有人选好时间后，这里会给出推荐。", "Send the invite link. Suggested times appear here as people reply.")
              : say("重新开启后可以继续收集回复。", "Reopen the poll to collect replies.")}</p>
            {v.open && (
              <button type="button" className="btn btn-primary" onClick={v.share}>
                <Icon name="share" size={18} /> {say("分享邀请链接", "Share invite link")}
              </button>
            )}
            {v.open && (
              <div className="bar-pair">
                <button type="button" className="btn" onClick={v.copyInvite}>
                  <Icon name={v.copied ? "check" : "copy"} size={18} /> {v.copied ? say("已复制", "Copied") : say("复制链接", "Copy link")}
                </button>
                <button type="button" className="btn" onClick={v.showQR}><Icon name="qr" size={18} /> {say("二维码", "QR code")}</button>
              </div>
            )}
          </section>
        )}
      </div>
      {!waiting && (
        <div className="detail-more" data-way={way}>
          {settled ? <People v={v} /> : <>
          {v.locked && (
            <div className="detail-change">
              <h2>{v.mine ? say("更换时间", "Change the time") : say("大家的时间", "Everyone’s times")}</h2>
              <button type="button" onClick={() => { tick(); setChanging(false); }}>{say("收起", "Done")}</button>
            </div>
          )}
          <Segments<Tab> label={t("View")} value={tab} onChange={choose} options={[
            { id: "best", label: say("推荐", "Best") },
            { id: "grid", label: say("时间表", "Timetable") },
            { id: "people", label: say("成员 ", "People ") + v.replies },
          ]} />
          {tab === "best" && (
            <div className="poll-best">
              {v.open && v.others === 0 && !v.locked && (
                <p className="ios-footnote">{t("Only your times are in so far. Suggestions will appear as guests respond.")}</p>
              )}
              <label className="best-length">
                <span>{say("会议时长", "Meeting length")}</span>
                <select aria-label={say("会议时长", "Meeting length")} value={v.duration} onChange={(e) => v.setDuration(Number(e.target.value))}>
                  {v.durations.map((d) => <option key={d.min} value={d.min}>{t(d.label)}</option>)}
                </select>
              </label>
              {v.suggestions}
              {v.allTimes}
            </div>
          )}
          {tab === "grid" && <div className="poll-grid">{v.everyone}</div>}
          {tab === "people" && <People v={v} />}
          </>}
          {(v.mine || settled || (v.canEdit && v.hasTimes)) && (
            <div className="ios-rows detail-set">
              {v.canEdit && v.hasTimes && (
                <RowButton icon="calendar" label={say("我的时间", "My times")} value={say("已填写", "Added")} onClick={() => v.go("times")} />
              )}
              {settled && (
                <RowButton icon="clock" label={v.mine ? say("更换时间", "Change the time") : say("大家的时间", "Everyone’s times")} onClick={() => { tick(); setChanging(true); }} />
              )}
              {v.mine && <RowButton icon="settings" label={t("Meeting details")} value={say("名称、类型", "Name, type")} onClick={() => setDetails(true)} />}
            </div>
          )}
        </div>
      )}
      {details && (
        <Dialog title={t("Meeting details")} onClose={() => setDetails(false)}>
          {v.meetingDetails}
          <div className="btn-row modal-actions">
            <button type="button" className="btn btn-primary" onClick={() => setDetails(false)}>{say("完成", "Done")}</button>
          </div>
        </Dialog>
      )}
      {v.dialogs}
    </div>
  );
}

/** Who answered and who hasn't; once the time is set, who can make it. */
function People({ v }: { v: PollView }) {
  const at = v.locked?.sessions[0];
  const ways = { yes: say("能来", "Can make it"), maybe: say("勉强可以", "If needed"), no: say("来不了", "Can’t make it") };
  return (
    <div className="poll-people">
      <Group
        title={<>{say("已回复", "Replied")} · {v.people.length}</>}
        note={!v.locked && v.toggleRequired && say("推荐的时间一定包含“必须到”的人。", "Suggested times always include anyone marked “Must attend”.")}
      >
        {v.people.map((p) => {
          const where = [
            tzInfo(p.tz).city,
            at && p.tz !== v.locked!.tz && DateTime.fromMillis(at.startMs, { zone: p.tz }).toFormat("h:mm a ccc"),
            !v.locked && p.none && say("没有合适的时间", "No times work"),
          ].filter(Boolean).join(" · ");
          const text = <>
            <Avatar person={p} />
            <span className="ios-line-label">{p.name}<small>{where}</small></span>
          </>;
          return !v.locked && v.toggleRequired ? (
            <label className="ios-line" key={p.id}>
              {text}
              <select
                aria-label={t("Require {name} to attend", { name: p.name })}
                value={p.required ? "must" : "may"}
                disabled={v.requiredBusy}
                onChange={() => v.toggleRequired!(p.id)}
              >
                <option value="may">{say("可缺席", "Optional")}</option>
                <option value="must">{say("必须到", "Must attend")}</option>
              </select>
            </label>
          ) : (
            <div className="ios-line" key={p.id}>
              {text}
              {p.attends ? <span className="ios-line-value" data-attends={p.attends}>{ways[p.attends]}</span>
                : p.required && <span className="ios-line-value">{say("必须到", "Must attend")}</span>}
            </div>
          );
        })}
      </Group>
      {!v.locked && v.waitingOn.length > 0 && (
        <Group title={<>{say("还没回复", "No reply yet")} · {v.waitingOn.length}</>}>
          {v.waitingOn.map((name) => (
            <div className="ios-line" key={name}>
              <span className="avatar-blank"><Icon name="user" size={18} /></span>
              <span className="ios-line-label">{name}</span>
            </div>
          ))}
          {v.canEdit && <RowButton icon="bell" label={say("提醒大家回复", "Remind everyone")} chevron={false} onClick={v.remind} />}
        </Group>
      )}
    </div>
  );
}
