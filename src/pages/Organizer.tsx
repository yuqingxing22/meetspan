import Dialog from "../components/Dialog";
import ConfirmTime from "../components/ConfirmTime";
import { firstWeekStarts, schedulableSlots, seriesNote, sessionsInFirstWeek } from "../lib/repeat";
import ConnectionNotice from "../components/ConnectionNotice";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { DateTime } from "luxon";
import AvailabilityBoard from "../components/AvailabilityBoard";
import ResultPanel from "../components/ResultPanel";
import EmailModal from "../components/EmailModal";
import Icon from "../components/Icon";
import DayBand from "../components/DayBand";
import Confetti from "../components/Confetti";
import CountUp from "../components/CountUp";
import { canShare, inviteLink, shareLink, reducedMotion, success, tap } from "../lib/native";
import InviteQR from "../components/InviteQR";
import EditPollModal from "../components/EditPollModal";
import DeletePollModal from "../components/DeletePollModal";
import ClosePollModal from "../components/ClosePollModal";
import ScheduleFill from "../components/ScheduleFill";
import CalendarImport from "../components/CalendarImport";
import CommonTimes from "../components/CommonTimes";
import {
  closePoll,
  finalizePoll,
  updatePoll,
  reopenPoll,
  subscribeEmails,
  replyId,
  saveReply, type ReplyDraft,
  verifyAdmin,
} from "../lib/poll";
import {
  loadAdminToken,
  loadParticipant,
  loadSeenReplies,
  removeMyPoll,
  saveAdminToken,
  saveSeenReplies,
} from "../lib/adminStore";
import { useReplySync } from "../lib/useReplySync";
import { computeSchedule, type Session } from "../lib/overlap";
import { formatRange, formatSlot, tzInfo } from "../lib/slots";
import { addSessionsToCalendar } from "../lib/nativeCalendar";
import { commonWindows } from "../lib/best";
import { confirmedTiming, finalizedSessions, sameTimes, sessionAt } from "../lib/finalized";
import { mergeSessions } from "../lib/ranges";
import { avatarColor, initial } from "../lib/avatar";
import { draftKey, queueSave, useFlushOnLeave } from "../lib/autosave";
import { connect, currentUid, isFirebaseConfigured } from "../firebase";
import { deletePoll, mailerEnabled } from "../lib/mailer";
import { useAuthState } from "../lib/useAuthState";
import { usePollData, useSavedPoll } from "../lib/usePollData";
import { deadlinePassed as isPast, waitingOn as notAnswered } from "../lib/progress";
import { copyText, useToast } from "../lib/useToast";
import { MEETING_TYPES } from "../lib/types";
import type { MeetingType, ParticipantEmail } from "../lib/types";
import waitArt from "../assets/illustrations/wait-in-line.svg";
import { getLang, joinNames, t } from "../lib/i18n";
import { pollDatesLabel, pollHoursLabel } from "../lib/pollLabel";
import { meetingService } from "../lib/meetingLink";
import { usePrefs } from "../lib/prefs";
import { nativeUI } from "../lib/nativeUI";

const DURATIONS = [
  { min: 30, label: "30 min" },
  { min: 60, label: "1 hr" },
  { min: 90, label: "1.5 hr" },
  { min: 120, label: "2 hr" },
];

/** Setup progress shown beside the organizer's "my times" view. */
function SetupRail({ hasMine, onDashboard }: { hasMine: boolean; onDashboard: () => void }) {
  return (
    <nav className="setup-rail" aria-label={t("Setup steps")}>
      <ol>
        <li className="done">
          <span className="step-dot">
            <Icon name="check" size={14} strokeWidth={3} />
          </span>
          <span className="step-text">
            <b>{t("Poll created")}</b>
            <span>{t("Copy the invite link above and send it to your guests.")}</span>
          </span>
        </li>
        <li className={`current${hasMine ? " done" : ""}`} aria-current="step">
          <span className="step-dot">
            {hasMine ? <Icon name="check" size={14} strokeWidth={3} /> : 2}
          </span>
          <span className="step-text">
            <b>
              <span className="hide-narrow">{t("Add your own times")}</span>
              <span className="only-narrow-inline">{t("My times")}</span>
            </b>
            <span>{hasMine ? t("Saved. Keep adjusting until it's right.") : t("Optional. Mark them in the grid.")}</span>
          </span>
        </li>
        <li>
          <span className="step-dot">3</span>
          <span className="step-text">
            <button type="button" className="rail-link" onClick={onDashboard}>
              <span className="hide-narrow">{t("See the dashboard")}</span>
              <span className="only-narrow-inline">{t("Dashboard")}</span>
              <Icon name="arrowRight" size={14} />
            </button>
            <span>{t("Compare suggested times as replies come in.")}</span>
          </span>
        </li>
      </ol>
    </nav>
  );
}

// Remount per poll so switching polls (e.g. from "Your polls") never carries
// one poll's state into another.
export default function OrganizerRoute() {
  const { pollId = "" } = useParams();
  return <Organizer key={pollId} />;
}

function Organizer() {
  const { pollId = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const { show, node } = useToast();
  const auth = useAuthState();
  const uid = auth !== "loading" && auth !== "error" ? auth : null;

  const token = params.get("k") ?? loadAdminToken(pollId);

  const { meta, setMeta, participants, participantsLoaded, readError, attempt, retry } = usePollData(pollId, uid);
  const managementToken = meta && meta.organizerUid !== uid ? token ?? undefined : undefined;
  const [emails, setEmails] = useState<ParticipantEmail[]>([]);
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);

  const [meetingName, setMeetingName] = useState("");
  const [durationMin, setDurationMin] = useState(60);
  const [sessionsPerWeek, setSessionsPerWeek] = useState(1);
  const [type, setType] = useState<MeetingType>("team");
  // One of the organizer's own email templates, chosen in "Meeting type".
  const [templateId, setTemplateId] = useState<string | null>(null);
  const { templates: allTemplates } = usePrefs();
  const templates = allTemplates.filter((x) => !x.builtin);

  const [updatingRequired, setUpdatingRequired] = useState(false);
  const [review, setReview] = useState<Session[] | null>(null);
  const seeded = useRef(false);
  const [hoverSessions, setHoverSessions] = useState<Session[] | null>(null);
  const [showEmail, setShowEmail] = useState(false);
  const [copied, setCopied] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [closeOpen, setCloseOpen] = useState(false);
  const [closeFailed, setCloseFailed] = useState(false);
  const [closing, setClosing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleted, setDeleted] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  // Start times ticked in the "all times everyone can make it" list.
  const [picks, setPicks] = useState<number[]>([]);
  // Ticked times sent as choices (more than the meetings per week), not locked in.
  const [optionSessions, setOptionSessions] = useState<Session[] | null>(null);
  // Replies seen on the last visit (-1: first visit), to point out the new ones.
  const seenAtOpen = useRef(loadSeenReplies(pollId));
  const [freshDismissed, setFreshDismissed] = useState(false);
  // Set when a time is picked in this visit, for the one-time celebration.
  const [justLocked, setJustLocked] = useState(false);
  const stopWaiting = useRef<() => void>();
  useEffect(() => () => stopWaiting.current?.(), []);

  // The organizer's own availability — stored as a participant so it counts in
  // the overlap and the computed schedule, just like everyone else.
  const stored = useMemo(() => loadParticipant(pollId), [pollId]);
  const [myId, setMyId] = useState(stored?.id ?? "");
  const [mySelected, setMySelected] = useState<Set<number>>(new Set());
  const [myMaybe, setMyMaybe] = useState<Set<number>>(new Set());
  const [availDirty, setAvailDirty] = useState(false);
  const [savingAvail, setSavingAvail] = useState(false);
  const [availError, setAvailError] = useState(false);

  useEffect(() => {
    if (!isFirebaseConfigured || !pollId || !uid) return;
    // Only the organizer's uid can read this; others get an empty list.
    return subscribeEmails(pollId, setEmails);
  }, [pollId, uid, attempt]);

  // Verify the admin token against the stored hash whenever meta loads.
  useEffect(() => {
    if (!meta) return;
    let alive = true;
    // The poll's creator (same uid, e.g. signed in with Google on another
    // device) is the organizer even without the secret link.
    verifyAdmin(meta, token).then(
      (ok) => {
        if (!alive) return;
        if (ok && token && uid && currentUid() === uid) {
          saveAdminToken(pollId, token);
          if (params.has("k") && loadAdminToken(pollId) === token) {
            const next = new URLSearchParams(params);
            next.delete("k");
            setParams(next, { replace: true });
          }
        }
        setIsAdmin(ok || (!!uid && meta.organizerUid === uid));
      }
    );
    if (!seeded.current) {
      seeded.current = true;
      setMeetingName(meta.finalized?.meetingName || meta.title);
      if (meta.finalized) {
        setDurationMin(meta.finalized.durationMin);
        setSessionsPerWeek(meta.dateMode === "weekly" ? meta.finalized.sessionsPerWeek : 1);
        setType(meta.finalized.type);
        setTemplateId(meta.finalized.templateId ?? null);
      }
    }
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meta, token, uid]);

  const replyKey = draftKey(uid, "reply." + pollId);
  useFlushOnLeave(replyKey);
  useReplySync(participants, {
    uid, id: myId, key: replyKey, ready: participantsLoaded && !!meta && !!isAdmin,
    open: meta?.status === "open", editing: availDirty || savingAvail || availError,
  }, ({ pending, answer }) => {
    setMyId(answer?.id ?? "");
    if (!answer) return;
    setMySelected(new Set(answer.selectedSlots));
    setMyMaybe(new Set(answer.maybeSlots ?? []));
    if (pending) {
      setAvailError(pending.failed);
      setAvailDirty(!pending.failed);
    }
  });

  // Remember how many replies the organizer has now seen (the home page counts from here).
  useEffect(() => {
    if (participantsLoaded && isAdmin) saveSeenReplies(pollId, participants.length);
  }, [participantsLoaded, isAdmin, participants.length, pollId]);

  useEffect(() => {
    if (!availDirty || !meta || !uid || !isAdmin || meta.status !== "open") return;
    const id = replyId(participants, uid, myId);
    setMyId(id);
    setSavingAvail(true);
    setAvailDirty(false);
    setAvailError(false);
    const codename = participants.find(p => p.id === id)?.codename || stored?.codename || meta.organizerName || t("Organizer");
    queueSave<ReplyDraft>(replyKey, {
      id, codename, tz: meta.organizerTz, ownerUid: uid,
      selectedSlots: [...mySelected], maybeSlots: [...myMaybe], updatedAt: Date.now(),
    }, (draft) => saveReply(pollId, draft), (ok) => {
      setAvailError(!ok);
      setSavingAvail(false);
    });
  }, [availDirty, mySelected, myMaybe, myId, uid, isAdmin, meta, stored, replyKey, pollId, participants]);

  const nameById = useMemo(() => {
    const m = new Map<string, string>();
    participants.forEach((p) => m.set(p.id, p.codename));
    return m;
  }, [participants]);
  const nameOf = (id: string) => nameById.get(id) ?? t("Someone");

  // Responses from people other than the organizer. The organizer's own
  // times count toward the overlap, but they don't make the poll "answered":
  // until someone else replies, the page stays in its waiting state.
  const othersCount = participants.filter(
    (p) => p.id !== myId && (!uid || p.ownerUid !== uid)
  ).length;

  // Best times update live as people respond.
  const lang = getLang();
  const eligible = useMemo(() => meta ? schedulableSlots(meta) : [], [meta]);
  const movedStarts = useMemo(() => meta ? firstWeekStarts(meta, eligible) : undefined, [meta, eligible]);
  const result = useMemo(() => {
    if (!meta || participants.length === 0) return null;
    return computeSchedule({
      slots: eligible,
      firstWeekStarts: movedStarts,
      organizerTz: meta.organizerTz,
      granularityMin: meta.granularityMin,
      participants: participants.map((p) => ({
        id: p.id,
        selectedSlots: p.selectedSlots,
        maybeSlots: p.maybeSlots,
        tz: p.tz,
      })),
      durationMin,
      sessionsPerWeek,
      required: meta.requiredIds,
    });
  }, [meta, eligible, movedStarts, participants, durationMin, sessionsPerWeek, lang]);

  // Every window (at this meeting length) where all respondents are free.
  const common = useMemo(() => {
    if (!meta || participants.length === 0) return [];
    const k = Math.max(1, Math.ceil(durationMin / meta.granularityMin));
    return commonWindows(
      eligible,
      meta.granularityMin,
      participants.map((p) => ({ id: p.id, slots: new Set(p.selectedSlots) })),
      k,
      durationMin
    );
  }, [meta, eligible, participants, durationMin]);

  // Clear suggestions and selections together when their inputs change.
  useEffect(() => {
    setPicks([]);
    setHoverSessions(null);
  }, [common, durationMin, sessionsPerWeek]);

  const waiting = auth === "loading" || (auth !== "error" && (meta === undefined || (!!meta && !participantsLoaded)));
  const saved = useSavedPoll(pollId, uid, waiting, auth === "error" || (readError && meta !== null));

  if (!isFirebaseConfigured) {
    return <p className="muted">{t("This feature is unavailable until setup is complete.")}</p>;
  }
  if (saved && nativeUI.Saved) return <nativeUI.Saved copy={saved} retry={auth === "error" ? () => void connect() : retry} />;
  if (waiting && !readError && nativeUI.Opening) return <nativeUI.Opening pollId={pollId} uid={uid} />;
  if (auth === "error") return <ConnectionNotice />;
  if (auth === "loading") return <p className="muted">{t("Connecting…")}</p>;
  if (readError && meta !== null) return (
    <ConnectionNotice onRetry={retry} />
  );
  if (meta === undefined || (meta && !participantsLoaded)) return <p className="muted">{t("Loading…")}</p>;
  if (deleted)
    return (
      <div className="card state-card">
        <h2>{t("Poll deleted")}</h2>
        <p className="hint">{t("The poll, its replies and any email addresses are gone.")}</p>
        <Link to="/new" className="btn btn-primary">
          {t("Create a new poll")}
        </Link>
      </div>
    );
  if (meta === null)
    return (
      <div className="card state-card">
        <h2>{t("Poll not found")}</h2>
        <p className="hint">{t("This link may be wrong or the poll was removed.")}</p>
        <Link className="btn btn-primary" to="/">{t("Back to home")}</Link>
      </div>
    );

  const lockedSessions = finalizedSessions(meta, participants);
  const lockedDuration = meta.finalized?.durationMin ?? durationMin;
  const displaySessions = sessionsInFirstWeek(meta, lockedSessions);

  const pickedSessions = picks
    .filter((ms) => common.some((w) => w.startMs === ms))
    .sort((a, b) => a - b)
    .map((ms) => sessionAt(ms, durationMin, meta, participants));
  // More ticks than meetings per week means "let people choose", not "meet at all of these".
  const asOptions = pickedSessions.length > Math.max(1, sessionsPerWeek);
  const lockedStarts = new Set(lockedSessions.map((s) => s.startMs));

  // Back-to-back ticked times go out as one option in the email.
  const optionCount = mergeSessions(pickedSessions, meta.granularityMin * 60_000).length;

  // Outline the previewed (hovered) option, else the ticked ones, else the
  // locked-in time.
  const outlined = hoverSessions ?? (pickedSessions.length > 0 ? pickedSessions : lockedSessions);
  const highlight = new Set<number>();
  const step = meta.granularityMin * 60_000;
  for (const s of outlined) {
    for (let t = s.startMs; t < s.endMs; t += step) highlight.add(t);
  }

  function onUse(sessions: Session[]) {
    if (sameTimes(sessions, lockedSessions)) setShowEmail(true);
    else setReview(sessions);
  }

  async function confirmTime() {
    if (!review || !meta || !isAdmin) throw new Error("No time to confirm");
    const finalized = {
      meetingName: meetingName.trim() || meta.title || t("Our meeting"),
      ...confirmedTiming(review),
      type,
      ...(templateId ? { templateId } : {}),
    };
    await finalizePoll(pollId, finalized, managementToken);
    setMeta((current) => current && { ...current, finalized });
    setDurationMin(finalized.durationMin);
    if (meta.dateMode === "weekly") setSessionsPerWeek(finalized.sessionsPerWeek);
    setPicks([]);
    setReview(null);
    setJustLocked(true);
    success();
    if (!nativeUI.Poll || reducedMotion()) return setShowEmail(true);
    // In the app the time lands on its card first; telling everyone comes a moment later,
    // unless a hand is already busy with something else. The card has a button for it too.
    window.scrollTo({ top: 0, behavior: "smooth" });
    const stop = () => {
      window.clearTimeout(timer);
      for (const type of ["pointerdown", "keydown"]) window.removeEventListener(type, stop, true);
    };
    const timer = window.setTimeout(() => {
      stop();
      setShowEmail(true);
    }, 1200);
    for (const type of ["pointerdown", "keydown"]) window.addEventListener(type, stop, true);
    stopWaiting.current = stop;
  }

  const invite = inviteLink(pollId);
  async function copyInvite() {
    if (!(await copyText(invite))) {
      show(t("Couldn’t copy the link. Check clipboard permissions and try again."));
      return;
    }
    setCopied(true);
    tap();
    window.setTimeout(() => setCopied(false), 1600);
  }

  async function share() {
    tap();
    await shareLink({
      title: meta!.title || t("Meeting poll"),
      text: t("Choose the times you’re free in your own time zone. No sign-up needed."),
      url: invite,
    });
  }
  function toggleOpen() {
    if (open) setCloseOpen(true);
    else reopenPoll(pollId, managementToken)
      .then(() => show(t("Poll reopened")))
      .catch(() => show(t("Couldn’t update the poll. Check your connection and try again.")));
  }
  function askDelete() {
    setDeleteError(null);
    setDeleteOpen(true);
  }

  const open = meta.status === "open";
  const canEdit = !!isAdmin && open;
  // Two views of one poll: "times" (the organizer marks their own
  // availability) and the dashboard (results). Kept in the URL so reloads and
  // the back button behave.
  const view: "times" | "dashboard" =
    params.get("view") === "times" && isAdmin !== false && open ? "times" : "dashboard";
  function go(v: "times" | "dashboard") {
    const next = new URLSearchParams(params);
    if (v === "times") next.set("view", "times");
    else next.delete("view");
    setParams(next);
    // The app keeps each screen's own place.
    if (!nativeUI.Poll) window.scrollTo({ top: 0 });
  }
  const hasTimes = mySelected.size > 0 || myMaybe.size > 0;
  const timesSaved = !!myId && hasTimes && !savingAvail && !availDirty && !availError;
  const saveLabel = savingAvail || availDirty ? t("Saving…") : timesSaved ? t("Your times are saved") : "";
  const zone = tzInfo(meta.organizerTz);
  const hoursLabel = pollHoursLabel(meta);
  const datesLabel = pollDatesLabel(meta);

  // Header stats.
  const zones = Array.from(new Set(participants.map((p) => p.tz)));
  const offsets = zones
    .map((z) => ({ z, off: DateTime.now().setZone(z).offset }))
    .sort((a, b) => a.off - b.off);
  const spanHours = offsets.length > 1 ? (offsets[offsets.length - 1].off - offsets[0].off) / 60 : 0;
  const topStat = result?.stats.reduce(
    (best, s) => (s.count > best.count ? s : best),
    { ms: 0, count: 0, available: [] as string[] }
  );

  const deadlinePassed = isPast(meta);
  const requiredIds = meta.requiredIds ?? [];
  const waitingOn = notAnswered(meta, participants);

  // New since the last visit: the people who answered most recently.
  const freshCount =
    participantsLoaded && isAdmin && seenAtOpen.current >= 0
      ? Math.max(0, participants.length - seenAtOpen.current)
      : 0;
  const freshNames = [...participants]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, freshCount)
    .map((p) => p.codename);

  /** A nudge for people who haven't answered: the share sheet where there is one, else the clipboard. */
  async function remind() {
    const name = meta!.title || t("our meeting");
    const text = meta!.deadline
      ? t("Reminder: please add your times for {title} by {date}.", {
          title: name,
          date: DateTime.fromISO(meta!.deadline).toFormat("cccc, LLL d"),
        })
      : t("Reminder: please add your times for {title}.", { title: name });
    tap();
    if (canShare && (await shareLink({ title: name, text, url: invite }))) return;
    const ok = await copyText(`${text}\n${invite}`);
    show(ok ? t("Reminder copied. Paste it into your group chat or email.") : t("Couldn’t copy the reminder. Check clipboard permissions and try again."));
  }

  function toggleRequired(id: string) {
    const next = requiredIds.includes(id)
      ? requiredIds.filter((x) => x !== id)
      : [...requiredIds, id];
    setUpdatingRequired(true);
    updatePoll(pollId, { requiredIds: next }, managementToken)
      .catch(() => show(t("Couldn’t update the poll. Check your connection and try again.")))
      .finally(() => setUpdatingRequired(false));
  }

  const peopleCard =
    participants.length > 0 || waitingOn.length > 0 ? (
      <div className="card people-card">
        <div className="results-head">
          <h2>{t("People")}</h2>
          {(meta.expected?.length ?? 0) > 0 && (
            <span className="muted small">
              {t("{n} of {total} expected", { n: meta.expected!.length - waitingOn.length, total: meta.expected!.length })}
            </span>
          )}
        </div>
        {canEdit && participants.length > 1 && (
          <p className="hint">{t("Mark who must attend. Suggested times will always include them.")}</p>
        )}
        <ul className="people">
          {participants.map((p) => {
            const req = requiredIds.includes(p.id);
            return (
              <li key={p.id}>
                <span className="avatar" style={{ background: avatarColor(p.id) }}>
                  {initial(p.codename)}
                </span>
                <span className="people-main">
                  <span className="people-name" title={p.codename}>{p.codename}</span>
                  <span className="people-sub">{tzInfo(p.tz).city}</span>
                  {!p.selectedSlots.length && !p.maybeSlots?.length && (
                    <span className="people-sub unavailable">{t("No times work")}</span>
                  )}
                </span>
                {canEdit ? (
                  <button
                    type="button"
                    className={`req-toggle${req ? " on" : ""}`}
                    aria-pressed={req}
                    aria-label={t("Require {name} to attend", { name: p.codename })}
                    disabled={updatingRequired}
                    onClick={() => toggleRequired(p.id)}
                  >
                    {req ? t("Must attend") : t("Optional")}
                  </button>
                ) : (
                  req && <span className="badge badge-brand">{t("Must attend")}</span>
                )}
              </li>
            );
          })}
        </ul>
        {waitingOn.length > 0 && (
          <div className="waiting-on">
            <span className="field-label">{t("Still waiting on")}</span>
            <div className="chips chips-sm">
              {waitingOn.map((n) => (
                <span key={n} className="chip chip-static">
                  {n}
                </span>
              ))}
            </div>
          </div>
        )}
        {canEdit && (
          <button type="button" className="btn btn-sm remind-btn" onClick={() => void remind()}>
            <Icon name="bell" /> {t("Share a reminder")}
          </button>
        )}
      </div>
    ) : null;

  const lockedLabel = displaySessions
    .map((s) => formatRange(s.startMs, s.endMs, meta.organizerTz))
    .join(" · ");
  const notices = (
    <>
      {isAdmin === false && (
        <div className="notice notice-warn">
          {t("You're viewing without the organizer key, so controls are disabled. Open your private organizer link to manage this poll.")}
        </div>
      )}

      {freshCount > 0 && !freshDismissed && (
        <div className="notice notice-info fresh-note" role="status">
          <span className="fresh-badge">{t("+{n} new", { n: freshCount })}</span>
          <span>
            {t("{names} replied since your last visit.", { names: joinNames(freshNames) })}
          </span>
          <button type="button" className="icon-btn icon-btn-quiet" aria-label={t("Dismiss")} onClick={() => setFreshDismissed(true)}>
            <Icon name="x" size={14} />
          </button>
        </div>
      )}
    </>
  );
  const saveError = availError && !availDirty && canEdit && (
    <div className="notice notice-warn notice-row" role="alert">
      <span>{t("Couldn’t save your availability. Your changes are still on this page.")}</span>
      <button type="button" className="btn btn-sm" onClick={() => setAvailDirty(true)}>
        {t("Try again")}
      </button>
    </div>
  );
  const fillBox = (
    <div className="fill-box">
      <ScheduleFill
        slots={meta.slots}
        selected={mySelected}
        maybe={myMaybe}
        onFill={(next, nextMaybe) => {
          setMySelected(next);
          setMyMaybe(nextMaybe);
          setAvailDirty(true);
        }}
      />
      <CalendarImport
        slots={meta.slots}
        granularityMin={meta.granularityMin}
        tz={meta.organizerTz}
        weekly={meta.dateMode === "weekly"}
        selected={mySelected}
        maybe={myMaybe}
        onFill={(next, nextMaybe) => {
          setMySelected(next);
          setMyMaybe(nextMaybe);
          setAvailDirty(true);
        }}
      />
    </div>
  );
  const myBoard = (
    <AvailabilityBoard
      slots={meta.slots}
      granularityMin={meta.granularityMin}
      tz={meta.organizerTz}
      weekdayOnly={meta.dateMode === "weekly"}
      selected={mySelected}
      maybe={myMaybe}
      onChange={(next, nextMaybe) => {
        if (!canEdit) return;
        setMySelected(next);
        if (nextMaybe) setMyMaybe(nextMaybe);
        setAvailDirty(true);
      }}
      editable={canEdit}
      paintOnly
      participants={participants}
      myId={myId}
      nameOf={nameOf}
    />
  );
  const everyone = (
    <AvailabilityBoard
      slots={meta.slots}
      granularityMin={meta.granularityMin}
      tz={meta.organizerTz}
      weekdayOnly={meta.dateMode === "weekly"}
      selected={mySelected}
      onChange={() => {}}
      editable={false}
      participants={participants}
      myId={myId}
      nameOf={nameOf}
      highlight={highlight}
    />
  );
  const meetingDetails = (
      <div className={nativeUI.Poll ? "details-form" : "row"}>
        <label className="field">
          <span className="field-label">{t("Meeting name")}</span>
          <input
            type="text"
            value={meetingName}
            placeholder={t("e.g. Research sync")}
            onChange={(e) => setMeetingName(e.target.value)}
          />
        </label>
        <label className="field">
          <span className="field-label">{t("Sessions per week")}</span>
          <select
            value={sessionsPerWeek}
            onChange={(e) => setSessionsPerWeek(Number(e.target.value))}
          >
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>
                {n === 1 ? t("Once") : t("{n} times", { n })}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field-label">{t("Meeting type")}</span>
          <select
            value={templateId && templates.some((x) => x.id === templateId) ? `custom:${templateId}` : type}
            onChange={(e) => {
              const v = e.target.value;
              if (v.startsWith("custom:")) setTemplateId(v.slice(7));
              else {
                setTemplateId(null);
                setType(v as MeetingType);
              }
            }}
          >
            <optgroup label={t("Built in")}>
              {MEETING_TYPES.map((mt) => (
                <option key={mt.value} value={mt.value}>
                  {allTemplates.find((x) => x.builtin === mt.value)?.name || t(mt.label)}
                </option>
              ))}
            </optgroup>
            {templates.length > 0 && (
              <optgroup label={t("My templates")}>
                {templates.map((x) => (
                  <option key={x.id} value={`custom:${x.id}`}>
                    {x.name || t("Untitled template")}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </label>
      </div>
  );
  const chooseTimes = isAdmin ? onUse : () => show(t("Open your private organizer link to pick a time"));
  const suggestions = result && (
    <ResultPanel
      result={result}
      meta={meta}
      participants={participants}
      nameOf={nameOf}
      onUse={chooseTimes}
      onHover={setHoverSessions}
      confirmed={lockedSessions}
    />
  );
  const allTimes = result && (common.length > 0 || result.kind === "ok") && (
    <CommonTimes
      meta={meta}
      firstWeekStarts={movedStarts}
      participants={participants}
      common={common}
      durationMin={durationMin}
      durationLabel={t(DURATIONS.find((d) => d.min === durationMin)?.label ?? `${durationMin} min`)}
      sessionsPerWeek={sessionsPerWeek}
      picks={picks}
      onPicks={setPicks}
      lockedStarts={lockedStarts}
      onHover={setHoverSessions}
      onUse={(ms) => chooseTimes([sessionAt(ms, durationMin, meta, participants)])}
      send={{
        disabled: pickedSessions.length === 0,
        email: asOptions,
        run: () => asOptions && isAdmin ? setOptionSessions(pickedSessions) : chooseTimes(pickedSessions),
        label: pickedSessions.length === 0
          ? t("Tick the times you want")
          : asOptions
          ? optionCount === 1
            ? t("Email this time window as an option")
            : t("Email these {n} times as options", { n: optionCount })
          : t(pickedSessions.length === 1 ? "Review this time" : "Review {n} selected times", {
              n: pickedSessions.length,
            }),
      }}
    />
  );
  const lockedBand = displaySessions.length > 0 && participants.length > 1 && (
    <DayBand
      compact
      startMs={displaySessions[0].startMs}
      people={participants.map((p) => ({
        id: p.id,
        name: p.codename,
        tz: p.tz,
        away: displaySessions[0].missing.includes(p.id),
      }))}
    />
  );
  const Notify: NonNullable<typeof nativeUI.Tell> = nativeUI.Tell ?? EmailModal;
  const dialogs = (
    <>
      {qrOpen && (
        <Dialog title={t("QR code for the invite link")} className="modal-narrow invite-dialog" onClose={() => setQrOpen(false)}>
          <InviteQR url={invite} title={meta.title} />
        </Dialog>
      )}
      {review && (
        <ConfirmTime
          name={meetingName.trim() || meta.title || t("Our meeting")}
          sessions={review}
          participants={participants}
          meta={meta}
          onClose={() => setReview(null)}
          onConfirm={confirmTime}
        />
      )}
      {closeOpen && (
        <ClosePollModal
          title={meta.title}
          busy={closing}
          failed={closeFailed}
          onCancel={() => { setCloseFailed(false); setCloseOpen(false); }}
          onConfirm={async () => {
            setCloseFailed(false);
            setClosing(true);
            try {
              await closePoll(pollId, managementToken);
              setCloseOpen(false);
              show(t("Poll closed. Guests can no longer change their answers."));
            } catch {
              setCloseFailed(true);
            } finally {
              setClosing(false);
            }
          }}
        />
      )}
      {deleteOpen && (
        <DeletePollModal
          title={meta.title}
          busy={deleting}
          error={deleteError}
          onCancel={() => setDeleteOpen(false)}
          onConfirm={async () => {
            setDeleting(true);
            setDeleteError(null);
            try {
              await deletePoll(pollId, token);
              if (currentUid() === uid) removeMyPoll(pollId);
              setDeleteOpen(false);
              setDeleted(true);
            } catch (e) {
              const msg = (e as Error).message;
              setDeleteError(
                /not the organizer/i.test(msg)
                  ? t("Only the organizer can delete this poll. Open your private organizer link.")
                  : t("Couldn't delete the poll. Please try again.")
              );
            } finally {
              setDeleting(false);
            }
          }}
        />
      )}
      {editOpen && (
        <EditPollModal
          managementToken={managementToken}
          pollId={pollId}
          meta={meta}
          responses={participants.length}
          onClose={() => setEditOpen(false)}
          onSaved={show}
        />
      )}
      {showEmail && lockedSessions.length > 0 && (
        <Notify
          pollId={pollId}
          meta={meta}
          meetingName={meta.finalized?.meetingName || meta.title || t("Our meeting")}
          durationMin={lockedDuration}
          sessionsPerWeek={meta.finalized?.sessionsPerWeek ?? 1}
          type={meta.finalized?.type ?? type}
          templateId={meta.finalized?.templateId ?? null}
          sessions={lockedSessions}
          participants={participants}
          recipientEmails={emails.map((e) => e.email)}
          onMeetLink={(link) => updatePoll(pollId, { meetingLink: link }, managementToken)}
          onAddLink={isAdmin ? () => { setShowEmail(false); setEditOpen(true); } : undefined}
          onClose={() => setShowEmail(false)}
        />
      )}
      {optionSessions && (
        <Notify
          pollId={pollId}
          meta={meta}
          meetingName={meetingName || meta.title || t("Our meeting")}
          durationMin={durationMin}
          sessionsPerWeek={sessionsPerWeek}
          type={type}
          sessions={optionSessions}
          participants={participants}
          recipientEmails={emails.map((e) => e.email)}
          templateId={templateId}
          options
          onClose={() => setOptionSessions(null)}
        />
      )}
      {node}
    </>
  );

  if (nativeUI.Poll) return (
    <nativeUI.Poll view={{
      id: pollId, title: meta.title || t("Meeting poll"), open, mine: !!isAdmin, canEdit, view, go,
      dates: datesLabel, hours: hoursLabel, zone: zone.city,
      deadline: meta.deadline, deadlinePassed, replies: participants.length, others: othersCount,
      copyInvite: () => void copyInvite(), copied, share: () => void share(), remind: () => void remind(),
      showQR: () => setQrOpen(true), edit: () => setEditOpen(true), toggleOpen,
      remove: mailerEnabled ? askDelete : undefined,
      hasTimes, saveLabel, timesSaved, notices, saveError, fillBox, myBoard, everyone,
      people: participants.map((p) => ({
        id: p.id, name: p.codename, tz: p.tz, required: requiredIds.includes(p.id),
        none: !p.selectedSlots.length && !p.maybeSlots?.length,
        attends: !lockedSessions.length ? undefined : lockedSessions.some((s) => s.missing.includes(p.id)) ? "no"
          : lockedSessions.some((s) => s.flexibleIds?.includes(p.id)) ? "maybe" : "yes",
      })),
      waitingOn,
      toggleRequired: canEdit && participants.length > 1 ? toggleRequired : undefined, requiredBusy: updatingRequired,
      duration: durationMin, setDuration: setDurationMin, durations: DURATIONS, meetingDetails, suggestions, allTimes,
      locked: displaySessions.length ? {
        sessions: displaySessions, tz: meta.organizerTz, band: lockedBand, link: meta.meetingLink,
        weekly: meta.dateMode === "weekly", note: seriesNote(meta, displaySessions, meta.organizerTz),
        fresh: justLocked, notify: () => setShowEmail(true),
        addToCalendar: () => void addSessionsToCalendar(meta, meta.finalized?.meetingName || meta.title || t("Our meeting"), lockedSessions)
          .catch(() => show(t("Couldn’t open Calendar. Try again."))),
      } : undefined,
      dialogs,
    }} />
  );

  return (
    <div>
      <div className="page-head page-head-row page-head-sticky">
        <div>
          <div className="title-row">
            <h1 className="page-title">{meta.title || t("Meeting poll")}</h1>
            <span className={`status-pill ${open ? "ok" : "muted"}`}>
              <span className="dot" />
              {open ? t("Collecting responses") : t("Closed")}
            </span>
          </div>
          <p className="page-sub">
            {datesLabel}
            {datesLabel ? " · " : ""}
            {hoursLabel} · {t("Your time zone: {zone}", { zone: `${zone.city} (${zone.abbr})` })}
            {open && meta.deadline && (
              <>
                {" · "}
                <span className={deadlinePassed ? "deadline passed" : "deadline"}>
                  {t(deadlinePassed ? "Deadline passed {date}" : "Respond by {date}", {
                    date: DateTime.fromISO(meta.deadline).toFormat("ccc, LLL d"),
                  })}
                </span>
              </>
            )}
          </p>
        </div>
        <div className="head-actions">
          <button
            type="button"
            hidden={open && !participants.length && view === "dashboard"}
            className={`btn ${copied ? "btn-success" : ""}`}
            onClick={copyInvite}
            aria-label={t("Copy invite link")}
          >
            <Icon name={copied ? "check" : "copy"} />
            <span className="copy-invite-label">{copied ? t("Copied") : t("Copy invite link")}</span>
          </button>
          {canShare && (
            <button
              type="button"
              className="icon-btn icon-btn-lg"
              aria-label={t("Share invite link")}
              title={t("Share invite link")}
              onClick={() => void share()}
            >
              <Icon name="share" size={18} />
            </button>
          )}
          <div className="menu-root">
            <button
              type="button"
              className="icon-btn icon-btn-lg"
              aria-label={t("Show invite QR code")}
              aria-haspopup="dialog"
              title={t("Show invite QR code")}
              onClick={() => setQrOpen((o) => !o)}
            >
              <Icon name="qr" size={18} />
            </button>
          </div>
          {isAdmin && (
            <button
              type="button"
              className="icon-btn icon-btn-lg"
              aria-label={t("Poll settings")}
              title={t("Poll settings")}
              onClick={() => setEditOpen(true)}
            >
              <Icon name="settings" size={18} />
            </button>
          )}
          {isAdmin && (
            <button
              type="button"
              className="icon-btn icon-btn-lg"
              aria-label={open ? t("Close poll") : t("Reopen poll")}
              title={open ? t("Close poll: stop taking answers (you can reopen it)") : t("Reopen poll")}
              onClick={toggleOpen}
            >
              <Icon name={open ? "lock" : "unlock"} size={18} />
            </button>
          )}
          {isAdmin && mailerEnabled && (
            <button
              type="button"
              className="icon-btn icon-btn-lg icon-btn-danger"
              aria-label={t("Delete poll…")}
              title={t("Delete poll…")}
              onClick={askDelete}
            >
              <Icon name="trash" size={18} />
            </button>
          )}
          {view === "times" ? (
            <button type="button" className="btn btn-primary" onClick={() => go("dashboard")}>
              {t("Dashboard")} <Icon name="arrowRight" />
            </button>
          ) : (
            canEdit && (
              <button type="button" className="btn btn-dark" onClick={() => go("times")}>
                <Icon name="calendar" />
                {hasTimes ? t("Edit my times") : t("Add my times")}
              </button>
            )
          )}
        </div>
      </div>

      {notices}
      {saveError}
      {view === "times" ? (
        <div className="times-layout">
          <SetupRail hasMine={timesSaved} onDashboard={() => go("dashboard")} />
          <section className="card times-main">
            <div className="results-head">
              <h2>{t("Your availability")}</h2>
              <span className="muted small" role="status">{saveLabel}</span>
            </div>
            {canEdit && fillBox}
            {myBoard}
            <div className="times-foot">
              <span className="muted small">
                {t("Your availability is included in the suggested times.")}
              </span>
              <button type="button" className="btn btn-primary btn-lg" onClick={() => go("dashboard")}>
                {t("Done, see the dashboard")} <Icon name="arrowRight" size={18} />
              </button>
            </div>
          </section>
        </div>
      ) : (
        <>
          {open && othersCount === 0 && participants.length > 0 && !meta.finalized && (
            <div className="notice notice-info">
              <span>
                {t("Only your times are in so far. Suggestions will appear as guests respond.")}
              </span>
              <button type="button" className={`btn btn-sm ${copied ? "btn-success" : "btn-primary"}`} onClick={copyInvite}>
              {copied ? (
                <>
                  <Icon name="check" /> {t("Copied")}
                </>
              ) : (
                t("Copy invite link")
              )}
            </button>
            </div>
          )}

          {participants.length > 0 && (
          <div className="stats">
            <div className="stat">
              <div className="stat-label">{t("Responses")}</div>
              <div className="stat-row">
                <span className="stat-value">
                  <CountUp value={participants.length} />
                </span>
                <span className="avatar-stack">
                  {participants.slice(0, 6).map((p) => (
                    <span
                      key={p.id}
                      className="avatar"
                      title={p.codename}
                      style={{ background: avatarColor(p.id) }}
                    >
                      {initial(p.codename)}
                    </span>
                  ))}
                </span>
              </div>
            </div>
            <div className="stat">
              <div className="stat-label">{t("Best overlap")}</div>
              <div className="stat-value">
                {topStat && topStat.count > 0 ? `${topStat.count} / ${participants.length}` : "–"}
              </div>
              <div className="stat-sub">
                {topStat && topStat.count > 0
                  ? formatSlot(movedStarts?.get(topStat.ms) ?? topStat.ms, meta.organizerTz, meta.dateMode === "weekly")
                  : t("No overlap yet")}
              </div>
            </div>
            <div className="stat">
              <div className="stat-label">{t("Time zones")}</div>
              <div className="stat-value">
                <CountUp value={zones.length} />
              </div>
              <div className="stat-sub">
                {offsets.length > 1
                  ? t("{a} to {b} · {n} hours apart", {
                      a: tzInfo(offsets[0].z).city,
                      b: tzInfo(offsets[offsets.length - 1].z).city,
                      n: spanHours,
                    })
                  : zones.length === 1
                  ? t("Everyone in {city}", { city: tzInfo(zones[0]).city })
                  : ""}
              </div>
            </div>
          </div>
          )}

        {lockedSessions.length > 0 && (
          <div className="locked-banner">
            {justLocked && <Confetti />}
            <span className="locked-icon">
              <Icon name="check" size={18} strokeWidth={2.6} />
            </span>
            <div className="locked-text">
              <div className="locked-title">{t("Locked in: {time}", { time: lockedLabel })}</div>
              {lockedBand}
              <div className="locked-sub">
                {t("Send the final time to everyone who left an email, or download a calendar invite.")}
              </div>
              {meta.meetingLink ? (
                <div className="locked-link">
                  <Icon name="video" size={15} />
                  <a href={meta.meetingLink} target="_blank" rel="noopener noreferrer">
                    {t(meetingService(meta.meetingLink))}
                  </a>
                  <span>{t("is in the email, the invite and on your guests' page.")}</span>
                </div>
              ) : (
                isAdmin && (
                  <button type="button" className="locked-link locked-link-add" onClick={() => setEditOpen(true)}>
                    <Icon name="video" size={15} /> {t("Add a meeting link (Zoom, Meet, Teams…)")}
                  </button>
                )
              )}
            </div>
            <button type="button" className="btn btn-on-dark" onClick={() => setShowEmail(true)}>
              <Icon name="mail" /> {t("Email & calendar invite")}
            </button>
          </div>
        )}

          <div className="org-layout">
            {result ? (
              <section className="org-results">
                {peopleCard}
                <div className="card">
                  <div className="results-head">
                    <h2>{t("Best times")}</h2>
                    <div className="seg seg-sm" role="group" aria-label={t("Meeting length")}>
                      {DURATIONS.map((d) => (
                        <button
                          type="button"
                          key={d.min}
                          className={durationMin === d.min ? "active" : ""}
                          aria-pressed={durationMin === d.min}
                          onClick={() => setDurationMin(d.min)}
                        >
                          {t(d.label)}
                        </button>
                      ))}
                    </div>
                  </div>
                  <p className="hint">
                    {t("Choose a meeting length to compare times. Suggestions update as people reply.")}
                  </p>
                  <details className="more-settings">
                    <summary>{t("Meeting details")}</summary>
                    {meetingDetails}
                  </details>
                </div>
                {suggestions}

                {allTimes}
              </section>
            ) : (
              <section className="org-results">
                {peopleCard}
                <div className="card empty-mini">
                  <img src={waitArt} alt="" />
                  <h2>{t(open ? "Waiting for responses" : "This poll closed without any responses.")}</h2>
                  <p>
                    {open
                      ? t("Send the invite link to your group. The best times show up here as soon as people mark when they're free.")
                      : isAdmin ? t("Reopen the poll to collect responses.") : t("You can still view the proposed dates below.")}
                  </p>
                  {open && (
                    <button type="button" className="btn btn-primary" onClick={copyInvite}>
                      <Icon name={copied ? "check" : "copy"} /> {t(copied ? "Copied" : "Copy invite link")}
                    </button>
                  )}
                </div>
              </section>
            )}

            {(participants.length > 0 || !open) && <section className="card org-grid">
              <div className="results-head">
                <h2>{t("Everyone's availability")}</h2>
              </div>
              {everyone}
            </section>}
          </div>
        </>
      )}

      {dialogs}
    </div>
  );
}
