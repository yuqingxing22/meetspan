import ConnectionNotice from "../components/ConnectionNotice";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { DateTime } from "luxon";
import AvailabilityBoard from "../components/AvailabilityBoard";
import TimezonePicker from "../components/TimezonePicker";
import ScheduleFill from "../components/ScheduleFill";
import CalendarImport from "../components/CalendarImport";
import Icon from "../components/Icon";
import DayBand from "../components/DayBand";
import { canAddToCalendar, success } from "../lib/native";
import { addSessionsToCalendar } from "../lib/nativeCalendar";
import { detectTz, formatRange, formatSlot, localRange, tzInfo } from "../lib/slots";
import {
  type ReplyDraft,
  subscribeParticipants,
  subscribePoll,
  replyId,
  saveReply,
} from "../lib/poll";
import { loadAdminToken, loadMyName, loadParticipant, saveMyName } from "../lib/adminStore";
import { useReplySync } from "../lib/useReplySync";
import { bestWindow } from "../lib/best";
import { avatarColor, initial } from "../lib/avatar";
import { comfortLabel, windowComfort } from "../lib/comfort";
import { finalizedSessions } from "../lib/finalized";
import { downloadICS, googleCalendarLink } from "../lib/ics";
import { useToast } from "../lib/useToast";
import { invitationError, repeatEndLabel, seriesNote, sessionsInFirstWeek, weeklyRRule } from "../lib/repeat";
import { draftKey, queueSave, useFlushOnLeave } from "../lib/autosave";
import { currentUid, isFirebaseConfigured } from "../firebase";
import { useAuthState } from "../lib/useAuthState";
import { googleFirstName, useUser } from "../lib/useUser";
import type { Participant, PollMeta } from "../lib/types";
import { getLang, t } from "../lib/i18n";
import { pollDatesLabel } from "../lib/pollLabel";
import { meetingService } from "../lib/meetingLink";
import { getPrefs } from "../lib/prefs";
import { nativeUI } from "../lib/nativeUI";

type SaveState = "idle" | "saving" | "saved" | "error";

// Remount per poll so switching polls (e.g. from "Your polls") never carries
// one poll's state into another.
export default function ParticipateRoute() {
  const { pollId = "" } = useParams();
  return <Participate key={pollId} />;
}

function Participate() {
  const { pollId = "" } = useParams();
  const auth = useAuthState();
  const uid = auth !== "loading" && auth !== "error" ? auth : null;
  const stored = useMemo(() => loadParticipant(pollId), [pollId]);
  // The organizer previewing their own poll (this browser holds its key).
  const organizerToken = useMemo(() => loadAdminToken(pollId), [pollId]);

  const [readError, setReadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [meta, setMeta] = useState<PollMeta | null | undefined>(undefined);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [pid, setPid] = useState<string>(stored?.id ?? "");
  // This poll's saved name, else the name last typed on this browser.
  const [codename, setCodename] = useState(stored?.codename ?? loadMyName());
  const [email, setEmail] = useState(stored?.email ?? "");
  const [tz, setTz] = useState(stored?.tz ?? (getPrefs().tz || detectTz()));
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [maybe, setMaybe] = useState<Set<number>>(new Set());
  const [dirty, setDirty] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [none, setNone] = useState(false);
  const [emailTouched, setEmailTouched] = useState(false);
  const [participantsLoaded, setParticipantsLoaded] = useState(false);
  const { show, node } = useToast();
  const hasTimes = selected.size > 0 || maybe.size > 0;
  const hasAnswer = hasTimes || none;
  const invalidEmail = !!email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const nameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const emailEdited = useRef(false);
  useEffect(() => {
    if (hasTimes) setNone(false);
  }, [hasTimes]);
  const [focusMs, setFocusMs] = useState<number | null>(null);
  // The first save on this device gets a small "you're in" moment.
  const everSaved = useRef(false);
  const saveSlot = useRef<HTMLDivElement>(null);
  const [offscreen, setOffscreen] = useState(false);
  const [recent, setRecent] = useState(false);
  const user = useUser();

  // Signed in with Google and no name yet: suggest their first name.
  const googleName = googleFirstName(user);
  useEffect(() => {
    if (googleName) setCodename((n) => n || googleName);
  }, [googleName]);
  const key = draftKey(uid, "reply." + pollId);
  useFlushOnLeave(key);

  useEffect(() => {
    // Wait for anonymous sign-in — Firestore rules require an authed user.
    if (!isFirebaseConfigured || !pollId || !uid) return;
    const failed = () => setReadError(true);
    const unsubA = subscribePoll(pollId, setMeta, failed);
    const unsubB = subscribeParticipants(pollId, (list) => {
      setParticipants(list);
      setParticipantsLoaded(true);
    }, failed);
    return () => {
      unsubA();
      unsubB();
    };
  }, [pollId, uid, attempt]);

  // A stored identity alone is not proof of a successful write.
  useReplySync(participants, {
    uid, id: pid, key, ready: participantsLoaded && !!meta,
    open: meta?.status === "open", editing: dirty || saveState === "saving" || saveState === "error",
  }, ({ mine, pending, answer }) => {
    if (!answer) {
      setPid("");
      return;
    }
    setPid(answer.id);
    setCodename(answer.codename);
    setTz(answer.tz);
    if (pending?.data.email !== undefined) {
      emailEdited.current = true;
      setEmail(pending.data.email);
    }
    setSelected(new Set(answer.selectedSlots));
    setMaybe(new Set(answer.maybeSlots ?? []));
    setNone(!answer.selectedSlots.length && !answer.maybeSlots?.length);
    everSaved.current = !!mine;
    if (pending) {
      setSaveState(pending.failed ? "error" : "idle");
      setDirty(!pending.failed);
    } else setSaveState("saved");
  });

  const closed = meta?.status === "closed";
  const canRespond = !!meta && !closed && participantsLoaded && !readError && !!uid;
  useEffect(() => {
    if (!canRespond || !saveSlot.current || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setOffscreen(!entry.isIntersecting), {
      rootMargin: "-60px 0px -85px",
    });
    observer.observe(saveSlot.current);
    return () => observer.disconnect();
  }, [canRespond]);
  useEffect(() => {
    if (saveState !== "saved" || !recent) return;
    const timer = window.setTimeout(() => setRecent(false), 1800);
    return () => window.clearTimeout(timer);
  }, [recent, saveState]);

  useEffect(() => {
    const name = codename.trim();
    if (!dirty || !uid || !canRespond || !hasAnswer || invalidEmail || !name) return;
    const id = replyId(participants, uid, pid);
    setPid(id);
    setDirty(false);
    setSaveState("saving");
    queueSave<ReplyDraft>(key, {
      id, codename: name, tz, ownerUid: uid,
      // A locally remembered address may have changed on another device.
      email: emailEdited.current ? email.trim() : undefined,
      selectedSlots: [...selected], maybeSlots: [...maybe], updatedAt: Date.now(),
    }, (draft) => saveReply(pollId, draft), (ok) => {
      if (currentUid() !== uid) return;
      setSaveState(ok ? "saved" : "error");
      if (!ok) return;
      if (emailRef.current?.value === email) emailEdited.current = false;
      saveMyName(name);
      setRecent(true);
      if (!everSaved.current) {
        everSaved.current = true;
        success();
      }
    });
  }, [dirty, uid, canRespond, hasAnswer, invalidEmail, codename, pid, key, tz, email, selected, maybe, pollId, participants]);

  const nameOf = (id: string) => participants.find((p) => p.id === id)?.codename ?? t("Someone");
  // A brush stroke only changes this viewer's selection. Reuse everyone
  // else's slot sets and localized city names until their answers change.
  const lang = getLang();
  const others = useMemo(() => participants.filter((p) => p.id !== pid).map((p) => ({
    id: p.id,
    name: p.codename,
    tz: p.tz,
    city: tzInfo(p.tz).city,
    slots: new Set(p.selectedSlots),
    maybe: new Set(p.maybeSlots ?? []),
    isMe: false,
  })), [participants, pid, lang]);
  const meIn = hasTimes || others.length < participants.length;
  const meName = codename.trim() || t("You");
  const myCity = useMemo(() => tzInfo(tz).city, [tz, lang]);
  const everyone = useMemo(() => meIn ? [...others, {
    id: pid || "me", name: t("{name} (you)", { name: meName }), tz, city: myCity, slots: selected, maybe, isMe: true,
  }] : others, [others, meIn, pid, meName, tz, myCity, selected, maybe]);

  const best = useMemo(() => {
    if (!meta) return null;
    const k = Math.max(1, Math.round(60 / meta.granularityMin));
    return bestWindow(meta.slots, meta.granularityMin, everyone, k);
  }, [meta, everyone]);

  if (!isFirebaseConfigured) {
    return <p className="muted">{t("This feature is unavailable until setup is complete.")}</p>;
  }
  if (auth === "error") return <ConnectionNotice guest />;
  if (auth === "loading") return <p className="muted">{t("Connecting…")}</p>;
  if (readError && meta !== null) return (
    <ConnectionNotice guest onRetry={() => { setReadError(false); setAttempt((n) => n + 1); }} />
  );
  if (meta === undefined || (meta && !participantsLoaded)) return <p className="muted">{t("Loading…")}</p>;
  if (meta === null)
    return (
      <div className="card state-card">
        <h2>{t("Poll not found")}</h2>
        <p className="hint">{t("This invite link may be wrong or the poll was removed.")}</p>
        <Link className="btn btn-primary" to="/">{t("Back to home")}</Link>
      </div>
    );

  function edit<T>(setter: (v: T) => void) {
    return (v: T) => {
      setter(v);
      setDirty(true);
    };
  }

  const datesLabel = pollDatesLabel(meta, { tz });
  const respondedCount = participants.length;
  const finalSessions = finalizedSessions(meta, participants);
  const displaySessions = sessionsInFirstWeek(meta, finalSessions);
  const deadlinePassed =
    !!meta.deadline && DateTime.now().setZone(tz).toISODate()! > meta.deadline;
  const finalTitle = meta.finalized?.meetingName || meta.title || t("Meeting");

  let status: { text: string; tone: string } = { text: t("Mark your free times below"), tone: "idle" };
  if (saveState === "error" && !dirty) status = { text: t("Couldn't save"), tone: "warn" };
  else if (dirty && !hasAnswer) status = everSaved.current
    ? { text: t("Previous reply kept. Choose times to update it."), tone: "warn" }
    : { text: t("Select times or check the box above the grid"), tone: "idle" };
  else if (dirty && invalidEmail) status = { text: t("Check your email address"), tone: "warn" };
  else if (dirty && !codename.trim()) status = { text: t("Add your name to save"), tone: "warn" };
  else if (saveState === "saving" || dirty) status = { text: t("Saving…"), tone: "busy" };
  else if (saveState === "saved") status = { text: t(none ? "Saved · No times work" : "Saved automatically"), tone: "ok" };

  const outcome = (
    <>
      {invitationError(meta, displaySessions) ? (
        <div role="alert" className="notice notice-warn">
          {t("The meeting dates conflict. Check with the organizer before adding this meeting to your calendar.")}
        </div>
      ) : finalSessions.length > 0 && (
        <div className="locked-banner final-card">
          <span className="locked-icon">
            <Icon name="check" size={18} strokeWidth={2.6} />
          </span>
          <div className="locked-text">
            <div className="final-eyebrow">{t("The time is set")}</div>
            {displaySessions.map((s) => (
              <div key={s.startMs} className="locked-title">
                {nativeUI.Reply ? localRange(s.startMs, s.endMs, tz, meta.dateMode === "weekly") : formatRange(s.startMs, s.endMs, tz)}
              </div>
            ))}
            {participants.length > 1 && (
              <DayBand
                compact
                startMs={displaySessions[0].startMs}
                people={participants.map((p) => ({ id: p.id, name: p.codename, tz: p.tz }))}
              />
            )}
            <div className="locked-sub">
              {nativeUI.Reply
                ? [finalTitle !== meta.title && finalTitle, seriesNote(meta, displaySessions, tz) || t("in your time zone")].filter(Boolean).join(" · ")
                : <>
                  {`${finalTitle} · `}{t("in your time zone")}
                  {meta.dateMode === "weekly" ? ` · ${t("repeats every week")}` : ""}
                  {meta.dateMode === "weekly" && meta.repeatEnd ? ` · ${repeatEndLabel(meta.repeatEnd)}` : ""}
                </>}
            </div>
            {meta.meetingLink && (
              <a className="join-link" href={meta.meetingLink} target="_blank" rel="noopener noreferrer">
                <Icon name="video" size={18} />
                <span className="join-text">
                  <b>{t("Join on {service}", { service: t(meetingService(meta.meetingLink)) })}</b>
                  <span>{meta.meetingLink.replace(/^https?:\/\//, "")}</span>
                </span>
                <Icon name="arrowRight" size={16} />
              </a>
            )}
          </div>
          <div className="btn-row final-actions">
            {displaySessions.map((s, i) => (
              <a
                key={s.startMs}
                className="btn btn-on-dark"
                href={googleCalendarLink(
                  finalTitle,
                  s.startMs,
                  s.endMs,
                  meta.organizerName
                    ? t("Scheduled with MeetSpan by {name}.", { name: meta.organizerName })
                    : t("Scheduled with MeetSpan."),
                  meta.dateMode === "weekly" ? weeklyRRule(meta) : undefined,
                  meta.meetingLink,
                  meta.organizerTz
                )}
                target="_blank"
                rel="noopener noreferrer"
              >
                <Icon name="calendar" />
                {finalSessions.length > 1 ? `Google Calendar · ${i + 1}` : nativeUI.Reply ? t("Google Calendar") : t("Add to Google Calendar")}
              </a>
            ))}
            {canAddToCalendar && (
              <button
                type="button"
                className="btn btn-on-dark"
                onClick={() => void addSessionsToCalendar(meta, finalTitle, finalSessions).catch(() => show(t("Couldn’t open Calendar. Try again.")))}
              >
                <Icon name="calendar" /> {t("Add to Calendar")}
              </button>
            )}
            <button
              type="button"
              className="btn btn-ghost-dark"
              hidden={canAddToCalendar}
              onClick={() => void downloadICS(pollId, meta, finalTitle, finalSessions, participants)
                .catch(() => show(t("Couldn’t download the calendar file. Try again.")))}
            >
              <Icon name="download" /> {t("Download .ics")}
            </button>
          </div>
        </div>
      )}

      {closed && finalSessions.length === 0 && (
        <div className="notice notice-warn">
          {t("This poll is closed, so your times are read-only now.")}
        </div>
      )}
    </>
  );
  const nameField = (
    <label className="inline-field">
      <span>{t("Name")}</span>
      <input
        ref={nameRef}
        type="text"
        value={codename}
        placeholder={t("Name or nickname")}
        autoComplete="nickname"
        required
        onChange={(e) => edit(setCodename)(e.target.value)}
      />
    </label>
  );
  const zoneField = (
    <TimezonePicker value={tz} onChange={closed ? setTz : edit(setTz)} label={t("Times shown in")} />
  );
  const emailField = (
    <label className="inline-field email-field">
      <span>{t("Email address")}</span>
      <input
        ref={emailRef}
        type="email"
        value={email}
        placeholder={t("Optional")}
        autoComplete="email"
        aria-invalid={emailTouched && invalidEmail}
        aria-describedby="email-help"
        onBlur={() => setEmailTouched(true)}
        onChange={(e) => { emailEdited.current = true; edit(setEmail)(e.target.value); }}
      />
      <small id="email-help" className={emailTouched && invalidEmail ? "error-text" : "muted"} aria-live="polite">
        {emailTouched && invalidEmail ? t("Use name@example.com or leave blank.") : t("Only the organizer can see your email.")}
      </small>
    </label>
  );
  const fillBox = (
      <div className="fill-box">
        <ScheduleFill
          hideSetup
          slots={meta.slots}
          selected={selected}
          maybe={maybe}
          onFill={(next, nextMaybe) => {
            setSelected(next);
            setMaybe(nextMaybe);
            setDirty(true);
          }}
        />
        <CalendarImport
          slots={meta.slots}
          granularityMin={meta.granularityMin}
          tz={meta.organizerTz}
          weekly={meta.dateMode === "weekly"}
          selected={selected}
          maybe={maybe}
          onFill={(next, nextMaybe) => {
            setSelected(next);
            setMaybe(nextMaybe);
            setDirty(true);
          }}
        />
      </div>
  );
  const noTimes = (
      <label className="no-times">
        <input type="checkbox" checked={none} onChange={(e) => {
          edit(setNone)(e.target.checked);
          if (e.target.checked && !codename.trim()) nameRef.current?.focus();
        }} />
        <span>{t("None of these times work for me")}</span>
      </label>
  );
  const board = (mode?: "mine" | "group") => (
    <AvailabilityBoard
      slots={meta.slots}
      granularityMin={meta.granularityMin}
      tz={tz}
      weekdayOnly={meta.dateMode === "weekly"}
      selected={selected}
      maybe={maybe}
      onChange={(next, nextMaybe) => {
        if (closed) return;
        setSelected(next);
        if (nextMaybe) setMaybe(nextMaybe);
        setDirty(true);
      }}
      editable={mode ? mode === "mine" && !closed : !closed}
      paintOnly={mode === "mine"}
      participants={participants}
      myId={pid}
      nameOf={nameOf}
      focusMs={focusMs}
      onFocusSlot={setFocusMs}
    />
  );
  const cards = (
    <>
      {focusMs !== null && (
        <div className="card side-card">
          <div className="eyebrow">{t("Who’s available")}</div>
          <div className="side-title">{formatSlot(focusMs, tz, meta.dateMode === "weekly")}</div>
          <div className="side-sub">
            {t("{n} of {total} free", { n: everyone.filter((p) => p.slots.has(focusMs)).length, total: everyone.length })}
          </div>
          <DayBand
            startMs={focusMs}
            people={everyone.map((p) => ({
              id: p.id,
              name: p.name,
              tz: p.tz,
              away: !p.slots.has(focusMs) && !p.maybe.has(focusMs),
              color: p.isMe ? "var(--inverse)" : undefined,
            }))}
          />
          <ul className="people">
            {everyone.map((p) => {
              const free = p.slots.has(focusMs);
              const ifNeeded = !free && p.maybe.has(focusMs);
              const local = DateTime.fromMillis(focusMs, { zone: p.tz });
              const sameZone = p.tz === tz;
              const comfort = windowComfort(focusMs, focusMs + meta.granularityMin * 60_000, p.tz);
              return (
                <li key={p.id}>
                  <span className="avatar" style={p.isMe ? { background: "var(--inverse)", color: "var(--on-inverse)" } : { background: avatarColor(p.id) }}>
                    {initial(p.name)}
                  </span>
                  <span className="people-main">
                    <span className="people-name">{p.name}</span>
                    <span className="people-sub">
                      {sameZone
                        ? t("Same time zone as you")
                        : t("{time} in {city}", { time: local.toFormat("h:mm a ccc"), city: p.city })}
                      {comfort !== "day" && (
                        <span className={`comfort comfort-${comfort}`}>
                          {comfort === "night" && <Icon name="moon" size={12} />}
                          {comfortLabel(focusMs, p.tz, comfort)}
                        </span>
                      )}
                    </span>
                  </span>
                  <span className={`badge ${free ? "badge-ok" : ifNeeded ? "badge-brand" : "badge-muted"}`}>
                    {free ? t("Free") : ifNeeded ? t("If needed") : t("Busy")}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {finalSessions.length === 0 && <div className="card side-card">
        <div className="eyebrow">{t("Best 1-hour slot so far")}</div>
        {best ? (
          <>
            <div className="side-title">{formatRange(best.startMs, best.endMs, tz, meta.dateMode === "weekly")}</div>
            <div className="bar">
              <span style={{ width: `${(best.freeIds.length / Math.max(everyone.length, 1)) * 100}%` }} />
            </div>
            <div className="side-sub">
              {t("{n} of {total} people free", { n: best.freeIds.length, total: everyone.length })}
            </div>
          </>
        ) : (
          <div className="side-sub">{t("No overlap yet. It shows up as people mark their times.")}</div>
        )}
      </div>}

      <div className="card side-card">
        <div className="eyebrow">{t("Responded · {n}", { n: everyone.length })}</div>
        {everyone.length === 0 ? (
          <div className="side-sub">{t("Nobody yet. You could be first.")}</div>
        ) : (
          <ul className="people">
            {everyone.map((p) => (
              <li key={p.id}>
                <span className="avatar" style={p.isMe ? { background: "var(--inverse)", color: "var(--on-inverse)" } : { background: avatarColor(p.id) }}>
                  {initial(p.name)}
                </span>
                <span className="people-name people-main">{p.name}</span>
                <span className="people-sub">{p.city}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );

  if (nativeUI.Reply) return (
    <nativeUI.Reply view={{
      title: meta.title || t("When are you free?"), closed, host: meta.organizerName, hostId: meta.organizerUid,
      dates: datesLabel, weekly: meta.dateMode === "weekly", replies: respondedCount, deadline: meta.deadline, deadlinePassed,
      manage: organizerToken ? `/o/${pollId}?k=${organizerToken}` : undefined,
      outcome, decided: finalSessions.length > 0, name: codename.trim(), city: myCity, email: email.trim(),
      nameField, zoneField, emailField, status,
      missing: !hasAnswer ? undefined : !codename.trim() ? "name" : dirty && invalidEmail ? "email" : undefined,
      retry: saveState === "error" && !dirty ? () => setDirty(true) : undefined,
      saved: saveState === "saved" && !dirty, fillBox, none,
      setNone: hasTimes ? undefined : edit(setNone),
      mine: board("mine"), group: board("group"), cards, toast: node,
    }} />
  );

  const floating = offscreen && (status.tone === "warn" || status.tone === "busy" || recent);
  return (
    <div>
      {node}
      {organizerToken && (
        <div className="notice notice-info notice-row">
          <span>{t("This is what your guests see. To add your own times, go back to your organizer page.")}</span>
          <Link className="btn btn-sm" to={`/o/${pollId}?k=${organizerToken}`}>
            {t("Back to my organizer page")} <Icon name="arrowRight" size={14} />
          </Link>
        </div>
      )}
      <div className="page-head">
        <div className="invited-by">
          {meta.organizerName ? (
            <span className="avatar avatar-sm" aria-hidden="true" style={{ background: avatarColor(meta.organizerUid) }}>
              {initial(meta.organizerName)}
            </span>
          ) : <Icon name="calendar" size={18} />}
          <span>{meta.organizerName ? t("{name} invited you", { name: meta.organizerName }) : t("Meeting invitation")}</span>
        </div>
        <h1 className="page-title">{meta.title || t("When are you free?")}</h1>
        <p className="page-sub">
          {datesLabel}
          {datesLabel ? " · " : ""}
          {t(respondedCount === 1 ? "1 person has responded" : "{n} people have responded", { n: respondedCount })}
          {!closed && meta.deadline && (
            <>
              {" · "}
              <span className={deadlinePassed ? "deadline passed" : "deadline"}>
                {t(deadlinePassed ? "Deadline was {date}" : "Please respond by {date}", {
                  date: DateTime.fromISO(meta.deadline).toFormat("cccc, LLL d"),
                })}
              </span>
            </>
          )}
        </p>
      </div>

      {outcome}

      <div className="identity-bar">
        {!closed && nameField}
        <div className="inline-tz">
          {zoneField}
        </div>
        {!closed && (
          <>
            {emailField}
            <div ref={saveSlot} className="save-slot">
              <div className={`save-pill ${status.tone}${floating ? " floating" : ""}`} role="status">
                <span className="dot" />
                {dirty && hasAnswer && (invalidEmail || !codename.trim()) ? (
                  <button type="button" className="link-btn" onClick={() => (invalidEmail ? emailRef : nameRef).current?.focus()}>
                    {status.text}
                  </button>
                ) : status.text}
                {saveState === "error" && !dirty && (
                  <button type="button" className="link-btn" onClick={() => setDirty(true)}>
                    {t("Try again")}
                  </button>
                )}
              </div>
            </div>
          </>
        )}
      </div>

      <div className="poll-layout">
        <section className="card poll-main">
          {!closed && fillBox}
          {!closed && !hasTimes && noTimes}
          {board()}
        </section>

        <aside className="poll-side">
          {cards}
        </aside>
      </div>
    </div>
  );
}
