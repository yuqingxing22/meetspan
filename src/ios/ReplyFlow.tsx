import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { DateTime } from "luxon";
import { Avatar } from "../components/Avatar";
import Dialog from "../components/Dialog";
import Icon from "../components/Icon";
import { getLang, t } from "../lib/i18n";
import { tap, tick } from "../lib/native";
import { say } from "../lib/social";
import { BottomBar, NavBar, RowButton, Segments, useTapHint } from "./kit";
import { useAirDrop } from "./tapPhone";

/** What the reply page hands over: its state and shared parts. */
export interface ReplyView {
  /** The invitation itself, to pass on. */
  link: string;
  title: string;
  closed: boolean;
  host: string;
  hostId: string;
  dates: string;
  /** Repeats on weekdays, so the dates say more than the days to choose from do. */
  weekly: boolean;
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
  const hint = useTapHint();
  useAirDrop(v.link, v.title);
  const [tab, setTab] = useState<"mine" | "group">("mine");
  const [who, setWho] = useState(false);
  // Once a time is chosen, that is what people come for. Their answer waits behind a row.
  const [answer, setAnswer] = useState(false);
  const folded = v.decided && !answer;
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
        <h1 className="page-title">{v.title}</h1>
        {(v.weekly || v.closed) && !v.decided && <p className="page-sub">{v.dates}</p>}
        <p className="invited-by">
          <Avatar person={{ id: v.hostId, name: v.host || "?" }} />
          <span>
            {v.host ? t("{name} invited you", { name: v.host }) : t("Meeting invitation")}
            {v.deadline && !v.closed && !v.decided && <> · <span className={v.deadlinePassed ? "deadline passed" : "deadline"}>
              {v.deadlinePassed ? say("已于", "Was due ") + day(v.deadline) + say("截止", "") : day(v.deadline) + say("截止", " deadline")}
            </span></>}
          </span>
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
      {folded ? (
        <div className="ios-rows">
          <RowButton icon="calendar" label={v.closed ? say("大家的时间", "Everyone’s times") : say("我填的时间", "My answer")} value={v.closed ? undefined : say("查看或修改", "View or change")} onClick={() => { tick(); setAnswer(true); }} />
          <RowButton icon="globe" label={say("时区", "Time zone")} value={v.city} onClick={() => open()} />
        </div>
      ) : <>
      <button type="button" className="who-line" onClick={() => open()} aria-haspopup="dialog">
        <Icon name={v.closed ? "globe" : "user"} size={17} />
        <span>{[!v.closed && (v.name || say("填写你的名字", "Add your name")), v.city + say("时间", " time")].filter(Boolean).join(" · ")}</span>
        <Icon name="chevronDown" size={15} />
      </button>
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
      </>}
      {!v.closed && !folded && (!v.decided || v.status.tone !== "idle") && (
        <BottomBar note={<>
          <span role="status" className={v.status.tone}>{v.status.tone === "idle" ? hint : v.status.text}</span>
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
