import { sameTimes } from "../lib/finalized";
import { sessionsInFirstWeek } from "../lib/repeat";
import { DateTime } from "luxon";
import Icon from "./Icon";
import DayBand from "./DayBand";
import { formatRange, localRange } from "../lib/slots";
import { isNative } from "../lib/native";
import { windowComfort, type Comfort } from "../lib/comfort";
import type { ComputeResult, Session } from "../lib/overlap";
import type { Participant, PollMeta } from "../lib/types";
import { joinNames, t } from "../lib/i18n";

interface Props {
  result: ComputeResult;
  meta: PollMeta;
  participants: Participant[];
  nameOf: (id: string) => string;
  onUse: (sessions: Session[]) => void;
  /** Preview an option on the grid (null when the pointer leaves it). */
  onHover?: (sessions: Session[] | null) => void;
  confirmed: Session[];
}

function OptionCard({
  sessions,
  label,
  tone,
  detail,
  meta,
  participants,
  nameOf,
  total,
  primary,
  onUse,
  onHover,
  chosen,
  stretched = [],
}: {
  stretched?: string[];
  sessions: Session[];
  label: string;
  tone: "ok" | "brand" | "muted";
  detail?: string;
  meta: PollMeta;
  participants: Participant[];
  nameOf: (id: string) => string;
  total: number;
  primary: boolean;
  onUse: (sessions: Session[]) => void;
  onHover?: (sessions: Session[] | null) => void;
  chosen: boolean;
}) {
  const displayed = sessionsInFirstWeek(meta, sessions);
  const first = displayed[0];
  const missing = Array.from(new Set(sessions.flatMap((s) => s.missing)));
  const minFree = Math.min(...sessions.map((s) => s.count));
  // Each person's worst hour across the option's sessions, in their timezone.
  const rank: Record<Comfort, number> = { day: 0, edge: 1, night: 2 };
  const comfortOf = (tz: string): Comfort =>
    displayed
      .map((s) => windowComfort(s.startMs, s.endMs, tz))
      .reduce((a, c) => (rank[c] > rank[a] ? c : a), "day" as Comfort);
  const attending = participants.filter((p) => !missing.includes(p.id));
  const nightNames = attending.filter((p) => comfortOf(p.tz) === "night").map((p) => p.codename);
  const edgeNames = attending.filter((p) => comfortOf(p.tz) === "edge").map((p) => p.codename);
  return (
    <div
      className={`option-card${chosen ? " chosen" : ""}`}
      onFocus={() => onHover?.(sessions)}
      onBlur={() => onHover?.(null)}
      onMouseEnter={() => onHover?.(sessions)}
      onMouseLeave={() => onHover?.(null)}
    >
      <div className="option-top">
        <span className={`badge badge-${tone}`}>{label}</span>
        <span className="muted small">
          {t("{n} of {total} free", { n: minFree, total })}
          {sessions.length > 1 ? ` · ${t("{n} sessions", { n: sessions.length })}` : ""}
        </span>
      </div>
      {displayed.map((s, i) => (
        <div key={i} className="option-title">
          {(isNative ? localRange : formatRange)(s.startMs, s.endMs, meta.organizerTz, meta.dateMode === "weekly")}
        </div>
      ))}
      {detail && <p className="option-detail">{detail}</p>}
      <div className="bar">
        <span
          className={minFree === total ? "bar-ok" : ""}
          style={{ width: `${(minFree / Math.max(total, 1)) * 100}%` }}
        />
      </div>
      {sessions.length > 1 && <p className="hint">{t("First session in each time zone")}</p>}
      <DayBand
        startMs={first.startMs}
        people={participants.map((p) => ({ id: p.id, name: p.codename, tz: p.tz, away: missing.includes(p.id) }))}
      />
      <div className="chips chips-sm">
        {participants.map((p) => {
          const ok = !missing.includes(p.id);
          const local = DateTime.fromMillis(first.startMs, { zone: p.tz });
          const c = comfortOf(p.tz);
          return (
            <span
              key={p.id}
              className={`chip chip-static${!ok ? " chip-miss" : c === "night" ? " chip-night" : c === "edge" ? " chip-edge" : ""}`}
            >
              {ok && c === "night" && <Icon name="moon" size={12} />}
              {meta.requiredIds?.includes(p.id) && <span className="req-star" aria-label={t("must attend")}>★</span>}
              {p.codename} · {local.toFormat("h:mm a ccc")}
              {stretched.includes(p.id) && <span className="chip-flag">{t("if needed")}</span>}
            </span>
          );
        })}
      </div>
      {(nightNames.length > 0 || edgeNames.length > 0) && (
        <p className="comfort-text">
          {nightNames.length > 0 && (
            <span className="comfort comfort-night">
              <Icon name="moon" size={13} /> {t("Late night for {names}", { names: joinNames(nightNames) })}
            </span>
          )}
          {edgeNames.length > 0 && (
            <span className="comfort comfort-edge">
              {t("Outside work hours for {names}", { names: joinNames(edgeNames) })}
            </span>
          )}
        </p>
      )}
      {stretched.length > 0 && (
        <p className="option-detail">
          {t(
            stretched.length === 1
              ? "{names} would use a time marked “if needed”."
              : "{names} would use times marked “if needed”.",
            { names: joinNames(stretched.map(nameOf)) }
          )}
        </p>
      )}
      {missing.length > 0 && (
        <p className="miss-text">
          {t(sessions.length > 1 ? "{names} can't make every session" : "{names} can't make it", {
            names: joinNames(missing.map(nameOf)),
          })}
        </p>
      )}
      <button
        type="button"
        className={`btn btn-block ${chosen ? "btn-success" : primary ? "btn-primary" : ""}`}
        onClick={() => onUse(sessions)}
      >
        {chosen ? (
          <>
            <Icon name="check" /> {t("Open email draft")}
          </>
        ) : sessions.length > 1 ? (
          t("Review these times")
        ) : (
          t("Review this time")
        )}
      </button>
    </div>
  );
}

export default function ResultPanel({
  result,
  meta,
  participants,
  nameOf,
  onUse,
  onHover,
  confirmed,
}: Props) {
  const { total } = result;
  const common = { meta, participants, nameOf, total, onUse, onHover };
  const isChosen = (ss: Session[]) => sameTimes(ss, confirmed);

  return (
    <div className="options">
      {result.kind === "ok" ? (
        <OptionCard
          {...common}
          sessions={result.sessions}
          label={t("Recommended · everyone can make it")}
          tone="ok"
          primary
          chosen={isChosen(result.sessions)}
        />
      ) : (
        <div className="notice notice-warn">
          {t("No single time fits everyone for the full meeting. Here are the closest options.")}
        </div>
      )}

      {result.suggestions.map((s, i) =>
        s.sessions && s.sessions.length > 0 ? (
          <OptionCard
            {...common}
            key={i}
            sessions={s.sessions}
            label={s.title}
            tone={result.kind === "none" && i === 0 ? "brand" : "muted"}
            detail={s.detail}
            stretched={s.stretched}
            primary={result.kind === "none" && i === 0}
            chosen={isChosen(s.sessions)}
          />
        ) : (
          <div key={i} className="option-card option-note">
            <b>{s.title}</b>
            <p className="option-detail">{s.detail}</p>
          </div>
        )
      )}
    </div>
  );
}
