import { DateTime } from "luxon";
import DayBand from "../components/DayBand";
import Icon from "../components/Icon";
import type { ResultProps } from "../components/ResultPanel";
import { comfortLabel, windowComfort, worstComfort } from "../lib/comfort";
import { sameTimes } from "../lib/finalized";
import { joinNames, t } from "../lib/i18n";
import { eachChoice, type Session } from "../lib/overlap";
import { sessionsInFirstWeek } from "../lib/repeat";
import { localRange } from "../lib/slots";
import { say } from "../lib/social";
import type { Participant } from "../lib/types";

interface Option {
  sessions: Session[];
  title?: string;
  stretched?: string[];
}

/** The best time on a card with everyone's local hour, then the other ways to make it work as rows. */
export default function Best({ result, meta, participants, nameOf, onUse, confirmed }: ResultProps) {
  const weekly = meta.dateMode === "weekly";
  const range = (s: Session) => localRange(s.startMs, s.endMs, meta.organizerTz, weekly);
  const choices = eachChoice(result.suggestions);
  const usable = choices.filter((s) => s.sessions?.length);
  const notes = choices.filter((s) => !s.sessions?.length);
  const options: Option[] = [
    ...(result.kind === "ok" ? [{ sessions: result.sessions }] : []),
    ...usable.map((s) => ({ sessions: s.sessions!, title: s.kind === "better_days" ? undefined : s.title, stretched: s.stretched })),
  ];
  const [top, ...rest] = options;
  return (
    <div className="best">
      {result.kind !== "ok" && top && (
        <p className="ios-footnote">{say("没有所有人都合适的时间，先看最接近的。", "No time works for everyone. These come closest.")}</p>
      )}
      {top && <TopOption option={top} {...{ meta, participants, nameOf, onUse, range }} set={sameTimes(top.sessions, confirmed)} total={result.total} />}
      {notes.map((s) => <p key={s.title} className="ios-footnote">{s.detail}</p>)}
      {rest.length > 0 && (
        <section className="ios-section">
          <h2>{say("其他办法", "Other options")}</h2>
          <div className="ios-rows">
            {rest.map((o) => {
              const shown = sessionsInFirstWeek(meta, o.sessions);
              return (
                <button type="button" className="ios-line" key={(o.title ?? "") + shown[0].startMs} onClick={() => onUse(o.sessions)}>
                  {o.title
                    ? <span className="ios-line-label">{o.title}<small>{shown.map((s) => <span key={s.startMs}>{range(s)}</span>)}</small></span>
                    : <span className="ios-line-label">{range(shown[0])}<small>{t("{n} of {total} free", { n: shown[0].count, total: result.total })}</small></span>}
                  <Icon name="chevronRight" size={16} className="ios-line-chevron" />
                </button>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

function TopOption({ option, meta, participants, nameOf, onUse, range, set, total }: Pick<ResultProps, "meta" | "participants" | "nameOf" | "onUse"> & {
  option: Option;
  range: (s: Session) => string;
  /** Already the confirmed time. */
  set: boolean;
  total: number;
}) {
  const { sessions, title, stretched = [] } = option;
  const shown = sessionsInFirstWeek(meta, sessions);
  const first = shown[0];
  const missing = [...new Set(sessions.flatMap((s) => s.missing))];
  const free = Math.min(...sessions.map((s) => s.count));
  const everyone = !missing.length && !stretched.length;
  // One line per time zone: whoever shares a clock shares a line.
  const zones = new Map<string, Participant[]>();
  for (const p of participants) if (!missing.includes(p.id)) zones.set(p.tz, [...(zones.get(p.tz) ?? []), p]);
  const here = DateTime.fromMillis(first.startMs, { zone: meta.organizerTz });
  const lines = [...zones].map(([tz, people]) => {
    const at = DateTime.fromMillis(first.startMs, { zone: tz });
    const comfort = worstComfort(shown, tz);
    return {
      tz, comfort, offset: at.offset,
      word: comfort === "day" ? ""
        : comfort === windowComfort(first.startMs, first.endMs, tz) ? comfortLabel(first.startMs, tz, comfort)
        : comfort === "night" ? say("有一场在深夜", "one is late at night") : say("有一场不在工作时间", "one is outside work hours"),
      names: people.length > 3
        ? say(`${people[0].codename} 等 ${people.length} 人`, `${people[0].codename} and ${people.length - 1} others`)
        : joinNames(people.map((p) => p.codename)),
      time: at.toFormat(at.toISODate() === here.toISODate() ? "h:mm a" : "h:mm a ccc"),
    };
  }).sort((a, b) => a.offset - b.offset);
  const plain = lines.length < 2 && lines.every((l) => l.comfort === "day" && l.time === here.toFormat("h:mm a"));
  return (
    <section className="option-card best-card">
      <div className="option-top">
        <span className={`badge badge-${everyone ? "ok" : "brand"}`}>{everyone ? say("所有人都有空", "Everyone is free") : title ?? t("{n} of {total} free", { n: free, total })}</span>
        {!everyone && title && <span className="muted small">{t("{n} of {total} free", { n: free, total })}</span>}
      </div>
      {shown.map((s) => <div key={s.startMs} className="option-title">{range(s)}</div>)}
      {!plain && <>
        <DayBand
          startMs={first.startMs}
          people={participants.map((p) => ({ id: p.id, name: p.codename, tz: p.tz, away: missing.includes(p.id) }))}
        />
        {shown.length > 1 && <p className="best-first">{t("First session in each time zone")}</p>}
        <ul className="best-zones">
          {lines.map((l) => (
            <li key={l.tz} data-comfort={l.comfort}>
              <span>{l.names}</span>
              <b>{l.comfort === "night" && <Icon name="moon" size={14} />}{l.time}{l.word && <small>{l.word}</small>}</b>
            </li>
          ))}
        </ul>
      </>}
      {stretched.length > 0 && <p className="best-note">{t("If needed for {names}", { names: joinNames(stretched.map(nameOf)) })}</p>}
      {missing.length > 0 && (
        <p className="best-note" data-missing>
          {t(sessions.length > 1 ? "{names} can't make every session" : "{names} can't make it", { names: joinNames(missing.map(nameOf)) })}
        </p>
      )}
      <button type="button" className="btn btn-primary btn-block" disabled={set} onClick={() => onUse(sessions)}>
        {set ? say("已经定在这个时间", "This is the confirmed time")
          : sessions.length > 1 ? say("选这几个时间", "Choose these times") : say("选这个时间", "Choose this time")}
      </button>
    </section>
  );
}
