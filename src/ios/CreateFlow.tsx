import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { DateTime } from "luxon";
import { Avatar } from "../components/Avatar";
import Calendar from "../components/Calendar";
import ConnectionNotice from "../components/ConnectionNotice";
import DateField from "../components/DateField";
import Icon from "../components/Icon";
import MeetingLinkField from "../components/MeetingLinkField";
import RepeatEndField from "../components/RepeatEndField";
import SmartEntry from "../components/SmartEntry";
import TimezonePicker from "../components/TimezonePicker";
import TitleInput from "../components/TitleInput";
import { hourLabel, useHourOptions } from "../components/useHourOptions";
import { ask } from "../lib/ask";
import { getLang, t } from "../lib/i18n";
import { tap, tick } from "../lib/native";
import { usePrefs } from "../lib/prefs";
import { tzInfo } from "../lib/slots";
import type { RecognizedEntry } from "../lib/smartEntry";
import { say, useSocial } from "../lib/social";
import { durations } from "../lib/socialTypes";
import type { RepeatEnd } from "../lib/types";
import HourRange from "./HourRange";
import { BottomBar, NavBar, Segments } from "./kit";
import { turnDay } from "./days";
import { place } from "./system";

interface Hours { start: number; end: number }

/** What the create page hands over: its state, and the ways to change it. */
export interface CreateForm {
  title: string; setTitle: (v: string) => void;
  name: string; setName: (v: string) => void;
  tz: string; setTz: (v: string) => void;
  weekly: boolean; setWeekly: (v: boolean) => void;
  dates: string[]; setDates: (v: string[]) => void; pickDay: (iso: string) => void;
  calendarKey: string;
  weekdayLeft: boolean; quickPick: (kind: "week" | "next" | "seven" | "fortnight") => void;
  weekdays: number[]; toggleWeekday: (wd: number) => void;
  firstWeek: string; setFirstWeek: (v: string) => void;
  repeatEnd?: RepeatEnd; setRepeatEnd: (v: RepeatEnd | undefined) => void;
  firstDate?: string;
  start: number; end: number; setHours: (start: number, end: number) => void;
  presets: (Hours & { label: string })[]; recentHours: Hours[];
  deadline: string; setDeadline: (v: string) => void;
  link: string; setLink: (v: string) => void; onLinkValidity: (ok: boolean) => void;
  invited: boolean; setInvited: (v: boolean) => void;
  group: string; setGroup: (id: string) => void;
  people: string[]; setPeople: (ids: string[]) => void;
  minutes: number; setMinutes: (n: number) => void;
  fill: (entry: RecognizedEntry, window?: Hours) => void;
  /** Something was entered that would be lost by leaving. */
  edited: () => boolean;
  touch: () => void;
  hoursText: string; endError: string; dayCount: number;
  /** The account or connection is not ready. */
  failed: boolean;
  canCreate: boolean; busy: boolean; createLabel: string; notice?: string; problem?: string;
  create: () => void;
  toast: ReactNode;
}

const short = (iso: string) => DateTime.fromISO(iso).toFormat(getLang() === "zh" ? "M月d日" : "LLL d");

/** "Jan 4 – 8" for a run of days, else the first and how many more. */
function spanOf(dates: string[]): string {
  if (!dates.length) return "";
  const a = DateTime.fromISO(dates[0]), b = DateTime.fromISO(dates[dates.length - 1]);
  if (dates.length === 1) return short(dates[0]);
  return a.hasSame(b, "month")
    ? short(dates[0]) + " – " + b.toFormat(getLang() === "zh" ? "d日" : "d")
    : short(dates[0]) + " – " + short(dates[dates.length - 1]);
}

/** "Mondays" has no short form that works in both languages, so name the days. */
const weekdayName = (wd: number, format: string) => DateTime.fromISO("2024-01-01").plus({ days: wd - 1 }).toFormat(format);
const weekly = (days: number[]) => getLang() === "zh"
  ? "每周" + days.map((wd) => "一二三四五六日"[wd - 1]).join("、")
  : "Every " + days.map((wd) => weekdayName(wd, "ccc")).join(", ");

/**
 * New poll in the app: one question per screen, the answer button always at
 * the bottom. Days, then hours, then who and what.
 */
export default function CreateFlow({ form: f }: { form: CreateForm }) {
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const shown = useRef(0);
  const body = useRef<HTMLFieldSetElement>(null);
  const options = useHourOptions(true)!;
  useEffect(() => {
    if (shown.current === step) return;
    shown.current = step;
    place(0);
    heading.current?.focus({ preventScroll: true });
  }, [step]);

  // The next question comes in from the right, the one before from the left.
  function show(next: number) {
    if (body.current) turnDay(body.current, Math.sign(next - step), 0, window.scrollY);
    setStep(next);
  }
  async function leave() {
    if (step > 0) return show(step - 1);
    // An invitation draft is kept on the phone; a link poll is not.
    if (f.edited() && !f.invited && !(await ask({
      title: say("放弃这次排期？", "Discard this poll?"),
      body: say("已填的内容不会保留。", "What you’ve entered won’t be saved."),
      yes: say("放弃", "Discard"), no: say("继续编辑", "Keep editing"), danger: true,
    }))) return;
    navigate("/", { replace: true });
  }
  function next() {
    tap();
    show(step + 1);
  }
  const daysOk = f.dayCount > 0 && !f.endError;
  const chosen = f.weekly ? weekly(f.weekdays) : spanOf(f.dates);

  return (
    <div className="flow" data-step={step} data-private-poll={f.invited ? "yes" : "no"}>
      <NavBar title={say("新建排期", "New poll")} kind={step ? "back" : "close"} onBack={() => void leave()} step pinned>
        <SmartEntry zone={f.tz} apply={(entry, window) => {
          f.fill(entry, window);
          show(!entry.dates.length ? 0 : window ? 2 : 1);
        }} />
      </NavBar>
      <ol className="flow-steps" aria-label={say("第 {n} 步，共 3 步", "Step {n} of 3").replace("{n}", String(step + 1))}>
        {[0, 1, 2].map((n) => <li key={n} data-on={n <= step || undefined} />)}
      </ol>
      {f.failed && <ConnectionNotice draft />}
      <fieldset disabled={f.busy} className="flow-body" ref={body}
        onInputCapture={f.touch} onChangeCapture={f.touch}>
        {step === 0 && <Days f={f} heading={heading} />}
        {step === 1 && <>
          <h1 ref={heading} tabIndex={-1} className="page-title">{say("每天几点可以？", "Which hours work?")}</h1>
          <HourRange start={f.start} end={f.end} options={options} onChange={(a, b) => { f.touch(); f.setHours(a, b); }} />
          <div className="flow-chips" role="group" aria-label={say("常用时段", "Common hours")}>
            {[...f.presets, ...f.recentHours.map((h) => ({ ...h, label: "" }))].map((p) => (
              <button
                type="button"
                key={p.label + p.start + "-" + p.end}
                aria-pressed={p.start === f.start && p.end === f.end}
                onClick={() => { tick(); f.touch(); f.setHours(p.start, p.end); }}
              >
                {p.label || hourLabel(p.start, true) + " – " + hourLabel(p.end, true)}
              </button>
            ))}
          </div>
          <div className="ios-rows zone-row">
            <TimezonePicker id="poll-tz" value={f.tz} onChange={f.setTz} label={t("Your time zone")} />
          </div>
          <p className="ios-footnote">
            {say("对方会看到换算成当地时间的时段，每格 30 分钟。", "Guests see these hours in their own time zone, in 30-minute blocks.")}
          </p>
        </>}
        {step === 2 && <Details f={f} heading={heading} chosen={chosen} edit={show} />}
      </fieldset>
      <BottomBar note={
        f.notice || f.problem ? <span role="status" className="warn">{f.notice || f.problem}</span>
          : step === 0 && f.dayCount > 0 ? <>
            <span role="status">{f.weekly ? chosen : say("已选 ", "") + f.dayCount + say(" 天", f.dayCount === 1 ? " day" : " days") + " · " + chosen}</span>
            {!f.weekly && <button type="button" onClick={() => { tick(); f.setDates([]); }}>{t("Clear")}</button>}
          </> : undefined
      }>
        {step < 2 ? (
          <button type="button" className="btn btn-primary" disabled={step === 0 && !daysOk} onClick={next}>
            {step === 0 && !f.dayCount ? say("请选择日期", "Choose dates") : f.endError && step === 0 ? f.endError : say("继续", "Continue")}
          </button>
        ) : (
          <button type="button" className="btn btn-primary" disabled={!f.canCreate} aria-busy={f.busy} onClick={f.create}>
            {f.createLabel}
          </button>
        )}
      </BottomBar>
      {f.toast}
    </div>
  );
}

const DAYS = [1, 2, 3, 4, 5, 6, 7];

function Days({ f, heading }: { f: CreateForm; heading: React.RefObject<HTMLHeadingElement> }) {
  const { weekStart } = usePrefs();
  return (
    <>
      <h1 ref={heading} tabIndex={-1} className="page-title">
        {f.weekly ? say("每周哪几天可以？", "Which weekdays work?") : say("哪几天可以？", "Which days work?")}
      </h1>
      {!f.invited && (
        <Segments
          label={t("How to pick days")}
          value={f.weekly ? "weekly" : "dates"}
          onChange={(v) => { f.touch(); f.setWeekly(v === "weekly"); }}
          options={[{ id: "dates", label: t("Specific dates") }, { id: "weekly", label: t("Repeats weekly") }]}
        />
      )}
      {!f.weekly ? <>
        <div className="flow-chips" role="group" aria-label={t("Quick picks")}>
          {([
            ["week", say("本周内", "This week")],
            ["next", say("下周", "Next week")],
            ["fortnight", say("下两周", "Next 2 weeks")],
            ["seven", say("未来 7 天", "Next 7 days")],
          ] as const).filter(([k]) => k !== "week" || f.weekdayLeft).map(([kind, label]) => (
            <button type="button" key={kind} onClick={() => { f.touch(); f.quickPick(kind); }}>{label}</button>
          ))}
        </div>
        <div className="flow-calendar">
          <Calendar
            key={f.calendarKey}
            initialMonth={f.dates[0]}
            selectedDates={new Set(f.dates)}
            onDayClick={(iso) => { tick(); f.touch(); f.pickDay(iso); }}
            tz={f.tz}
          />
        </div>
      </> : <>
        <div className="flow-week" role="group" aria-label={say("星期", "Weekdays")}>
          {(weekStart === 1 ? DAYS : [7, ...DAYS.slice(0, 6)]).map((wd) => (
            <button type="button" key={wd} aria-pressed={f.weekdays.includes(wd)} aria-label={weekdayName(wd, "cccc")}
              onClick={() => { tick(); f.touch(); f.toggleWeekday(wd); }}>
              {getLang() === "zh" ? "一二三四五六日"[wd - 1] : weekdayName(wd, "ccccc")}
            </button>
          ))}
        </div>
        <div className="ios-rows flow-fields">
          <div className="field">
            <label className="field-label" htmlFor="first-week">{t("First week")}</label>
            <DateField id="first-week" value={f.firstWeek} onChange={f.setFirstWeek} tz={f.tz} placeholder={t("Starting this week")}
              format={(iso) => t("Week of {date}", { date: DateTime.fromISO(iso, { zone: f.tz }).startOf("week").toFormat("LLL d, yyyy") })} />
          </div>
          <RepeatEndField tz={f.tz} value={f.repeatEnd} onChange={f.setRepeatEnd} firstDate={f.firstDate} />
        </div>
      </>}
    </>
  );
}

function Details({ f, heading, chosen, edit }: {
  f: CreateForm;
  heading: React.RefObject<HTMLHeadingElement>;
  chosen: string;
  edit: (step: number) => void;
}) {
  const { data } = useSocial();
  return (
    <>
      <h1 ref={heading} tabIndex={-1} className="page-title">{say("最后，写上会议信息", "Last, the details")}</h1>
      <div className="flow-summary">
        <button type="button" onClick={() => edit(0)}><Icon name="calendar" size={18} /><span>{chosen}<small>{f.weekly ? t("Repeats weekly") : f.dayCount + say(" 天", f.dayCount === 1 ? " day" : " days")}</small></span></button>
        <button type="button" onClick={() => edit(1)}><Icon name="clock" size={18} /><span>{f.hoursText}<small>{tzInfo(f.tz).city}</small></span></button>
      </div>
      <section className="ios-section">
        <div className="ios-rows flow-inputs">
          <div className="flow-title">
            <label className="sr-only" htmlFor="poll-title">{t("Meeting name (optional)")}</label>
            <TitleInput id="poll-title" value={f.title} onChange={f.setTitle} placeholder={say("会议名称，例如：每周例会", "Meeting name, e.g. Weekly sync")} />
          </div>
          {!f.invited && (
            <label className="flow-row">
              <span>{say("你的名字", "Your name")}</span>
              <input type="text" value={f.name} placeholder={t("Optional")} autoComplete="nickname" onChange={(e) => f.setName(e.target.value)} />
            </label>
          )}
        </div>
      </section>
      {(f.invited || data?.me) && <Guests f={f} />}
      <section className="ios-section">
        <h2>{say("选填", "Optional")}</h2>
        <div className="ios-rows flow-fields">
          <div className="field">
            <label className="field-label" htmlFor="poll-deadline">{say("回复截止", "Respond by")}</label>
            <DateField id="poll-deadline" value={f.deadline} onChange={f.setDeadline} tz={f.tz} placeholder={say("不设截止", "No deadline")} />
          </div>
          <div className="field field-tall">
            <label className="field-label" htmlFor="poll-link">{say("会议链接", "Meeting link")}</label>
            <MeetingLinkField id="poll-link" value={f.link} onChange={f.setLink} onValidity={f.onLinkValidity} />
          </div>
        </div>
      </section>
    </>
  );
}

function Guests({ f }: { f: CreateForm }) {
  const { data, uid } = useSocial();
  const groups = data?.groups?.filter((g) => g.status === "active") ?? [];
  const group = groups.find((g) => g.id === f.group);
  const people = group
    ? group.members.filter((p) => p.id !== uid).map((p) => ({ id: p.id, name: p.name }))
    : (data?.contacts ?? []).map((c) => ({ id: c.id, name: c.alias || c.name }));
  const gone = !!data && f.people.some((id) => !people.some((p) => p.id === id));
  return (
    <section className="ios-section">
      <h2>{say("谁可以参加", "Who can join")}</h2>
      <div className="ios-rows">
        {([
          [false, "share", say("收到链接的人", "Anyone with the link"), say("不用注册，可以转发", "No account needed, can be forwarded")],
          [true, "lock", say("指定的好友或小组", "Friends or a group"), say("只有被邀请的账号能打开", "Only invited accounts can open it")],
        ] as const).map(([invited, icon, label, note]) => (
          <button type="button" className="ios-line flow-choice" key={icon} aria-pressed={f.invited === invited}
            onClick={() => { tick(); f.setInvited(invited); }}>
            <Icon name={icon} size={20} className="ios-line-icon" />
            <span className="ios-line-label">{label}<small>{note}</small></span>
            {f.invited === invited && <Icon name="check" size={20} className="ios-line-check" />}
          </button>
        ))}
      </div>
      {f.invited && <>
        {groups.length > 0 && (
          <div className="flow-chips" role="group" aria-label={say("从哪里选人", "Choose from")}>
            <button type="button" aria-pressed={!f.group} onClick={() => { tick(); f.setGroup(""); }}>{say("好友", "Friends")}</button>
            {groups.map((g) => (
              <button type="button" key={g.id} aria-pressed={f.group === g.id} onClick={() => { tick(); f.setGroup(g.id); }}>{g.name}</button>
            ))}
          </div>
        )}
        {people.length ? (
          <div className="flow-people" role="group" aria-label={say("选择邀请对象", "Choose people")}>
            {people.map((p) => {
              const on = f.people.includes(p.id);
              return (
                <button type="button" key={p.id} aria-pressed={on} disabled={!on && f.people.length >= 20}
                  onClick={() => { tick(); f.touch(); f.setPeople(on ? f.people.filter((id) => id !== p.id) : [...f.people, p.id]); }}>
                  <span className="flow-face"><Avatar person={p} />{on && <i><Icon name="check" size={13} strokeWidth={3} /></i>}</span>
                  <span>{p.name}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <Link className="btn" to={group ? "/contacts?group=" + group.id : "/contacts?tab=friends"}>
            {group ? say("先邀请好友加入小组", "Invite friends to the group") : say("先添加一位好友", "Add a friend first")}
          </Link>
        )}
        {gone && (
          <button type="button" className="btn" onClick={() => f.setPeople(f.people.filter((id) => people.some((p) => p.id === id)))}>
            {say("移除已失效的邀请对象", "Remove unavailable people")}
          </button>
        )}
        <h2>{say("会议时长", "Meeting length")}</h2>
        <Segments label={say("会议时长", "Meeting length")} value={String(f.minutes)} onChange={(v) => f.setMinutes(Number(v))}
          options={durations.map((n) => ({ id: String(n), label: n + say(" 分", " min") }))} />
      </>}
    </section>
  );
}
