import { usePhoneLayout } from "../components/useGridModel";
import { useAuthState } from "../lib/useAuthState";
import ConnectionNotice from "../components/ConnectionNotice";
import { useEffect, useMemo, useRef, useState } from "react";
import { DateTime } from "luxon";
import AvailabilityGrid from "../components/AvailabilityGrid";
import DayList from "../components/DayList";
import TimezonePicker from "../components/TimezonePicker";
import Icon from "../components/Icon";
import CalendarImport from "../components/CalendarImport";
import { blockKey, blockOf, referenceWeekSlots, saveSchedule, type WeeklySchedule } from "../lib/schedule";
import { detectTz } from "../lib/slots";
import { useMySchedule } from "../lib/useMySchedule";
import { draftKey, queueSave, readDraft, useFlushOnLeave } from "../lib/autosave";
import { currentUid, isFirebaseConfigured, signInWithGoogle } from "../firebase";
import { isNative } from "../lib/native";
import { say } from "../lib/social";
import { t } from "../lib/i18n";
import { getPrefs } from "../lib/prefs";

type SaveState = "idle" | "saving" | "saved" | "error";

/** 7 → "7 AM" (or "7:00" in Chinese). */
const hourText = (h: number) => DateTime.fromObject({ hour: h % 24 }).toFormat("h a");

/** Hours shown by default; the rest of the day is one click away. */
const DAY_START = 7;
const DAY_END = 22;

const PRESETS: { label: string; days: number[]; start: number; end: number }[] = [
  { label: "Weekdays 9–5", days: [1, 2, 3, 4, 5], start: 9, end: 17 },
  { label: "Weekday mornings", days: [1, 2, 3, 4, 5], start: 9, end: 12 },
  { label: "Weekday evenings", days: [1, 2, 3, 4, 5], start: 18, end: 21 },
];

/** The weekly-schedule editor. `embedded` renders it as a Settings tab instead of a page. */
export default function MySchedule({ embedded = false }: { embedded?: boolean }) {
  const auth = useAuthState();
  return <ScheduleEditor key={auth} embedded={embedded} auth={auth} />;
}

function ScheduleEditor({ embedded, auth }: { embedded: boolean; auth: ReturnType<typeof useAuthState> }) {
  const { signedIn, uid, schedule, setSchedule, failed, retry } = useMySchedule();
  const phone = usePhoneLayout();
  const [tz, setTz] = useState(() => getPrefs().tz || detectTz());
  const [blocks, setBlocks] = useState<Set<string>>(new Set());
  const [fullDay, setFullDay] = useState(false);
  // Slots taken on Google Calendar at the last import (this visit only).
  const [calBusy, setCalBusy] = useState<Set<number>>(new Set());
  const [dirty, setDirty] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [signingIn, setSigningIn] = useState(false);
  const loaded = useRef(false);

  const key = draftKey(uid, "schedule");
  useFlushOnLeave(key);
  useEffect(() => {
    if (loaded.current || !uid || uid !== auth || schedule === undefined) return;
    loaded.current = true;
    const draft = readDraft<WeeklySchedule>(key);
    const pending = draft && (!schedule || draft.data.updatedAt > schedule.updatedAt) ? draft : undefined;
    const initial = pending?.data ?? schedule;
    if (!initial) return;
    setTz(initial.tz);
    setBlocks(new Set(initial.blocks));
    setSaveState(pending ? pending.failed ? "error" : "idle" : "saved");
    setDirty(!!pending && !pending.failed);
    if (initial.blocks.some((b) => {
      const min = Number(b.split("-")[1]);
      return min < DAY_START * 60 || min >= DAY_END * 60;
    })) setFullDay(true);
  }, [schedule, uid, auth, key]);

  useEffect(() => {
    if (!dirty || !uid || uid !== auth || !loaded.current) return;
    setDirty(false);
    setSaveState("saving");
    const next = { tz, blocks: [...blocks].sort(), updatedAt: Date.now() };
    queueSave(key, next, async (data) => {
      if (currentUid() !== uid) throw new Error("Session changed");
      await saveSchedule(uid, data);
    }, (ok) => {
      if (currentUid() !== uid) return;
      if (ok) setSchedule(next);
      setSaveState(ok ? "saved" : "error");
    });
  }, [dirty, uid, auth, tz, blocks, setSchedule, key]);

  const slots = useMemo(
    () => (fullDay ? referenceWeekSlots(tz, 0, 24) : referenceWeekSlots(tz, DAY_START, DAY_END)),
    [tz, fullDay]
  );
  const selected = useMemo(
    () => new Set(slots.filter((ms) => blocks.has(blockOf(ms, tz)))),
    [slots, blocks, tz]
  );

  function change(next: Set<string>) {
    setBlocks(next);
    setDirty(true);
  }
  // Rebuild from the visible slots, keeping blocks in hidden hours.
  function paint(nextSlots: Set<number>) {
    const next = new Set(blocks);
    for (const ms of slots) next.delete(blockOf(ms, tz));
    for (const ms of nextSlots) next.add(blockOf(ms, tz));
    change(next);
  }

  if (!isFirebaseConfigured) {
    return <p className="muted">{t("This feature is unavailable until setup is complete.")}</p>;
  }

  if (auth === "error" && !uid) return <ConnectionNotice />;
  if (failed) return (
    <div className="notice notice-warn connection-notice">
      <span role="alert"><b>{t("Couldn’t load your schedule")}</b> {t("Try again before making changes. Your saved times haven’t been replaced.")}</span>
      <button className="btn btn-sm" type="button" onClick={retry}>{t("Try again")}</button>
    </div>
  );
  if (schedule === undefined || uid !== auth) return <p className="muted">{t("Loading…")}</p>;

  const statusText =
    saveState === "error" && !dirty
      ? t("Couldn't save")
      : dirty || saveState === "saving"
      ? t("Saving…")
      : saveState === "saved"
      ? t("Saved")
      : "";

  return (
    <div>
      <div className={embedded ? "settings-section-head" : "page-head page-head-row"}>
        <div>
          {embedded ? <h2>{t("My schedule")}</h2> : <h1 className="page-title">{t("My schedule")}</h1>}
          <p className="page-sub">
            {isNative ? say("每周通常有空的时间，可以一键填进投票。", "Times you’re usually free, ready to fill in when you answer a poll.")
              : t("Save your usual weekly availability here. Choose “Fill from my schedule” in a poll to reuse it in that poll’s time zone.")}
          </p>
        </div>
        {statusText && (
          <span className={`save-pill ${saveState === "error" && !dirty ? "warn" : dirty || saveState === "saving" ? "busy" : "ok"}`} role="status">
            <span className="dot" />
            {statusText}
            {saveState === "error" && !dirty && (
              <button className="link-btn" type="button" onClick={() => setDirty(true)}>
                {t("Try again")}
              </button>
            )}
          </span>
        )}
      </div>

      {!signedIn && !isNative && (
        <div className="fill-bar schedule-device-note">
          <Icon name="user" className="icon-brand" />
          <span>
            {t("Your schedule is available on this device. Sign in to use it on your other devices.")}{" "}
            <button
              type="button"
              className="link-btn link-inline"
              disabled={signingIn}
              onClick={() => {
                setSigningIn(true);
                signInWithGoogle()
                  .catch(() => {})
                  .finally(() => setSigningIn(false));
              }}
            >
              {t("Sign in with Google")}
            </button>
          </span>
        </div>
      )}

      <section className="card">
        <div className="schedule-tools">
          <div className={isNative ? "schedule-tz zone-row" : "schedule-tz"}>
            <TimezonePicker
              value={tz}
              onChange={(z) => {
                setTz(z);
                setCalBusy(new Set());
                setDirty(true);
              }}
              label={t("My time zone")}
            />
          </div>
          <div className="schedule-presets">
            <span className="field-label">{t("Quick start")}</span>
            <div className="chips">
              {PRESETS.map((p) => (
                <button
                  type="button"
                  key={p.label}
                  className="chip"
                  onClick={() => {
                    const next = new Set(blocks);
                    for (const d of p.days)
                      for (let m = p.start * 60; m < p.end * 60; m += 30) next.add(blockKey(d, m));
                    change(next);
                  }}
                >
                  <Icon name="plus" size={14} /> {t(p.label)}
                </button>
              ))}
              {blocks.size > 0 && (
                <button type="button" className="chip" onClick={() => change(new Set())}>
                  <Icon name="x" size={14} /> {t("Clear all")}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Reads one upcoming week; the note says which, so one-off events can be cleaned up. */}
        <div className="fill-box schedule-import">
          <CalendarImport
            slots={slots}
            granularityMin={30}
            tz={tz}
            weekly
            selected={selected}
            onFill={(next) => paint(next)}
            onBusy={setCalBusy}
            afterNote={t("Unmark anything that's only free that week.")}
          />
        </div>

        <div className="results-head schedule-grid-head">
          <p className="board-hint board-hint-inline">
            {t("Click or drag to mark when you're usually free.")}
          </p>
          {calBusy.size > 0 && (
            <span className="legend">
              <span className="swatch swatch-me" />
              <span>{t("Free")}</span>
              <span className="swatch swatch-busy" />
              <span>{t("Busy on calendar")}</span>
            </span>
          )}
          <button type="button" className="link-btn" onClick={() => setFullDay((f) => !f)}>
            {fullDay ? t("Show {a} – {b} only", { a: hourText(DAY_START), b: hourText(DAY_END) }) : t("Show all 24 hours")}
          </button>
        </div>
        {phone ? (
          <DayList
            slots={slots}
            tz={tz}
            weekdayOnly
            selected={selected}
            onChange={paint}
            othersFree={new Map()}
            othersTotal={0}
            busy={calBusy}
          />
        ) : (
          <AvailabilityGrid slots={slots} tz={tz} weekdayOnly selected={selected} onChange={paint} busy={calBusy} />
        )}
        <p className="hint schedule-note">
          <Icon name="info" className="icon-brand" />{" "}
          {t("Private to you. Nothing is filled in automatically: in each poll you choose when to use it, and you can still adjust that week.")}
        </p>
      </section>
    </div>
  );
}
