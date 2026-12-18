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
import { canShare, inviteLink, shareLink, success, tap } from "../lib/native";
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
  subscribeParticipants,
  subscribePoll,
  upsertParticipant,
  verifyAdmin,
} from "../lib/poll";
import {
  loadAdminToken,
  loadParticipant,
  loadSeenReplies,
  removeMyPoll,
  saveAdminToken,
  saveParticipant,
  saveSeenReplies,
} from "../lib/adminStore";
import { newParticipantId } from "../lib/ids";
import { computeSchedule, type Session } from "../lib/overlap";
import { formatRange, formatSlot, tzInfo } from "../lib/slots";
import { commonWindows } from "../lib/best";
import { sessionAt } from "../lib/finalized";
import { mergeSessions } from "../lib/ranges";
import { avatarColor, initial } from "../lib/avatar";
import { isFirebaseConfigured } from "../firebase";
import { deletePoll, mailerEnabled } from "../lib/mailer";
import { useAuthState } from "../lib/useAuthState";
import { copyText, useToast } from "../lib/useToast";
import { MEETING_TYPES } from "../lib/types";
import type { MeetingType, Participant, ParticipantEmail, PollMeta } from "../lib/types";
import waitArt from "../assets/illustrations/wait-in-line.svg";
import { joinNames, t } from "../lib/i18n";
import { pollDatesLabel } from "../lib/pollLabel";
import { meetingService } from "../lib/meetingLink";
import { usePrefs } from "../lib/prefs";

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
            <b>
              <span className="hide-narrow">{t("Share the invite link")}</span>
              <span className="only-narrow-inline">{t("Shared")}</span>
            </b>
            <span>{t("Done when you created the poll. Copy it again from the top right any time.")}</span>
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
            <span>{t("Best times and everyone's overlap. It fills in as people respond.")}</span>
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

  const [meta, setMeta] = useState<PollMeta | null | undefined>(undefined);
  const [participants, setParticipants] = useState<Participant[]>([]);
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

  const [chosen, setChosen] = useState<Session[]>([]);
  const [hoverSessions, setHoverSessions] = useState<Session[] | null>(null);
  const [showEmail, setShowEmail] = useState(false);
  const [copied, setCopied] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [closeOpen, setCloseOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleted, setDeleted] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  // Start times ticked in the "all times everyone can make it" list.
  const [picks, setPicks] = useState<number[]>([]);
  // Ticked times sent as choices (more than the meetings per week), not locked in.
  const [optionSessions, setOptionSessions] = useState<Session[] | null>(null);
  const qrRef = useRef<HTMLDivElement>(null);
  // Replies seen on the last visit (-1: first visit), to point out the new ones.
  const seenAtOpen = useRef(loadSeenReplies(pollId));
  const [participantsLoaded, setParticipantsLoaded] = useState(false);
  const [freshDismissed, setFreshDismissed] = useState(false);
  // Set when a time is picked in this visit, for the one-time celebration.
  const [justLocked, setJustLocked] = useState(false);

  // The organizer's own availability — stored as a participant so it counts in
  // the overlap and the computed schedule, just like everyone else.
  const stored = useMemo(() => loadParticipant(pollId), [pollId]);
  const [myId, setMyId] = useState(stored?.id ?? "");
  const [mySelected, setMySelected] = useState<Set<number>>(new Set());
  const [myMaybe, setMyMaybe] = useState<Set<number>>(new Set());
  const [availDirty, setAvailDirty] = useState(false);
  const [savingAvail, setSavingAvail] = useState(false);
  const availInited = useRef(false);

  useEffect(() => {
    // Wait for anonymous sign-in — Firestore rules require an authed user.
    if (!isFirebaseConfigured || !pollId || !uid) return;
    if (params.get("k")) saveAdminToken(pollId, params.get("k")!);
    const unsubA = subscribePoll(pollId, setMeta);
    const unsubB = subscribeParticipants(pollId, (list) => {
      setParticipants(list);
      setParticipantsLoaded(true);
    });
    // Only the organizer's uid can read this; others get an empty list.
    const unsubC = subscribeEmails(pollId, setEmails);
    return () => {
      unsubA();
      unsubB();
      unsubC();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pollId, uid]);

  // Verify the admin token against the stored hash whenever meta loads.
  useEffect(() => {
    if (!meta) return;
    let alive = true;
    // The poll's creator (same uid, e.g. signed in with Google on another
    // device) is the organizer even without the secret link.
    verifyAdmin(meta, token).then(
      (ok) => alive && setIsAdmin(ok || (!!uid && meta.organizerUid === uid))
    );
    if (meta.title && !meetingName) setMeetingName(meta.title);
    if (meta.finalized) {
      setDurationMin((d) => (d === 60 ? meta.finalized!.durationMin : d));
    }
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meta, token, uid]);

  // Seed the organizer's grid from their existing submission, once.
  useEffect(() => {
    if (availInited.current || !myId) return;
    const mine = participants.find((p) => p.id === myId);
    if (mine) {
      setMySelected(new Set(mine.selectedSlots));
      setMyMaybe(new Set(mine.maybeSlots ?? []));
      availInited.current = true;
    }
  }, [participants, myId]);

  // Remember how many replies the organizer has now seen (the home page counts from here).
  useEffect(() => {
    if (participantsLoaded && isAdmin) saveSeenReplies(pollId, participants.length);
  }, [participantsLoaded, isAdmin, participants.length, pollId]);

  // Close the QR popover on an outside click.
  useEffect(() => {
    if (!qrOpen) return;
    function onDoc(e: MouseEvent) {
      if (qrRef.current && !qrRef.current.contains(e.target as Node)) setQrOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [qrOpen]);

  async function saveMyAvailability() {
    if (!meta || !uid) return;
    setSavingAvail(true);
    setAvailDirty(false);
    const id = myId || newParticipantId();
    const codename = stored?.codename || meta.organizerName || "Organizer";
    try {
      saveParticipant(pollId, { id, codename, tz: meta.organizerTz });
      await upsertParticipant(pollId, {
        id,
        codename,
        tz: meta.organizerTz,
        ownerUid: uid,
        selectedSlots: [...mySelected],
        maybeSlots: [...myMaybe],
        updatedAt: Date.now(),
      });
      setMyId(id);
      availInited.current = true;
    } catch (e) {
      show(t("Save failed: {msg}", { msg: (e as Error).message }));
    } finally {
      setSavingAvail(false);
    }
  }

  // Autosave the organizer's own times shortly after the last edit.
  useEffect(() => {
    if (!availDirty) return;
    const t = window.setTimeout(() => void saveMyAvailability(), 800);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [availDirty, mySelected, myMaybe]);

  const nameById = useMemo(() => {
    const m = new Map<string, string>();
    participants.forEach((p) => m.set(p.id, p.codename));
    return m;
  }, [participants]);
  const nameOf = (id: string) => nameById.get(id) ?? "someone";

  // Responses from people other than the organizer. The organizer's own
  // times count toward the overlap, but they don't make the poll "answered":
  // until someone else replies, the page stays in its waiting state.
  const othersCount = participants.filter(
    (p) => p.id !== myId && (!uid || p.ownerUid !== uid)
  ).length;

  // Best times update live as people respond.
  const result = useMemo(() => {
    if (!meta || participants.length === 0) return null;
    return computeSchedule({
      slots: meta.slots,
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
  }, [meta, participants, durationMin, sessionsPerWeek]);

  // Every window (at this meeting length) where all respondents are free.
  const common = useMemo(() => {
    if (!meta || participants.length === 0) return [];
    const k = Math.max(1, Math.ceil(durationMin / meta.granularityMin));
    return commonWindows(
      meta.slots,
      meta.granularityMin,
      participants.map((p) => ({ id: p.id, slots: new Set(p.selectedSlots) })),
      k
    );
  }, [meta, participants, durationMin]);

  // A new meeting length means different windows: clear the ticks.
  useEffect(() => {
    setPicks([]);
  }, [durationMin]);

  if (!isFirebaseConfigured) {
    return <p className="muted">{t("Firebase isn't configured yet (see README).")}</p>;
  }
  if (auth === "error")
    return (
      <div className="card state-card">
        <h2>{t("Couldn't sign in")}</h2>
        <p className="hint">
          {t("Enable Anonymous sign-in in your Firebase console (Authentication → Sign-in method → Anonymous), then reload.")}
        </p>
      </div>
    );
  if (auth === "loading") return <p className="muted">{t("Signing you in…")}</p>;
  if (meta === undefined) return <p className="muted">{t("Loading…")}</p>;
  if (deleted)
    return (
      <div className="card state-card">
        <h2>{t("Poll deleted")}</h2>
        <p className="hint">{t("The poll, its replies and any email addresses are gone.")}</p>
        <Link to="/" className="btn btn-primary">
          {t("Create a new poll")}
        </Link>
      </div>
    );
  if (meta === null)
    return (
      <div className="card state-card">
        <h2>{t("Poll not found")}</h2>
        <p className="hint">{t("This link may be wrong or the poll was removed.")}</p>
      </div>
    );

  // The locked-in time: picked in this session, or saved on the poll.
  const lockedSessions: Session[] =
    chosen.length > 0
      ? chosen
      : meta.finalized
      ? meta.finalized.chosenSlots.map((ms) =>
          sessionAt(ms, meta.finalized!.durationMin, meta, participants)
        )
      : [];
  const lockedDuration = chosen.length > 0 ? durationMin : meta.finalized?.durationMin ?? durationMin;

  const pickedSessions = picks
    .filter((ms) => common.some((w) => w.startMs === ms))
    .sort((a, b) => a - b)
    .map((ms) => sessionAt(ms, durationMin, meta, participants));
  // More ticks than meetings per week means "let people choose", not "meet at all of these".
  const asOptions = pickedSessions.length > Math.max(1, sessionsPerWeek);
  const lockedStarts = new Set(lockedSessions.map((s) => s.startMs));

  // Back-to-back ticked times go out as one option in the email.
  const optionCount = mergeSessions(pickedSessions).length;

  // Outline the previewed (hovered) option, else the ticked ones, else the
  // locked-in time.
  const outlined = hoverSessions ?? (pickedSessions.length > 0 ? pickedSessions : lockedSessions);
  const highlight = new Set<number>();
  const step = meta.granularityMin * 60_000;
  for (const s of outlined) {
    for (let t = s.startMs; t < s.endMs; t += step) highlight.add(t);
  }

  async function onUse(sessions: Session[]) {
    setChosen(sessions);
    setShowEmail(true);
    setJustLocked(true);
    success();
    try {
      await finalizePoll(pollId, {
        meetingName,
        durationMin,
        sessionsPerWeek,
        type,
        chosenSlots: sessions.map((s) => s.startMs),
        ...(templateId ? { templateId } : {}),
      });
    } catch {
      /* non-fatal — email still works locally */
    }
  }

  const invite = inviteLink(pollId);
  function copyInvite() {
    copyText(invite);
    setCopied(true);
    tap();
    window.setTimeout(() => setCopied(false), 1600);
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
    window.scrollTo({ top: 0 });
  }
  const saveLabel = savingAvail || availDirty ? t("Saving…") : myId && mySelected.size > 0 ? t("Your times are saved") : "";
  const zone = tzInfo(meta.organizerTz);
  const win = meta.dailyWindow;
  const hoursLabel = `${DateTime.fromObject({ hour: win.startHour % 24 }).toFormat("h a")} – ${DateTime.fromObject({
    hour: win.endHour % 24,
  }).toFormat("h a")}`;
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

  const deadlinePassed =
    !!meta.deadline &&
    DateTime.now().setZone(meta.organizerTz).toISODate()! > meta.deadline;
  const requiredIds = meta.requiredIds ?? [];
  const norm = (n: string) => n.trim().toLowerCase();
  const answered = new Set(participants.map((p) => norm(p.codename)));
  const waitingOn = (meta.expected ?? []).filter((n) => !answered.has(norm(n)));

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
    await copyText(`${text}\n${invite}`);
    show(t("Reminder copied. Paste it into your group chat or email."));
  }

  function toggleRequired(id: string) {
    const next = requiredIds.includes(id)
      ? requiredIds.filter((x) => x !== id)
      : [...requiredIds, id];
    updatePoll(pollId, { requiredIds: next }).catch((e) =>
      show(t("Couldn't update: {msg}", { msg: (e as Error).message }))
    );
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
                  <span className="people-name">{p.codename}</span>
                  <span className="people-sub">{tzInfo(p.tz).city}</span>
                </span>
                {canEdit ? (
                  <button
                    type="button"
                    className={`req-toggle${req ? " on" : ""}`}
                    aria-pressed={req}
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
            <Icon name="bell" /> {t("Send a reminder")}
          </button>
        )}
      </div>
    ) : null;

  const lockedLabel = lockedSessions
    .map((s) => formatRange(s.startMs, s.endMs, meta.organizerTz, meta.dateMode === "weekly"))
    .join(" · ");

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
            {hoursLabel} · {t("Your timezone: {zone}", { zone: `${zone.city} (${zone.abbr})` })}
            {meta.deadline && (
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
            className={`btn ${copied ? "btn-success" : ""}`}
            onClick={copyInvite}
            aria-label={t("Copy invite link")}
          >
            <Icon name={copied ? "check" : "copy"} />
            <span className="hide-narrow">{copied ? t("Copied") : t("Copy invite link")}</span>
          </button>
          {canShare && (
            <button
              type="button"
              className="icon-btn icon-btn-lg"
              aria-label={t("Share invite link")}
              title={t("Share invite link")}
              onClick={() => {
                tap();
                void shareLink({
                  title: meta.title || t("Meeting poll"),
                  text: t("Mark when you're free (it shows in your own timezone, no sign-up needed):"),
                  url: invite,
                });
              }}
            >
              <Icon name="share" size={18} />
            </button>
          )}
          <div className="menu-root" ref={qrRef}>
            <button
              type="button"
              className="icon-btn icon-btn-lg"
              aria-label={t("Show invite QR code")}
              aria-expanded={qrOpen}
              onClick={() => setQrOpen((o) => !o)}
            >
              <Icon name="qr" size={18} />
            </button>
            {qrOpen && (
              <div className="menu menu-wide menu-pad">
                <InviteQR
                  url={invite}
                  title={meta.title}
                />
              </div>
            )}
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
              onClick={() =>
                open
                  ? setCloseOpen(true)
                  : reopenPoll(pollId)
                      .then(() => show(t("Poll reopened")))
                      .catch((e) => show(t("Couldn't update the poll: {msg}", { msg: (e as Error).message })))
              }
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
              onClick={() => {
                setDeleteError(null);
                setDeleteOpen(true);
              }}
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
                {mySelected.size > 0 ? t("Edit my times") : t("Add my times")}
              </button>
            )
          )}
        </div>
      </div>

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

      {view === "times" ? (
        <div className="times-layout">
          <SetupRail hasMine={mySelected.size > 0} onDashboard={() => go("dashboard")} />
          <section className="card times-main">
            <div className="results-head">
              <h2>{t("Your availability")}</h2>
              <span className="muted small" role="status">{saveLabel}</span>
            </div>
            {canEdit && (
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
            )}
            <AvailabilityBoard
              slots={meta.slots}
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
            <div className="times-foot">
              <span className="muted small">
                {t("Your times count toward the overlap, just like everyone else's.")}
              </span>
              <button type="button" className="btn btn-primary btn-lg" onClick={() => go("dashboard")}>
                {t("Done, see the dashboard")} <Icon name="arrowRight" size={18} />
              </button>
            </div>
          </section>
        </div>
      ) : (
        <>
          {othersCount === 0 && (
            <div className="notice notice-info">
              <span>
                {participants.length > 0
                  ? t("Only your own times so far. The results fill in by themselves as people respond.")
                  : t("No responses yet. The results fill in by themselves as people respond.")}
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
                  ? formatSlot(topStat.ms, meta.organizerTz, meta.dateMode === "weekly")
                  : t("No overlap yet")}
              </div>
            </div>
            <div className="stat">
              <div className="stat-label">{t("Timezones")}</div>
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
              {participants.length > 1 && (
                <DayBand
                  compact
                  startMs={lockedSessions[0].startMs}
                  people={participants.map((p) => ({
                    id: p.id,
                    name: p.codename,
                    tz: p.tz,
                    away: lockedSessions[0].missing.includes(p.id),
                  }))}
                />
              )}
              <div className="locked-sub">
                {t("Send the final time to everyone who left an email, or download a calendar invite.")}
              </div>
              {meta.meetingLink ? (
                <div className="locked-link">
                  <Icon name="video" size={15} />
                  <a href={meta.meetingLink} target="_blank" rel="noopener noreferrer">
                    {meetingService(meta.meetingLink)}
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
                    {t("Updates live as people respond. Hover a card to see it on the grid.")}
                  </p>
                  <details className="more-settings">
                    <summary>{t("Meeting details")}</summary>
                    <div className="row">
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
                  </details>
                </div>
                <ResultPanel
                  result={result}
                  meta={meta}
                  participants={participants}
                  nameOf={nameOf}
                  onUse={isAdmin ? onUse : () => show(t("Open your private organizer link to pick a time"))}
                  onHover={setHoverSessions}
                  chosenStart={lockedSessions[0]?.startMs ?? null}
                />

                {(common.length > 0 || result.kind === "ok") && (
                  <CommonTimes
                    meta={meta}
                    participants={participants}
                    common={common}
                    durationMin={durationMin}
                    durationLabel={t(DURATIONS.find((d) => d.min === durationMin)?.label ?? `${durationMin} min`)}
                    sessionsPerWeek={sessionsPerWeek}
                    picks={picks}
                    onPicks={setPicks}
                    lockedStarts={lockedStarts}
                    onHover={setHoverSessions}
                    footer={
                      <button
                        type="button"
                        className="btn btn-primary btn-block"
                        disabled={pickedSessions.length === 0}
                        onClick={() => {
                          if (!isAdmin) {
                            show(t("Open your private organizer link to pick a time"));
                            return;
                          }
                          if (asOptions) setOptionSessions(pickedSessions);
                          else void onUse(pickedSessions);
                          setPicks([]);
                        }}
                      >
                        {pickedSessions.length === 0
                          ? t("Tick the times you want")
                          : asOptions
                          ? optionCount === 1
                            ? t("Email this time window as an option")
                            : t("Email these {n} times as options", { n: optionCount })
                          : t(pickedSessions.length === 1 ? "Pick 1 selected time" : "Pick {n} selected times", {
                              n: pickedSessions.length,
                            })}
                      </button>
                    }
                  />
                )}
              </section>
            ) : (
              <section className="org-results">
                {peopleCard}
                <div className="card empty-mini">
                  <img src={waitArt} alt="" />
                  <h2>{t("Waiting for responses")}</h2>
                  <p>
                    {t("Send the invite link to your group. The best times show up here as soon as people mark when they're free.")}
                  </p>
                  {canEdit && (
                    <button type="button" className="btn" onClick={() => go("times")}>
                      <Icon name="calendar" /> {t("Add my own times")}
                    </button>
                  )}
                </div>
              </section>
            )}

            <section className="card org-grid">
              <div className="results-head">
                <h2>{t("Everyone's availability")}</h2>
              </div>
              <AvailabilityBoard
                slots={meta.slots}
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
            </section>
          </div>
        </>
      )}

      {closeOpen && (
        <ClosePollModal
          title={meta.title}
          busy={closing}
          onCancel={() => setCloseOpen(false)}
          onConfirm={async () => {
            setClosing(true);
            try {
              await closePoll(pollId);
              setCloseOpen(false);
              show(t("Poll closed. Guests can no longer change their answers."));
            } catch (e) {
              show(t("Couldn't update the poll: {msg}", { msg: (e as Error).message }));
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
              removeMyPoll(pollId);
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
          pollId={pollId}
          meta={meta}
          responses={participants.length}
          onClose={() => setEditOpen(false)}
          onSaved={show}
        />
      )}
      {showEmail && lockedSessions.length > 0 && (
        <EmailModal
          meta={meta}
          meetingName={meetingName || meta.title || t("Our meeting")}
          durationMin={lockedDuration}
          sessionsPerWeek={chosen.length > 0 ? sessionsPerWeek : meta.finalized?.sessionsPerWeek ?? 1}
          type={chosen.length > 0 ? type : meta.finalized?.type ?? type}
          templateId={chosen.length > 0 ? templateId : meta.finalized?.templateId ?? templateId}
          sessions={lockedSessions}
          participants={participants}
          recipientEmails={emails.map((e) => e.email)}
          onMeetLink={(link) =>
            void updatePoll(pollId, { meetingLink: link }).catch((e) =>
              show(t("Couldn't update: {msg}", { msg: (e as Error).message }))
            )
          }
          onClose={() => setShowEmail(false)}
        />
      )}
      {optionSessions && (
        <EmailModal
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
    </div>
  );
}
