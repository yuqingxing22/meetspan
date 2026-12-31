import { useState } from "react";
import { attendance, confirmedTiming } from "../lib/finalized";
import { joinNames, t } from "../lib/i18n";
import { repeatEndLabel, sessionInFirstWeek } from "../lib/repeat";
import { formatRange, tzInfo } from "../lib/slots";
import type { Session } from "../lib/overlap";
import type { Participant, PollMeta } from "../lib/types";
import Dialog from "./Dialog";
import Icon from "./Icon";

interface Props {
  meta: PollMeta;
  name: string;
  sessions: Session[];
  participants: Participant[];
  onClose: () => void;
  onConfirm: () => Promise<void>;
}

export default function ConfirmTime({ meta, name, sessions, participants, onClose, onConfirm }: Props) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const { unavailable, flexible } = attendance(sessions, participants, meta.granularityMin);
  const { durationMin } = confirmedTiming(sessions);
  const weekly = meta.dateMode === "weekly";
  const times = sessions.map((s) => sessionInFirstWeek(meta, s)).sort((a, b) => a.startMs - b.startMs);
  const available = new Set(meta.slots);
  const invalid = sessions.some((s) => {
    for (let ms = s.startMs; ms < s.endMs; ms += meta.granularityMin * 60000) {
      if (!available.has(ms)) return true;
    }
    return false;
  });
  const overlaps = times.some((s, i) => i > 0 && times[i - 1].endMs > s.startMs);
  async function confirm() {
    if (busy || invalid || overlaps) return;
    setBusy(true);
    setFailed(false);
    try {
      await onConfirm();
    } catch {
      setBusy(false);
      setFailed(true);
    }
  }

  return (
    <Dialog title={t("Review meeting time")} className="modal-narrow confirm-time" onClose={onClose} busy={busy}>
      <h3>{name}</h3>
      <p className="review-zone"><Icon name="globe" />{tzInfo(meta.organizerTz).city}</p>
      <ul className="review-times">
        {times.map((s) => (
          <li key={s.startMs}>
            <Icon name="calendar" />
            <span>{formatRange(s.startMs, s.endMs, meta.organizerTz)}</span>
          </li>
        ))}
      </ul>
      <p className="review-zone">
        <Icon name="clock" />
        {t(times.length === 1 ? "{n} minutes" : "{n} minutes each", { n: durationMin })}
        {weekly && ` · ${t("repeats every week")}`}
        {weekly && meta.repeatEnd && ` · ${repeatEndLabel(meta.repeatEnd)}`}
      </p>
      {flexible.length > 0 && <p className="notice notice-warn">{t("If needed for {names}", { names: joinNames(flexible) })}</p>}
      {unavailable.length > 0 && <p className="notice notice-warn">{t("Not available for the full meeting: {names}", { names: joinNames(unavailable) })}</p>}
      <p className="hint">{t(meta.finalized
        ? "This will replace the time on the invite page. Let guests know about the change."
        : "Guests will see the time on the invite page. You can review the email before sending it.")}</p>
      {(invalid || overlaps || failed) && <p role="alert" className="error-text">{t(invalid
        ? "The poll dates changed. Choose a time again."
        : overlaps ? "These times overlap. Go back and select separate times."
        : "We couldn’t confirm this time. Your selection is still here. Try again.")}</p>}
      <div className="btn-row modal-actions">
        <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>{t("Back")}</button>
        <button type="button" className="btn btn-primary" onClick={confirm} disabled={busy || invalid || overlaps}>
          {busy ? t("Confirming…") : failed ? t("Try again") : t("Confirm time")}
        </button>
      </div>
    </Dialog>
  );
}
