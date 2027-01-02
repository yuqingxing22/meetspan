import { currentUid } from "../firebase";
import Dialog from "./Dialog";
import { useState } from "react";
import { DateTime } from "luxon";
import Calendar from "./Calendar";
import { useHourOptions } from "./useHourOptions";
import DateField from "./DateField";
import RepeatEndField from "./RepeatEndField";
import { finalizedSessions } from "../lib/finalized";
import { firstWeekMonday, repeatEndError, sessionsInFirstWeek, invitationError } from "../lib/repeat";
import Icon from "./Icon";
import TimezonePicker from "./TimezonePicker";
import MeetingLinkField from "./MeetingLinkField";
import { buildSlots, editWeeklyDates, enumerateDateRange, tzInfo } from "../lib/slots";
import { updatePoll } from "../lib/poll";
import type { PollMeta, RepeatEnd } from "../lib/types";
import { t } from "../lib/i18n";
import { nativeUI } from "../lib/nativeUI";
import { setPrefs } from "../lib/prefs";

const WEEKDAYS = [
  { wd: 1, label: "Mon" },
  { wd: 2, label: "Tue" },
  { wd: 3, label: "Wed" },
  { wd: 4, label: "Thu" },
  { wd: 5, label: "Fri" },
  { wd: 6, label: "Sat" },
  { wd: 7, label: "Sun" },
];

interface Props {
  pollId: string;
  managementToken?: string;
  meta: PollMeta;
  /** How many people have answered (to warn before changing times). */
  responses: number;
  onClose: () => void;
  onSaved: (msg: string) => void;
}

/** Organizer settings after creation: names, timezone, deadline, expected people, days and hours. */
export default function EditPollModal({ pollId, managementToken, meta, responses, onClose, onSaved }: Props) {
  const hourOptions = useHourOptions();
  const weekly = meta.dateMode === "weekly";
  const [title, setTitle] = useState(meta.title);
  const [organizerName, setOrganizerName] = useState(meta.organizerName);
  // Days and hours are read in this zone; changing it moves the poll's times.
  const [tz, setTz] = useState(meta.organizerTz);
  const [deadline, setDeadline] = useState(meta.deadline ?? "");
  const [expected, setExpected] = useState((meta.expected ?? []).join("\n"));
  const [meetingLink, setMeetingLink] = useState(meta.meetingLink ?? "");
  const [linkOk, setLinkOk] = useState(true);
  const [dates, setDates] = useState<string[]>(meta.dates);
  const [lastPick, setLastPick] = useState<string | null>(null);
  const [weekdays, setWeekdays] = useState<number[]>(meta.weekdays);
  const [startHour, setStartHour] = useState(meta.dailyWindow.startHour);
  const [endHour, setEndHour] = useState(meta.dailyWindow.endHour);
  const initialFirstWeek = firstWeekMonday(meta).toISODate()!;
  const [firstWeek, setFirstWeek] = useState(initialFirstWeek);
  const [repeatEnd, setRepeatEnd] = useState<RepeatEnd | undefined>(meta.repeatEnd);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const resolvedDates = weekly ? editWeeklyDates(meta.dates, weekdays) : [...dates].sort();

  const tzChanged = tz !== meta.organizerTz;
  const timesChanged =
    tzChanged ||
    startHour !== meta.dailyWindow.startHour ||
    endHour !== meta.dailyWindow.endHour ||
    resolvedDates.join() !== [...meta.dates].sort().join();
  const badRange = endHour <= startHour;
  const monday = DateTime.fromISO(firstWeek, { zone: tz }).startOf("week").toISODate()!;
  const movedWeek = monday !== initialFirstWeek ? monday : meta.firstWeek;
  const firstMeetingDay = weekly && weekdays.length && movedWeek
    ? DateTime.fromISO(movedWeek, { zone: tz }).plus({ days: Math.min(...weekdays) - 1 }).toISODate()!
    : resolvedDates[0];
  const endError = weekly ? repeatEndError(repeatEnd, firstMeetingDay) : "";
  const proposed = { ...meta, organizerTz: tz, firstWeek: movedWeek, repeatEnd };
  const scheduleError = weekly && !endError && meta.finalized
    ? invitationError(proposed, sessionsInFirstWeek(proposed, finalizedSessions(proposed, []))) : "";
  const canSave = !busy && !!tz && !badRange && !endError && !scheduleError && linkOk && resolvedDates.length > 0;

  function pickDay(iso: string, shift: boolean) {
    if (shift && lastPick && lastPick !== iso) {
      const range = enumerateDateRange(lastPick, iso);
      setDates((d) => Array.from(new Set([...d, ...range])).sort());
    } else {
      setDates((d) => (d.includes(iso) ? d.filter((x) => x !== iso) : [...d, iso].sort()));
    }
    setLastPick(iso);
  }

  async function save() {
    if (!canSave) return;
    const uid = currentUid();
    setBusy(true);
    setError("");
    try {
      const patch: Parameters<typeof updatePoll>[1] = {
        title: title.trim(),
        organizerName: organizerName.trim(),
        deadline,
        ...(meetingLink !== (meta.meetingLink ?? "") ? { meetingLink } : {}),
        expected: expected
          .split(/[\n,]/)
          .map((n) => n.trim())
          .filter(Boolean),
      };
      if (weekly) {
        if (monday !== initialFirstWeek) patch.firstWeek = monday;
        patch.repeatEnd = repeatEnd ?? null;
      }
      if (timesChanged) {
        if (tzChanged) patch.organizerTz = tz;
        patch.dates = resolvedDates;
        patch.weekdays = weekly ? weekdays : [];
        patch.dailyWindow = { startHour, endHour };
        patch.slots = buildSlots(
          resolvedDates,
          { startHour, endHour },
          meta.granularityMin,
          tz
        );
        if (!patch.slots.length) {
          setError(t("No times exist during those hours on the selected dates. Choose different hours."));
          setBusy(false);
          return;
        }
      }
      await updatePoll(pollId, patch, managementToken);
      if (tzChanged && currentUid() === uid) setPrefs({ tz });
      onSaved(t("Poll updated"));
      onClose();
    } catch {
      setError(t("Couldn’t update the poll. Check your connection and try again."));
      setBusy(false);
    }
  }

  return (
    <Dialog title={t("Edit poll")} onClose={onClose} busy={busy} className="edit-modal">

        <label className="field">
          <span className="field-label">{t("Meeting name")}</span>
          <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>

        <div className="row">
          <label className="field">
            <span className="field-label">{t("Your name")}</span>
            <input type="text" value={organizerName} onChange={(e) => setOrganizerName(e.target.value)} />
          </label>
          <TimezonePicker id="edit-tz" value={tz} onChange={setTz} label={t("Your time zone")} />
        </div>
        {tzChanged && (
          <p className="hint">
            {t("The days and hours below will be read in {city} time. Guests still see everything in their own time zone.", {
              city: tzInfo(tz).city,
            })}
          </p>
        )}

        <div className="row">
          <div className="field">
            <label className="field-label" htmlFor="poll-deadline">{t("Respond by (optional)")}</label>
            <DateField id="poll-deadline" value={deadline} onChange={setDeadline} tz={tz}
              format={nativeUI.NavBar && ((iso) => DateTime.fromISO(iso).toFormat("ccc, LLL d"))} />
          </div>
          <label className="field">
            <span className="field-label">{t("Who should respond? (optional)")}</span>
            <textarea
              rows={3}
              value={expected}
              placeholder={t("One name per line, e.g.\nAlex\nMei")}
              onChange={(e) => setExpected(e.target.value)}
            />
          </label>
        </div>
        <p className="hint">
          {t("With names listed, the dashboard shows who hasn't responded yet (matched by the name they enter).")}
        </p>

        <div className="field">
          <label className="field-label" htmlFor="edit-link">{t("Meeting link (optional)")}</label>
          <MeetingLinkField id="edit-link" value={meetingLink} onChange={setMeetingLink} onValidity={setLinkOk} />
        </div>

        <div className="divider" />

        <div className="field-label">{weekly ? t("Days of the week") : t("Days")}</div>
        {weekly ? (
          <div className="weekday-tiles edit-weekdays">
            {WEEKDAYS.map((w) => {
              const on = weekdays.includes(w.wd);
              return (
                <button
                  type="button"
                  key={w.wd}
                  className={`weekday-tile${on ? " on" : ""}`}
                  aria-pressed={on}
                  onClick={() =>
                    setWeekdays((x) => (x.includes(w.wd) ? x.filter((y) => y !== w.wd) : [...x, w.wd]))
                  }
                >
                  <span>{t(w.label)}</span>
                  <span className="tile-dot" />
                </button>
              );
            })}
          </div>
        ) : null}
        {weekly && (
          <div className="row week-extra">
            <div className="field">
              <label className="field-label" htmlFor="edit-first-week">{t("First week")}</label>
              <DateField
                id="edit-first-week"
                value={firstWeek}
                onChange={(iso) => setFirstWeek(iso || initialFirstWeek)}
                clearable={false}
                tz={tz}
                format={(iso) =>
                  t("Week of {date}", {
                    date: DateTime.fromISO(iso, { zone: tz }).startOf("week").toFormat("LLL d, yyyy"),
                  })
                }
              />
            </div>
            <RepeatEndField tz={tz} value={repeatEnd} onChange={setRepeatEnd} firstDate={firstMeetingDay} />
          </div>
        )}
        {scheduleError && <p role="alert" className="error-text">{scheduleError}</p>}
        {weekly ? null : (
          <div className="daypick">
            <Calendar selectedDates={new Set(dates)} onDayClick={pickDay} tz={tz} initialMonth={[...dates].sort()[0]} />
            <div className="daypick-side">
              <span className="field-label">{t("Selected · {n}", { n: dates.length })}</span>
              <div className="chips">
                {[...dates].sort().map((d) => (
                  <button
                    type="button"
                    key={d}
                    className="chip on"
                    aria-label={t("Remove {name}", { name: d })}
                    onClick={() => setDates((x) => x.filter((y) => y !== d))}
                  >
                    {DateTime.fromISO(d).toFormat("ccc, LLL d")} <Icon name="x" size={14} />
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        <div className="row edit-hours">
          <label className="field">
            <span className="field-label">{t("From")}</span>
            <select value={startHour} onChange={(e) => setStartHour(Number(e.target.value))}>
              {hourOptions?.from}
            </select>
          </label>
          <label className="field">
            <span className="field-label">{t("To")}</span>
            <select value={endHour} onChange={(e) => setEndHour(Number(e.target.value))}>
              {hourOptions?.to}
            </select>
          </label>
        </div>
        {!resolvedDates.length && <p role="alert" className="error-text">{t("Select at least one day to save your changes.")}</p>}
        {meta.finalized && (timesChanged || firstWeek !== initialFirstWeek) && (
          <p className="notice notice-warn">{t("The meeting is already confirmed. Check the final time and notify guests after saving.")}</p>
        )}
        {badRange && <p className="error-text">{t("The end time needs to be after the start time.")}</p>}
        {timesChanged && responses > 0 && (
          <div className="notice notice-warn">
            {t(
              responses === 1
                ? "1 person has replied. Removed times won’t count toward suggestions. Ask them to review new times."
                : "{n} people have replied. Removed times won’t count toward suggestions. Ask them to review new times.",
              { n: responses }
            )}
          </div>
        )}
        {error && <p role="alert" className="error-text">{error}</p>}

        <div className="btn-row modal-actions">
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={onClose}>
            {t("Cancel")}
          </button>
          <button type="button" className="btn btn-primary" disabled={!canSave} onClick={save}>
            {busy ? t("Saving…") : t("Save changes")}
          </button>
        </div>
    </Dialog>
  );
}
