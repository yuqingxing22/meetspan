import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { DateTime } from "luxon";
import { Avatar } from "../components/Avatar";
import Dialog from "../components/Dialog";
import Icon from "../components/Icon";
import { getLang, t } from "../lib/i18n";
import { tap, tick } from "../lib/native";
import { say } from "../lib/social";
import { BottomBar, NavBar, Segments } from "./kit";

/** What the reply page hands over: its state and shared parts. */
export interface ReplyView {
  title: string;
  closed: boolean;
  host: string;
  hostId: string;
  dates: string;
  replies: number;
  deadline?: string;
  deadlinePassed: boolean;
  /** The organizer looking at their own invitation. */
  manage?: string;
  outcome: ReactNode;
  /** A final time has been chosen. */
  decided: boolean;
  name: string;
  city: string;
  email: string;
  nameField: ReactNode;
  zoneField: ReactNode;
  emailField: ReactNode;
  status: { text: string; tone: string };
  /** What still keeps the answer from being saved. */
  missing?: "name" | "email";
  retry?: () => void;
  saved: boolean;
  fillBox: ReactNode;
  /** "None of these times work", offered until a time is marked. */
  none: boolean;
  setNone?: (none: boolean) => void;
  mine: ReactNode;
  group: ReactNode;
  cards: ReactNode;
  toast: ReactNode;
}

const day = (iso: string) => DateTime.fromISO(iso).toFormat(getLang() === "zh" ? "M月d日" : "LLL d");

/** Answering an invitation in the app: who you are in one row, then the times. */
export default function ReplyFlow({ view: v }: { view: ReplyView }) {
  const navigate = useNavigate();
  const [tab, setTab] = useState<"mine" | "group">("mine");
  const [who, setWho] = useState(false);
  const form = useRef<HTMLDivElement>(null);
  const field = useRef<"name" | "email">();
  useEffect(() => {
    if (who && field.current) form.current?.querySelector<HTMLInputElement>(field.current === "email" ? "[type=email]" : "input")?.focus();
  }, [who]);
  function open(missing?: "name" | "email") {
    field.current = missing;
    setWho(true);
  }
  return (
    <div className="poll-app reply-app">
      <NavBar title={v.title} back="/" />
      <header className="poll-head">
        <p className="invited-by">
          <Avatar person={{ id: v.hostId, name: v.host || "?" }} />
          <span>{v.host ? t("{name} invited you", { name: v.host }) : t("Meeting invitation")}</span>
        </p>
        <h1 className="page-title">{v.title}</h1>
        <p className="page-sub">
          {v.dates}
          {v.deadline && !v.closed && <> · <span className={v.deadlinePassed ? "deadline passed" : "deadline"}>
            {v.deadlinePassed ? say("已于", "Was due ") + day(v.deadline) + say("截止", "") : day(v.deadline) + say("截止", " deadline")}
          </span></>}
        </p>
      </header>
      {v.manage && (
        <div className="ios-rows">
          <Link className="ios-line" to={v.manage}>
            <span className="ios-line-label">{say("这是客人看到的页面", "This is what guests see")}<small>{say("回到我的管理页", "Back to my poll")}</small></span>
            <Icon name="chevronRight" size={16} className="ios-line-chevron" />
          </Link>
        </div>
      )}
      {v.outcome}
      <div className="ios-rows">
        <button type="button" className="ios-line" onClick={() => open()}>
          <Icon name="user" size={20} className="ios-line-icon" />
          <span className="ios-line-label">
            {v.closed ? v.city : v.name || say("填写你的名字", "Add your name")}
            <small>{v.closed ? say("时间按这个时区显示", "Times are shown in this time zone") : [v.city + say("时间", " time"), v.email].filter(Boolean).join(" · ")}</small>
          </span>
          <Icon name="chevronRight" size={16} className="ios-line-chevron" />
        </button>
      </div>
      {!v.closed && (
        <Segments label={t("View")} value={tab} onChange={setTab} options={[
          { id: "mine", label: say("我的时间", "My times") },
          { id: "group", label: say("大家的时间", "Everyone") + (v.replies ? " " + v.replies : "") },
        ]} />
      )}
      {!v.closed && tab === "mine" ? <>
        {v.fillBox}
        {v.mine}
      </> : <>
        {v.group}
        {v.cards}
      </>}
      {!v.closed && (!v.decided || v.status.tone !== "idle") && (
        <BottomBar note={<>
          <span role="status" className={v.status.tone}>{v.status.tone === "idle" ? say("点选你有空的时间", "Tap the times that work for you") : v.status.text}</span>
          {v.setNone && <button type="button" aria-pressed={v.none} onClick={() => { tick(); v.setNone!(!v.none); }}>
            {v.none ? say("重新选择", "Choose times") : say("都不合适", "None work")}
          </button>}
        </>}>
          {v.retry ? (
            <button type="button" className="btn btn-primary" onClick={v.retry}>{t("Try again")}</button>
          ) : v.missing ? (
            <button type="button" className="btn btn-primary" onClick={() => open(v.missing)}>
              {v.missing === "name" ? say("填写名字并提交", "Add your name to send") : say("检查邮箱", "Check your email")}
            </button>
          ) : (
            <button type="button" className="btn btn-primary" disabled={!v.saved} onClick={() => { tap(); navigate("/", { replace: true }); }}>
              {say("完成", "Done")}
            </button>
          )}
        </BottomBar>
      )}
      {who && (
        <Dialog title={v.closed ? t("Times shown in") : say("你的信息", "About you")} onClose={() => setWho(false)}>
          <div ref={form} className="who-form">
            {!v.closed && v.nameField}
            {v.zoneField}
            {!v.closed && v.emailField}
          </div>
          <div className="btn-row modal-actions">
            <button type="button" className="btn btn-primary" onClick={() => setWho(false)}>{say("完成", "Done")}</button>
          </div>
        </Dialog>
      )}
      {v.toast}
    </div>
  );
}
