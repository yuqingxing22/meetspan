import { creationNotice } from "../lib/creationNotice";
import { useSocial,say,reason } from "../lib/social";
import { Recipients, readDraft, saveDraft } from "../components/Recipients";
import ConnectionNotice from "../components/ConnectionNotice";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { DateTime } from "luxon";
import TimezonePicker from "../components/TimezonePicker";
import Calendar, { todayIn } from "../components/Calendar";
import DateField from "../components/DateField";
import RepeatEndField from "../components/RepeatEndField";
import { repeatEndError, repeatEndLabel } from "../lib/repeat";
import Icon from "../components/Icon";
import Instruction from "../components/Instruction";
import InviteQR from "../components/InviteQR";
import TitleInput from "../components/TitleInput";
import MeetingLinkField from "../components/MeetingLinkField";
import {
  buildSlots,
  detectTz,
  enumerateDateRange,
  nextDatesForWeekdays,
  tzInfo,
} from "../lib/slots";
import { hashToken, newAdminToken, newPollId } from "../lib/ids";
import { addMyPoll, loadMyName, saveAdminToken, saveMyName } from "../lib/adminStore";
import { rememberTitle } from "../lib/titleHistory";
import { currentUid, isFirebaseConfigured, signInWithGoogle } from "../firebase";
import { useAuthState } from "../lib/useAuthState";
import { googleFirstName, useUser } from "../lib/useUser";
import { copyText, useToast } from "../lib/useToast";
import { emailOrganizerLink, mailerEnabled } from "../lib/mailer";
import type { Granularity, PollMeta, RepeatEnd } from "../lib/types";
import SmartEntry from "../components/SmartEntry";
import Confetti from "../components/Confetti";
import { canShare, isLocalPreview, inviteLink, organizerLink as buildOrganizerLink, isNative, shareLink, success, tap } from "../lib/native";
import { hourLabel, useHourOptions } from "../components/useHourOptions";
import { getLang, t } from "../lib/i18n";
import { rememberCustomHours, setPrefs, usePrefs } from "../lib/prefs";
import { ask } from "../lib/ask";
import { nativeUI } from "../lib/nativeUI";
import type { RecognizedEntry } from "../lib/smartEntry";

type PickMode = "dates" | "weekly";

const WEEKDAYS = [
  { wd: 1, label: "Mon" },
  { wd: 2, label: "Tue" },
  { wd: 3, label: "Wed" },
  { wd: 4, label: "Thu" },
  { wd: 5, label: "Fri" },
  { wd: 6, label: "Sat" },
  { wd: 7, label: "Sun" },
];

const PRESETS = [
  { id: "work", label: "Work hours", start: 9, end: 17 },
  { id: "morning", label: "Mornings", start: 7, end: 12 },
  { id: "afternoon", label: "Afternoons", start: 12, end: 18 },
  { id: "evening", label: "Evenings", start: 18, end: 22 },
] as const;

// Availability is painted in fixed 30-minute blocks — it only captures "when
// are you free". The meeting duration is a separate input the organizer enters
// later, and is only applied when computing overlaps for the summary.
const GRANULARITY_MIN: Granularity = 30;

function fmtDate(iso: string) {
  return DateTime.fromISO(iso).toFormat("ccc, LLL d");
}

export default function Create() {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const { show, node } = useToast();
  const auth = useAuthState();
  const uid = auth !== "loading" && auth !== "error" ? auth : null;

  const [title, setTitle] = useState("");
  const [deadline, setDeadline] = useState("");
  const [organizerName, setOrganizerName] = useState(loadMyName);
  const prefs = usePrefs();
  // The zone picked last (here or on this account), else this device's.
  const [tz, setTzState] = useState(() => prefs.tz || detectTz());
  const tzTouched = useRef(false);
  const [pickMode, setPickMode] = useState<PickMode>("dates");
  const [dates, setDates] = useState<string[]>([]);
  const [calendarRevision, setCalendarRevision] = useState(0);
  const [lastPick, setLastPick] = useState<string | null>(null);
  const [weekdays, setWeekdays] = useState<number[]>([1, 3, 5]);
  // "" = the next occurrence of each weekday from today; otherwise any day in
  // the week the meeting starts.
  const [firstWeek, setFirstWeek] = useState("");
  const [repeatEnd, setRepeatEnd] = useState<RepeatEnd | undefined>(undefined);
  const [preset, setPreset] = useState<string>("work");
  const [startHour, setStartHour] = useState(9);
  const [endHour, setEndHour] = useState(17);
  // Starts as the usual link from Settings; can be changed or emptied for this poll.
  const [meetingLink, setMeetingLink] = useState(prefs.meetingLink);
  const linkTouched = useRef(false);
  const [detailsOpen, setDetailsOpen] = useState(Boolean(prefs.meetingLink));
  const [linkOk, setLinkOk] = useState(true);
  const [busy, setBusy] = useState(false);
  const [slow, setSlow] = useState(false);
  const [createFailed, setCreateFailed] = useState(false);
  const [offline, setOffline] = useState(() => typeof navigator !== "undefined" && navigator.onLine === false);
  useEffect(() => {
    const update = () => setOffline(navigator.onLine === false);
    window.addEventListener("offline", update);
    window.addEventListener("online", update);
    update();
    return () => {
      window.removeEventListener("offline", update);
      window.removeEventListener("online", update);
    };
  }, []);
  useEffect(() => {
    if (!busy) return;
    const timer = window.setTimeout(() => setSlow(true), 5000);
    return () => window.clearTimeout(timer);
  }, [busy]);
  const [copied, setCopied] = useState<"" | "invite" | "organizer">("");
  const user = useUser();
  const social=useSocial();
  const to=params.get("to");
  const [groupId, setGroupId] = useState(params.get("group") || "");
  const selectedGroup = social.data?.groups?.find(g => g.id === groupId && g.status === "active");
  const groupInitialized = useRef("");
  const [privatePoll,setPrivate]=useState(!!to || !!groupId);
  const [recipients,setRecipients]=useState<string[]>(to?[to]:[]);
  const [duration,setDuration]=useState<number>();
  const minutes=duration??social.data?.me?.duration??60;
  const [draftError,setDraftError]=useState("");
  const nonce=useRef(newAdminToken());
  const [restored,setRestored]=useState("");
  const sent=useRef(false);
  const ready=!!social.data?.me && social.uid===uid && recipients.length>0 &&
    recipients.every(id=>groupId ? selectedGroup?.members.some(c=>c.id===id && c.id!==uid) : social.data?.contacts.some(c=>c.id===id));
  useEffect(() => {
    if (!selectedGroup || !uid || groupInitialized.current === groupId || edited.current) return;
    groupInitialized.current = groupId;
    setRecipients(selectedGroup.members.filter(p => p.id !== uid).map(p => p.id));
  }, [selectedGroup, uid, groupId]);
  useEffect(()=>{
    if(!uid || uid!==social.uid || restored===uid || params.get("from") || params.get("tour")) return;
    const old=readDraft(uid);
    const replaceGroup = !!groupId && old?.group !== groupId;
    const sameRecipient=old?.recipients.length===1 && old.recipients[0]===to;
    let live = true;
    void (async () => {
      const replace = !!old && !edited.current && (replaceGroup || (!!to && !sameRecipient)) && await ask({
        title: say("用新邀请替换未发送的草稿？", "Replace your unsent draft?"),
        body: say("上次有一份邀请还没发送。", "You have an invitation you haven’t sent yet."),
        yes: say("替换", "Replace"), no: say("恢复原草稿", "Restore draft"),
      });
      if (!live) return;
      if (old && !replace && !edited.current) {
        groupInitialized.current = old.group || "";
        setGroupId(old.group || "");setPrivate(true);setTitle(old.title);setDates(old.dates);setRecipients(old.recipients);
        setDuration(old.minutes);setStartHour(old.startHour);setEndHour(old.endHour);setPreset("custom");
        setDeadline(old.deadline);setMeetingLink(old.meetingLink);setDetailsOpen(!!(old.meetingLink||old.deadline));
        linkTouched.current=true;tzTouched.current=true;setTzState(old.tz);nonce.current=old.key;
        show(say("已恢复未发送的邀请草稿","Restored unsent invitation"));
      }
      setRestored(uid);
    })();
    return () => { live = false; };
    // A group picked on this page is not a new invitation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[uid,social.uid,restored,to,params,show]);
  useEffect(()=>{
    if(privatePoll && uid && uid===restored && !sent.current && !busy && !params.get("tour")) {
      if(!saveDraft(uid,{group:groupId || undefined,key:nonce.current,title,dates,tz,startHour,endHour,deadline,minutes,recipients,meetingLink}))
        setDraftError(say("设备空间不足，草稿仅保留在当前页面。","Storage unavailable. Keep this screen open."));
    }
  },[uid,restored,privatePoll,title,dates,tz,startHour,endHour,deadline,minutes,recipients,meetingLink,groupId,busy,params]);
  const [mailState, setMailState] = useState<"idle" | "sending" | "failed" | { to: string }>("idle");
  const [shareOpen, setShareOpen] = useState(false);
  // No name set yet: the one saved on the account (it can arrive a moment
  // later), else the Google first name.
  const googleName = googleFirstName(user);
  useEffect(() => {
    const fallback = prefs.name || googleName;
    if (fallback) setOrganizerName((n) => n || fallback);
  }, [googleName, prefs.name]);

  // Settings synced from the account can arrive after the page opened.
  useEffect(() => {
    if (linkTouched.current) return;
    setMeetingLink(prefs.meetingLink);
    if (prefs.meetingLink) setDetailsOpen(true);
  }, [prefs.meetingLink]);

  useEffect(() => {
    if (!tzTouched.current && prefs.tz && prefs.tz !== tz) changeTz(prefs.tz);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefs.tz]);

  function setTz(next: string) {
    tzTouched.current = true;
    setPrefs({ tz: next });
    changeTz(next);
  }

  function changeTz(next: string) {
    setTzState(next);
    // A day can already be over in the new zone (it's tomorrow in Shanghai
    // while it's still today in Los Angeles): drop it rather than create a
    // poll with times in the past.
    const today = todayIn(next).toISODate()!;
    const past = dates.filter((d) => d < today);
    if (past.length) {
      setDates((d) => d.filter((x) => x >= today));
      show(
        t(past.length === 1 ? "Removed 1 day that's already over in {city}" : "Removed {n} days that are already over in {city}", {
          n: past.length,
          city: tzInfo(next).city,
        })
      );
    }
    if (lastPick && lastPick < today) setLastPick(null);
    if (deadline && deadline < today) setDeadline("");
  }

  const [created, setCreated] = useState<{
    pollId: string;
    token: string;
    title: string;
    dayCount: number;
    pickMode: PickMode;
    startHour: number;
    endHour: number;
  } | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const wasCreated = useRef(false);
  useEffect(() => {
    if (wasCreated.current === Boolean(created)) return;
    wasCreated.current = Boolean(created);
    heading.current?.focus({ preventScroll: true });
  }, [created]);

  // "Use as a template": start from an earlier poll's name, timezone, hours
  // and weekdays. Its dates are over, so those are picked again.
  const from = params.get("from");
  const edited = useRef(false);
  useEffect(() => {
    if (!from || !uid) return;
    let cancelled = false;
    import("../lib/poll").then(({ getPoll }) => cancelled ? null : getPoll(from))
      .then((old) => {
        if (cancelled || currentUid() !== uid) return;
        if (edited.current) {
          show(t("You started editing before the template loaded. We kept your changes."));
          return;
        }
        if (!old) { show(t("This poll is unavailable. You can start a new one below.")); return; }
        setTitle(old.title);
        changeTz(old.organizerTz);
        tzTouched.current = true;
        setStartHour(old.dailyWindow.startHour);
        setEndHour(old.dailyWindow.endHour);
        const p = PRESETS.find((x) => x.start === old.dailyWindow.startHour && x.end === old.dailyWindow.endHour);
        setPreset(p ? p.id : "custom");
        if (old.meetingLink && !linkTouched.current) {
          linkTouched.current = true;
          setMeetingLink(old.meetingLink);
          setDetailsOpen(true);
        }
        if (old.dateMode === "weekly") {
          setPickMode("weekly");
          if (old.weekdays.length) setWeekdays(old.weekdays);
          setRepeatEnd(old.repeatEnd && "count" in old.repeatEnd ? old.repeatEnd : undefined);
        }
        show(
          old.dateMode === "weekly"
            ? t("Copied the settings from “{title}”.", { title: old.title || t("Untitled poll") })
            : t("Copied the settings from “{title}”. Now pick the new days.", { title: old.title || t("Untitled poll") })
        );
      })
      .catch(() => {
        if (!cancelled && !edited.current) show(t("This poll is unavailable. You can start a new one below."));
      });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, uid]);

  /** One-tap day ranges, counted from today in the organizer's timezone. */
  function quickPick(kind: "week" | "next" | "seven" | "fortnight") {
    const today = todayIn(tz).startOf("day");
    const mondayNext = today.startOf("week").plus({ weeks: 1 });
    let days: DateTime[] = [];
    if (kind === "seven") days = Array.from({ length: 7 }, (_, i) => today.plus({ days: i }));
    else if (kind === "week") {
      // What's left of this week's working days; on a weekend, none.
      for (let d = today; d.weekday <= 5 && d < mondayNext; d = d.plus({ days: 1 })) days.push(d);
    } else {
      const n = kind === "next" ? 1 : 2;
      for (let w = 0; w < n; w++)
        for (let i = 0; i < 5; i++) days.push(mondayNext.plus({ weeks: w, days: i }));
    }
    const isos = days.map((d) => d.toISODate()!);
    setDates(isos);
    setCalendarRevision((n) => n + 1);
    setLastPick(isos[isos.length - 1] ?? null);
    tap();
  }
  const weekdayLeft = todayIn(tz).weekday <= 5;

  const resolvedDates = useMemo(() => {
    if (pickMode === "dates") return dates;
    const monday = firstWeek ? DateTime.fromISO(firstWeek, { zone: tz }).startOf("week") : null;
    if (!monday || monday <= DateTime.now().setZone(tz).startOf("week"))
      return nextDatesForWeekdays(weekdays, tz);
    return [...weekdays]
      .sort((a, b) => a - b)
      .map((wd) => monday.plus({ days: wd - 1 }).toISODate()!);
  }, [pickMode, dates, weekdays, firstWeek, tz]);

  function pickDay(iso: string, shift: boolean) {
    if (shift && lastPick && lastPick !== iso) {
      const range = enumerateDateRange(lastPick, iso);
      setDates((d) => Array.from(new Set([...d, ...range])).sort());
    } else {
      setDates((d) => (d.includes(iso) ? d.filter((x) => x !== iso) : [...d, iso].sort()));
    }
    setLastPick(iso);
  }
  function toggleWeekday(wd: number) {
    setWeekdays((w) => (w.includes(wd) ? w.filter((x) => x !== wd) : [...w, wd].sort()));
  }
  // Typing a name changes the preview title but not the selected days or clock.
  const lang = getLang();
  const selectedDays = useMemo(() => {
    const ordered = pickMode === "dates" ? resolvedDates : [...resolvedDates].sort();
    return ordered.map((iso) => ({ iso, label: fmtDate(iso) }));
  }, [resolvedDates, pickMode, lang]);
  const hourOptions = useHourOptions(preset === "custom");

  const dayCount = pickMode === "dates" ? dates.length : weekdays.length;
  const badRange = endHour <= startHour;
  const endError =
    pickMode === "weekly" ? repeatEndError(repeatEnd, [...resolvedDates].sort()[0]) : "";
  const canCreate =
    (!privatePoll || (ready && pickMode==="dates")) &&
    isFirebaseConfigured && Boolean(uid) && !badRange && !endError && linkOk && resolvedDates.length > 0 && !busy && !offline;

  let createLabel = t("Create poll and get links");
  if (busy) createLabel = t("Creating…");
  else if (offline || auth === "error") createLabel = t("Connection unavailable");
  else if (dayCount === 0)
    createLabel = pickMode === "dates" ? t("Pick at least one day to continue") : t("Select at least one day of the week");
  else if (badRange) createLabel = t("Fix the hours to continue");
  else if (endError) createLabel = t("Fix the end date to continue");
  else if (!linkOk) createLabel = t("Fix the meeting link to continue");
  else if (isFirebaseConfigured && auth === "loading") createLabel = t("Connecting…");
  else if(privatePoll) createLabel=ready?say("发送邀请","Send invitation"):say("请选择邀请对象","Choose people");

  const city = useMemo(() => tzInfo(tz).city, [tz, lang]);
  const summary = created ?? { dayCount, pickMode, startHour, endHour };
  const daysText =
    summary.dayCount === 0
      ? t("No days picked yet")
      : summary.pickMode === "dates"
      ? t(summary.dayCount === 1 ? "1 day" : "{n} days", { n: summary.dayCount })
      : t(summary.dayCount === 1 ? "1 day per week" : "{n} days per week", { n: summary.dayCount });
  const hoursText = `${hourLabel(summary.startHour, true)} – ${hourLabel(summary.endHour, true)}`;
  const notice = creationNotice({ busy, slow, offline, failed: createFailed });
  // The last custom hours used for a poll (built-in presets aren't repeated here).
  const recentHours = prefs.customHours.filter(
    (h) => !PRESETS.some((p) => p.start === h.start && p.end === h.end)
  );

  const previewDates = useMemo(() => resolvedDates.slice(0, 7).map((iso) => {
    const day = DateTime.fromISO(iso);
    return { iso, weekday: day.toFormat("ccc"), date: day.toFormat("LLL d") };
  }), [resolvedDates, lang]);
  const moreCount = Math.max(0, resolvedDates.length - 7);

  /** What was read from a message or a photo goes into the draft, never straight into a poll. */
  function fill(entry: RecognizedEntry, window?: { start: number; end: number }) {
    edited.current = true;
    if (entry.title) setTitle(entry.title);
    if (entry.dates.length) { setDates(entry.dates); setPickMode("dates"); setCalendarRevision(n => n + 1); }
    if (entry.explicitZone) { tzTouched.current = true; setTzState(entry.zone); }
    if (window) { setStartHour(window.start); setEndHour(window.end); setPreset("custom"); }
    if (entry.minutes && [30, 60, 90, 120].includes(entry.minutes)) setDuration(entry.minutes);
    if (entry.link) { setMeetingLink(entry.link); setDetailsOpen(true); linkTouched.current = true; }
    show(say("已填入草稿，请核对后创建。", "Draft filled. Review it before creating your poll."));
  }
  function pickGroup(id: string) {
    setGroupId(id);
    groupInitialized.current = id;
    setRecipients(social.data?.groups?.find(g => g.id === id)?.members.filter(p => p.id !== uid).map(p => p.id) || []);
    nonce.current = newAdminToken();
  }
  async function changePrivate(value: boolean) {
    if (value === privatePoll) return;
    if (!value && recipients.length && !(await ask({
      title: say("改用邀请链接？", "Switch to an invite link?"),
      body: say("收到链接的人都能参与，已选的邀请对象会清空。", "Anyone with the link can join, and the people you picked will be cleared."),
      yes: say("改用链接", "Use a link"),
    }))) return;
    if (!value && uid) saveDraft(uid);
    if (!value) setRecipients([]);
    setPrivate(value);
    setPickMode("dates");
    setDraftError("");
    nonce.current = newAdminToken();
  }

  async function handleCreate() {
    if (!canCreate || !uid || navigator.onLine === false) return;
    edited.current = true;
    setCreateFailed(false);
    setSlow(false);
    setBusy(true);
    try {
      const slots = buildSlots(resolvedDates, { startHour, endHour }, GRANULARITY_MIN, tz);
      if (!slots.length) { show(t("No times exist during those hours on the selected dates. Choose different hours.")); return; }
      if(privatePoll) {
        const all=new Set(slots);
        const options=slots.filter(t=>t>Date.now() && Array.from({length:minutes/30},(_,i)=>t+i*1800000).every(x=>all.has(x)));
        const result=await social.run({op:"create",group:groupId || undefined,key:nonce.current,recipients,options,minutes,
          title:title.trim()||t("Untitled poll"),link:meetingLink.trim(),
          deadline:deadline?DateTime.fromISO(deadline,{zone:tz}).endOf("day").toMillis():0});
        if (currentUid()!==uid || !result.id) return;
        sent.current=true;saveDraft(uid);success();nav("/private/"+result.id,{replace:true});
        return;
      }
      const pollId = newPollId();
      const token = newAdminToken();
      const meta: PollMeta = {
        title: title.trim(),
        createdAt: Date.now(),
        status: "open",
        adminTokenHash: await hashToken(token),
        organizerUid: uid,
        organizerName: organizerName.trim(),
        organizerTz: tz,
        granularityMin: GRANULARITY_MIN,
        dailyWindow: { startHour, endHour },
        dateMode: pickMode === "weekly" ? "weekly" : "specific",
        dates: resolvedDates,
        weekdays: pickMode === "weekly" ? weekdays : [],
        slots,
        ...(deadline ? { deadline } : {}),
        ...(meetingLink ? { meetingLink } : {}),
        ...(pickMode === "weekly" && repeatEnd ? { repeatEnd } : {}),
        lang: getLang(),
      };
      const { createPoll } = await import("../lib/poll");
      if (currentUid() !== uid) return;
      await createPoll(pollId, meta);
      if (currentUid() !== uid) return;
      saveAdminToken(pollId, token);
      addMyPoll({ pollId, token, title: meta.title, createdAt: meta.createdAt });
      rememberTitle(meta.title);
      saveMyName(meta.organizerName);
      setPrefs({ tz });
      if (preset === "custom") rememberCustomHours({ start: startHour, end: endHour });
      setCreated({ pollId, token, title: meta.title, dayCount, pickMode, startHour, endHour });
      success();
      window.scrollTo({ top: 0 });
    } catch (e) {
      if(privatePoll) {setDraftError(reason(e));show(reason(e));}
      else setCreateFailed(true);
    } finally {
      setBusy(false);
    }
  }

  function markCopied(which: "invite" | "organizer") {
    setCopied(which);
    window.setTimeout(() => setCopied((c) => (c === which ? "" : c)), 1600);
  }

  // The private organizer link is emailed automatically to a Google-signed-in
  // organizer (anonymous visitors have no address we could use).
  // Only Google accounts: the mailer sends to the verified Google address.
  const canEmailMe = mailerEnabled && !!user && user.providerData.some((p) => p.providerId === "google.com");
  useEffect(() => {
    if (!created || !canEmailMe || mailState !== "idle") return;
    setMailState("sending");
    emailOrganizerLink(created.pollId, created.token)
      .then((to) => setMailState({ to }))
      .catch(() => setMailState("failed"));
  }, [created, canEmailMe, mailState]);

  if (created) {
    const participantLink = inviteLink(created.pollId);
    const organizerLink = buildOrganizerLink(created.pollId, created.token);
    const pollName = created.title || t("Untitled poll");
    const inviteSubject = `${t("When are you free?")}${created.title ? ` ${created.title}` : ""}`;
    const inviteText = t("Choose the times you’re free in your own time zone. No sign-up needed.");
    const inviteBody = `${inviteText}\n${participantLink}`;

    function share() {
      tap();
      if (canShare) void shareLink({ title: pollName, text: inviteText, url: participantLink });
      else setShareOpen((v) => !v);
    }

    let mailNote: React.ReactNode;
    if (mailState === "sending") {
      mailNote = <div className="notice notice-info">{t("Emailing your private link to you…")}</div>;
    } else if (typeof mailState === "object") {
      mailNote = (
        <div className="notice notice-ok">
          <Icon name="check" />
          <span>
            {t("MeetSpan emailed this link to {email}. It usually arrives within a minute or two; if you don't see it, check your spam folder.", {
              email: mailState.to,
            })}
          </span>
        </div>
      );
    } else if (mailState === "failed") {
      mailNote = (
        <div className="notice notice-warn notice-row">
          <span>{t("We couldn't email the link. Copy it and keep it somewhere safe.")}</span>
          <button type="button" className="btn btn-sm" onClick={() => setMailState("idle")}>
            {t("Try again")}
          </button>
        </div>
      );
    } else if (mailerEnabled && !isNative) {
      mailNote = (
        <div className="notice notice-info notice-row">
          <span>{t("Sign in with Google to get this link by email, or copy it and keep it somewhere private.")}</span>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => signInWithGoogle().catch(() => show(t("Sign-in didn't finish. Please try again.")))}
          >
            <Icon name="user" /> {t("Sign in with Google")}
          </button>
        </div>
      );
    }

    if (nativeUI.Created) return (
      <nativeUI.Created view={{
        id: created.pollId, token: created.token, title: created.title, summary: `${daysText} · ${hoursText}`,
        invite: participantLink, manage: organizerLink, mail: mailNote, show, toast: node,
      }} />
    );
    return (
      <div className="narrow">
        <div className="created-hero">
          <Confetti />
          <span className="success-mark" aria-hidden="true">
            <svg viewBox="0 0 52 52">
              <circle cx="26" cy="26" r="24" />
              <path d="M15 27l7.5 7.5L38 19" />
            </svg>
          </span>
          <h1 ref={heading} tabIndex={-1} className="page-title created-title">{t("Your poll is live")}</h1>
          <p className="page-sub">
            {pollName} · {daysText} · {hoursText}
          </p>
        </div>

        <section className="card">
          <div className="card-head-row">
            <div>
              <h2>{t("Invite your group")}</h2>
              <p className="hint">{t(isLocalPreview() ? "Local preview only. This link and QR code work on this computer only." : "Anyone with this link can add their times.")}</p>
            </div>
            <div className="share-wrap">
              <button
                type="button"
                className="btn btn-primary"
                aria-expanded={canShare ? undefined : shareOpen}
                onClick={share}
              >
                <Icon name="share" /> {t("Share")}
              </button>
              {shareOpen && !canShare && (
                <div className="share-menu" role="menu">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={async () => {
                      const ok = await copyText(inviteBody);
                      setShareOpen(false);
                      show(ok ? t("Invite message copied") : t("Couldn’t copy the message. Share the invite link instead."));
                    }}
                  >
                    <Icon name="copy" /> {t("Copy invite message")}
                  </button>
                  <a
                    role="menuitem"
                    href={`mailto:?subject=${encodeURIComponent(inviteSubject)}&body=${encodeURIComponent(inviteBody)}`}
                    onClick={() => setShareOpen(false)}
                  >
                    <Icon name="mail" /> {t("Email")}
                  </a>
                  <a
                    role="menuitem"
                    href={`https://mail.google.com/mail/?view=cm&fs=1&su=${encodeURIComponent(
                      inviteSubject
                    )}&body=${encodeURIComponent(inviteBody)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setShareOpen(false)}
                  >
                    <Icon name="mail" /> Gmail
                  </a>
                </div>
              )}
            </div>
          </div>
          <div className="invite-body">
            <div className="invite-main">
              <div className="linkbox">
                <code>{participantLink}</code>
                <button
                  type="button"
                  className={`btn btn-sm ${copied === "invite" ? "btn-success" : ""}`}
                  onClick={async () => {
                    if (await copyText(participantLink)) markCopied("invite");
                    else show(t("Couldn’t copy. Select the text and copy it manually."));
                  }}
                >
                  {copied === "invite" ? (
                    <>
                      <Icon name="check" /> {t("Copied")}
                    </>
                  ) : (
                    t("Copy link")
                  )}
                </button>
              </div>
              {/* A new tab, so this page (links, QR) is still here afterwards. */}
              <a className="preview-link" href={`#/p/${created.pollId}`} target={isNative ? undefined : "_blank"} rel="noopener">
                {t("Preview as a guest")} <Icon name="arrowRight" size={14} />
              </a>
            </div>
            <InviteQR url={participantLink} title={created.title} compact />
          </div>
        </section>

        <section className="card">
          <h2 className="with-icon">
            <Icon name="key" size={18} className="icon-warm" />
            {t("Your private organizer link")}
          </h2>
          <p className="hint">
            {t("Anyone with this link can manage the poll. Keep it private. You can also find the poll under “Your polls” on this device.")}
          </p>
          <div className="linkbox">
            <code>{organizerLink.replace(/k=.*$/, "k=••••••••")}</code>
            <span
              className="tip-wrap tip-end"
              data-tip={t("Save a copy somewhere private so you can manage this poll on another device.")}
            >
              <button
                type="button"
                className={`btn btn-sm ${copied === "organizer" ? "btn-success" : ""}`}
                onClick={async () => {
                  if (await copyText(organizerLink)) markCopied("organizer");
                  else show(t("Couldn’t copy the link. Check clipboard permissions and try again."));
                }}
              >
                {copied === "organizer" ? (
                  <>
                    <Icon name="check" /> {t("Copied")}
                  </>
                ) : (
                  <>
                    <Icon name="copy" /> {t("Copy private link")}
                  </>
                )}
              </button>
            </span>
          </div>
          {mailNote}
        </section>

        <div className="created-actions">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              setCreated(null);
              setMailState("idle");
              setShareOpen(false);
              setDates([]);
              setTitle("");
              setLastPick(null);
              setDeadline("");
              setFirstWeek("");
              setRepeatEnd(undefined);
              setPickMode("dates");
              setWeekdays([1, 3, 5]);
              setMeetingLink(prefs.meetingLink);
              linkTouched.current = false;
              setLinkOk(true);
              setDetailsOpen(Boolean(prefs.meetingLink));
              setPreset("work");
              setStartHour(9);
              setEndHour(17);
              setCopied("");
              nav("/new", { replace: true });
              window.scrollTo({ top: 0 });
            }}
          >
            {t("Create another poll")}
          </button>
          <button
            type="button"
            className="btn btn-dark btn-lg"
            onClick={() => nav(`/o/${created.pollId}?k=${created.token}&view=times`)}
          >
            {t("Next: add my own times")} <Icon name="arrowRight" size={18} />
          </button>
        </div>
        {node}
      </div>
    );
  }

  if (nativeUI.Create) return (
    <nativeUI.Create form={{
      title, setTitle, name: organizerName, setName: setOrganizerName, tz, setTz,
      weekly: pickMode === "weekly", setWeekly: (v) => setPickMode(v ? "weekly" : "dates"),
      dates, setDates: (v) => { setDates(v); setLastPick(null); }, pickDay: (iso) => pickDay(iso, false),
      calendarKey: `${tz}-${calendarRevision}`, weekdayLeft, quickPick,
      weekdays, toggleWeekday, firstWeek, setFirstWeek, repeatEnd, setRepeatEnd,
      firstDate: [...resolvedDates].sort()[0],
      start: startHour, end: endHour,
      setHours: (start, end) => {
        setStartHour(start);
        setEndHour(end);
        setPreset(PRESETS.find((p) => p.start === start && p.end === end)?.id ?? "custom");
      },
      presets: PRESETS.map((p) => ({ start: p.start, end: p.end, label: t(p.label) })), recentHours,
      deadline, setDeadline, link: meetingLink, setLink: setMeetingLink,
      onLinkValidity: (ok) => { linkTouched.current = true; setLinkOk(ok); },
      invited: privatePoll, setInvited: (v) => void changePrivate(v), group: groupId, setGroup: pickGroup,
      people: recipients, setPeople: setRecipients, minutes, setMinutes: setDuration,
      fill, edited: () => edited.current, touch: () => { edited.current = true; },
      hoursText, endError, failed: isFirebaseConfigured && auth === "error",
      dayCount, canCreate, busy, createLabel, notice: notice ? t(notice) : undefined,
      problem: privatePoll ? draftError : undefined, create: () => void handleCreate(), toast: node,
    }} />
  );

  return (
    <div>
      <div className="page-head create-head">
        <h1 ref={heading} tabIndex={-1} className="page-title">{t("New poll")}</h1>
        <p className="page-sub">
          <Instruction>{privatePoll ? say("选择好友或小组成员和会议时段，邀请会直接送到对方的通知页。","Choose people and times. Invitations will appear in their notifications.") :
            t("Choose when you could meet, then share the poll with your guests.")}</Instruction>
        </p>
      </div>

      {isFirebaseConfigured && auth === "error" && <ConnectionNotice draft />}

      <SmartEntry zone={tz} apply={fill} />
      <div className="create-layout">
        <fieldset
          className="create-main"
          disabled={busy}
          aria-label={t("New poll")}
          onChangeCapture={() => { edited.current = true; }}
          onInputCapture={() => { edited.current = true; }}
          onClickCapture={(e) => {
            if ((e.target as Element).closest("button, [role=option]")) edited.current = true;
          }}
        >
          <section className="card" data-tour="basics">
            <StepHead n={1} title={t("The basics")} />
            <Recipients groupId={groupId} onGroupChange={pickGroup} privatePoll={privatePoll} ids={recipients}
              setIds={setRecipients} minutes={minutes} setMinutes={setDuration} change={value => void changePrivate(value)}/>
            {/* A div, not a label: clicks in the suggestion list must not refocus the input. */}
            <div className="field">
              <label className="field-label" htmlFor="poll-title">{t("Meeting name (optional)")}</label>
              <TitleInput id="poll-title" value={title} onChange={setTitle} placeholder={t("e.g. Weekly research sync")} />
            </div>
            <div className="row poll-identity">
              <label className="field">
                <span className="field-label">{privatePoll?say("个人显示名称","Display name"):t("Your name (optional)")}</span>
                <input
                  type="text"
                  disabled={privatePoll}
                  value={privatePoll?social.data?.me?.name||"":organizerName}
                  onChange={(e) => setOrganizerName(e.target.value)}
                />
              </label>
              <div data-tour="tz">
                <TimezonePicker
                  id="poll-tz"
                  value={tz}
                  onChange={setTz}
                  label={t("Your time zone")}
                />
              </div>
            </div>
            <details
              className="poll-extras"
              open={detailsOpen}
              onToggle={(event) => setDetailsOpen(event.currentTarget.open)}
            >
              <summary>
                <Icon name="chevronDown" />
                {t("Reply deadline and meeting link")}
                {(deadline || meetingLink || !linkOk) && <Icon name={linkOk ? "check" : "info"} />}
              </summary>
              <div className="field field-narrow">
                <label className="field-label" htmlFor="poll-deadline">{t("Respond by (optional)")}</label>
                <DateField id="poll-deadline" value={deadline} onChange={setDeadline} tz={tz} />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="poll-link">{t("Meeting link (optional)")}</label>
                <MeetingLinkField
                  id="poll-link"
                  value={meetingLink}
                  onChange={setMeetingLink}
                  onValidity={(valid) => {
                    linkTouched.current = true;
                    setLinkOk(valid);
                  }}
                />
              </div>
            </details>
          </section>

          <section className="card" data-tour="days">
            <div className="step-head-row">
              <StepHead n={2} title={t("Which days?")} />
              {!privatePoll && <div className="seg" role="group" aria-label={t("How to pick days")}>
                <button
                  type="button"
                  className={pickMode === "dates" ? "active" : ""}
                  aria-pressed={pickMode === "dates"}
                  onClick={() => setPickMode("dates")}
                >
                  {t("Specific dates")}
                </button>
                <button
                  type="button"
                  className={pickMode === "weekly" ? "active" : ""}
                  aria-pressed={pickMode === "weekly"}
                  onClick={() => setPickMode("weekly")}
                >
                  {t("Repeats weekly")}
                </button>
              </div>}
            </div>

            <div className="days-body">
              {pickMode === "dates" && (
                <div className="quick-picks" role="group" aria-label={t("Quick picks")}>
                  <span className="sr-only">{t("Quick picks")}</span>
                  <div className="chips chips-sm">
                    {weekdayLeft && (
                      <button type="button" className="chip" onClick={() => quickPick("week")}>
                        {t("Through Friday")}
                      </button>
                    )}
                    <button type="button" className="chip" onClick={() => quickPick("next")}>
                      {t("Next week (Mon–Fri)")}
                    </button>
                    <button type="button" className="chip" onClick={() => quickPick("fortnight")}>
                      {t("Next two workweeks")}
                    </button>
                    <button type="button" className="chip" onClick={() => quickPick("seven")}>
                      {t("Next 7 days")}
                    </button>
                  </div>
                </div>
              )}
              {pickMode === "dates" ? (
                <div className="daypick">
                  <Calendar
                    key={`${tz}-${calendarRevision}`}
                    initialMonth={dates[0]}
                    selectedDates={new Set(dates)}
                    onDayClick={pickDay}
                    tz={tz}
                  />
                  <div className="daypick-side">
                    <div className="daypick-side-head">
                      <span className="field-label" role="status">{t("Selected · {n}", { n: dates.length })}</span>
                      {dates.length > 0 && (
                        <button
                          type="button"
                          className="link-btn"
                          onClick={() => {
                            setDates([]);
                            setLastPick(null);
                          }}
                        >
                          {t("Clear")}
                        </button>
                      )}
                    </div>
                    {dates.length === 0 ? (
                      <div className="empty-box">
                        {t("Select dates on the calendar.")}
                        <br />
                        {t("Select a date again to remove it.")}
                      </div>
                    ) : (
                      <div className="chips">
                        {selectedDays.map(({ iso: d, label }) => (
                          <button
                            type="button"
                            key={d}
                            className="chip on"
                            aria-label={t("Remove {name}", { name: label })}
                            onClick={() => setDates((x) => x.filter((y) => y !== d))}
                          >
                            {label} <Icon name="x" size={14} />
                          </button>
                        ))}
                      </div>
                    )}
                    <div className="tip hide-narrow">
                      <Icon name="info" className="icon-brand" />
                      <span>{t("Hold Shift and select an end date to include all days in between.")}</span>
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  <p className="hint">
                    {t("Select the days you could meet each week. Guests respond by day of the week.")}
                  </p>
                  <div className="weekday-tiles">
                    {(prefs.weekStart === 1 ? WEEKDAYS : [WEEKDAYS[6], ...WEEKDAYS.slice(0, 6)]).map((w) => {
                      const on = weekdays.includes(w.wd);
                      return (
                        <button
                          type="button"
                          key={w.wd}
                          className={`weekday-tile${on ? " on" : ""}`}
                          aria-pressed={on}
                          onClick={() => toggleWeekday(w.wd)}
                        >
                          <span>{t(w.label)}</span>
                          <span className="tile-dot" />
                        </button>
                      );
                    })}
                  </div>
                  <div className="row week-extra">
                    <div className="field">
                      <label className="field-label" htmlFor="first-week">{t("First week")}</label>
                      <DateField
                        id="first-week"
                        value={firstWeek}
                        onChange={setFirstWeek}
                        tz={tz}
                        placeholder={t("Starting this week")}
                        format={(iso) =>
                          t("Week of {date}", {
                            date: DateTime.fromISO(iso, { zone: tz }).startOf("week").toFormat("LLL d, yyyy"),
                          })
                        }
                      />
                    </div>
                    <RepeatEndField
                      tz={tz}
                      value={repeatEnd}
                      onChange={setRepeatEnd}
                      firstDate={[...resolvedDates].sort()[0]}
                    />
                  </div>
                  <div className="row week-extra">
                    <div className="first-dates">
                      <span className="field-label">{t("Possible start dates")}</span>
                      {resolvedDates.length === 0 ? (
                        <div className="empty-box empty-box-sm">
                          {t("Choose at least one day above.")}
                        </div>
                      ) : (
                        <div className="chips">
                          {selectedDays.map(({ iso: d, label }) => (
                            <span key={d} className="chip chip-static">
                              {label}
                            </span>
                          ))}
                          <span className="muted small">
                            {t("then every week")}
                            {repeatEnd && !endError ? `${getLang() === "zh" ? "，" : ", "}${repeatEndLabel(repeatEnd)}` : ""}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
          </section>

          <section className="card" data-tour="hours">
            <StepHead n={3} title={t("What hours?")} />
            <div className="preset-grid">
              {PRESETS.map((p) => {
                const on = preset === p.id;
                return (
                  <button
                    type="button"
                    key={p.id}
                    className={`preset${on ? " on" : ""}`}
                    aria-pressed={on}
                    onClick={() => {
                      setPreset(p.id);
                      setStartHour(p.start);
                      setEndHour(p.end);
                    }}
                  >
                    <span className="preset-label">{t(p.label)}</span>
                    <span className="preset-sub">
                      {hourLabel(p.start, true)} – {hourLabel(p.end, true)}
                    </span>
                  </button>
                );
              })}
              <button
                type="button"
                className={`preset${preset === "custom" ? " on" : ""}`}
                aria-pressed={preset === "custom"}
                onClick={() => setPreset("custom")}
              >
                <span className="preset-label">{t("Custom")}</span>
                <span className="preset-sub">{t("Choose hours")}</span>
              </button>
            </div>
            {hourOptions && (
              <div className="row custom-hours">
                <label className="field">
                  <span className="field-label">{t("From")}</span>
                  <select value={startHour} onChange={(e) => setStartHour(Number(e.target.value))}>
                    {hourOptions.from}
                  </select>
                </label>
                <label className="field">
                  <span className="field-label">{t("To")}</span>
                  <select value={endHour} onChange={(e) => setEndHour(Number(e.target.value))}>
                    {hourOptions.to}
                  </select>
                </label>
              </div>
            )}
            {recentHours.length > 0 && (
              <div className="recent-hours">
                <span className="field-label">{t("Your recent custom hours")}</span>
                <div className="chips chips-sm">
                  {recentHours.map((h) => {
                    const on = preset === "custom" && startHour === h.start && endHour === h.end;
                    return (
                      <button
                        type="button"
                        key={`${h.start}-${h.end}`}
                        className={`chip${on ? " on" : ""}`}
                        aria-pressed={on}
                        onClick={() => {
                          setPreset("custom");
                          setStartHour(h.start);
                          setEndHour(h.end);
                        }}
                      >
                        {hourLabel(h.start, true)} – {hourLabel(h.end, true)}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            {badRange && (
              <p className="error-text">{t("The end time needs to be after the start time.")}</p>
            )}
            <div className="tip tip-plain">
              <Icon name="globe" className="icon-brand" />
              <span>
                {t("Guests choose 30-minute slots in their own time zone. You can set the meeting length later.")}
              </span>
            </div>
          </section>
        </fieldset>

        <aside className="create-aside">
          <div className="card preview-card" data-tour="create">
            <div className="eyebrow">{t("Preview")}</div>
            <div className="preview-title">{title.trim() || t("Untitled poll")}</div>
            <ul className="meta-list">
              <li aria-live="polite">
                <Icon name="calendar" /> {daysText}
              </li>
              <li>
                <Icon name="clock" /> {hoursText}
              </li>
              <li>
                <Icon name="globe" /> {city}
              </li>
              {deadline && <li><Icon name="clock" /> {t("Respond by {date}", { date: fmtDate(deadline) })}</li>}
              {meetingLink && linkOk && <li><Icon name="video" /> {t("Meeting link added")}</li>}
            </ul>
            <div className="preview-dates">
              {previewDates.length === 0 ? (
                <p>{t("Select dates to see them here.")}</p>
              ) : (
                <>
                  {previewDates.map(({ iso, weekday, date }) => (
                    <span key={iso}>
                      {weekday}
                      {pickMode === "dates" && <b>{date}</b>}
                    </span>
                  ))}
                  {moreCount > 0 && <span>{t("+{n} more days", { n: moreCount })}</span>}
                </>
              )}
            </div>
            <button
              type="button"
              className="btn btn-primary btn-block btn-lg"
              disabled={!canCreate}
              aria-busy={busy}
              aria-describedby={notice ? "creation-status" : undefined}
              onClick={handleCreate}
            >
              {createLabel}
              {canCreate && <Icon name="arrowRight" size={18} />}
            </button>
            <div id="creation-status" role="status" aria-atomic="true">
              {privatePoll && draftError && <p className="notice notice-warn">{draftError}</p>}
              {notice && <p className="notice notice-warn creation-notice">{t(notice)}</p>}
            </div>
            <p className="preview-note">
              {privatePoll ? (offline?say("离线草稿 · 未发送","Offline draft · Not sent"):
                say("仅受邀账号","Invite only")+" · "+recipients.length+say(" 人"," guests")+" · "+minutes+say(" 分钟"," min")):
                t("Share the invite link with guests. Keep the organizer link private.")}
            </p>
          </div>
        </aside>
      </div>
      {node}
    </div>
  );
}

function StepHead({ n, title }: { n: number; title: string }) {
  return (
    <div className="step-head">
      <span className="step-num">{n}</span>
      <h2>{title}</h2>
    </div>
  );
}
