import { useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { DateTime } from "luxon";
import Confetti from "../components/Confetti";
import Dialog from "../components/Dialog";
import Icon from "../components/Icon";
import Menu from "../components/Menu";
import { getLang, t } from "../lib/i18n";
import { meetingService } from "../lib/meetingLink";
import type { Session } from "../lib/overlap";
import { localRange } from "../lib/slots";
import { say } from "../lib/social";
import waitArt from "../assets/illustrations/wait-in-line.svg";
import { BottomBar, NavBar, RowButton, Segments, useTapHint } from "./kit";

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
  people: ReactNode;
  duration: number;
  setDuration: (min: number) => void;
  durations: { min: number; label: string }[];
  meetingDetails: ReactNode;
  suggestions: ReactNode;
  allTimes: ReactNode;
  locked?: {
    sessions: Session[];
    tz: string;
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
  const [details, setDetails] = useState(false);
  const waiting = v.replies === 0;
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
          { label: say("提醒大家回复", "Remind everyone"), icon: "bell", onSelect: v.remind, hidden: !v.canEdit || waiting },
          { label: say("修改排期", "Edit poll"), icon: "settings", onSelect: v.edit, hidden: !v.mine },
          { label: say("照这个再建一个", "Use as a template"), icon: "repeat", onSelect: () => navigate("/new?from=" + v.id), hidden: !v.mine },
          { label: v.open ? t("Close poll") : t("Reopen poll"), icon: v.open ? "lock" : "unlock", onSelect: v.toggleOpen, hidden: !v.mine },
          { label: t("Delete poll"), icon: "trash", danger: true, onSelect: () => v.remove?.(), hidden: !v.mine || !v.remove },
        ]} />
      </NavBar>
      <div className="detail-main">
        <header className="poll-head">
          <h1 className="page-title">{v.title}</h1>
          <p className="page-sub">{[v.dates, v.hours].filter(Boolean).join(" · ")}</p>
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
            {v.locked.sessions.map((s) => <strong key={s.startMs}>{localRange(s.startMs, s.endMs, v.locked!.tz)}</strong>)}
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
                <Icon name="calendar" size={18} /> {say("加入日历", "Add to calendar")}
              </button>
            </div>
          </section>
        )}
        {v.canEdit && (!v.hasTimes || (v.locked && !v.locked.link)) && (
          <div className="ios-rows">
            {!v.hasTimes && (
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
          </section>
        )}
      </div>
      {!waiting && (
        <div className="detail-more">
          <Segments<Tab> label={t("View")} value={tab} onChange={setTab} options={[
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
          {tab === "people" && v.people}
          {(v.mine || (v.canEdit && v.hasTimes)) && (
            <div className="ios-rows detail-set">
              {v.canEdit && v.hasTimes && (
                <RowButton icon="calendar" label={say("我的时间", "My times")} value={say("已填写", "Added")} onClick={() => v.go("times")} />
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
