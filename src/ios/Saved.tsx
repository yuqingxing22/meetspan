import { DateTime } from "luxon";
import { useEffect, useState } from "react";
import { Avatar } from "../components/Avatar";
import DayBand from "../components/DayBand";
import Icon from "../components/Icon";
import { finalizedSessions } from "../lib/finalized";
import { getLang, t } from "../lib/i18n";
import { meetingService } from "../lib/meetingLink";
import { addSessionsToCalendar } from "../lib/nativeCalendar";
import { copyOwner, pollCopy, type PollCopy } from "../lib/offlineCopy";
import { pollDatesLabel, pollHoursLabel } from "../lib/pollLabel";
import { usePrefs } from "../lib/prefs";
import { seriesNote, sessionsInFirstWeek } from "../lib/repeat";
import { detectTz, localRange, tzInfo } from "../lib/slots";
import { say } from "../lib/social";
import { useToast } from "../lib/useToast";
import { Group, NavBar, OfflineNote } from "./kit";

/** The name, dates and state of a poll, from the copy on this phone. */
function Head({ copy, guest, tz }: { copy: PollCopy; guest?: boolean; tz: string }) {
  const { meta, participants } = copy;
  const title = meta.title || (guest ? t("When are you free?") : t("Meeting poll"));
  const set = finalizedSessions(meta, participants).length > 0;
  return (
    <>
      <NavBar title={title} back="/" />
      <header className="poll-head">
        <h1 className="page-title">{title}</h1>
        {!set && <p className="page-sub">{pollDatesLabel(meta, { tz })}{!guest && tz === meta.organizerTz && ` · ${pollHoursLabel(meta)}`}</p>}
        <p className="poll-facts">
          <span className={`status-pill ${set ? "set" : meta.status === "open" ? "ok" : "muted"}`}>
            <span className="dot" />{set ? t("Time set") : meta.status === "open" ? say("收集中", "Collecting") : t("Closed")}
          </span>
          {!set && meta.deadline && (
            <span className="deadline">{DateTime.fromISO(meta.deadline).toFormat(getLang() === "zh" ? "M月d日" : "LLL d")}{say("截止", " deadline")}</span>
          )}
          <span>{tzInfo(tz).city}</span>
        </p>
      </header>
    </>
  );
}

/** A poll on its way: what the list already knew of it is there from the start, and the rest follows. */
export function Opening({ pollId, uid, guest }: { pollId: string; uid: string | null; guest?: boolean }) {
  const [copy] = useState(() => pollCopy(pollId, uid ?? copyOwner()));
  const mine = usePrefs().tz || detectTz();
  useEffect(() => {
    const since = performance.now();
    return () => {
      // What was waited for fades in. What was there right away just is.
      if (performance.now() - since < 150) return;
      const root = document.documentElement;
      root.dataset.arriving = "";
      window.setTimeout(() => delete root.dataset.arriving, 600);
    };
  }, []);
  return (
    <div className="poll-app opening">
      {copy ? <Head copy={copy} guest={guest} tz={guest ? mine : copy.meta.organizerTz} /> : <NavBar title="" back="/" />}
      <p role="status" className="opening-wait"><i className="spinner" aria-hidden="true" /><span className="sr-only">{t("Loading…")}</span></p>
    </div>
  );
}

/** A poll as this phone last saw it: enough to get to the meeting, nothing that could be changed. */
export default function Saved({ copy, guest, retry }: { copy: PollCopy; guest?: boolean; retry: () => void }) {
  const { meta, participants } = copy;
  const tz = usePrefs().tz || detectTz();
  const { node, show } = useToast();
  const [now] = useState(Date.now);
  const title = meta.title || (guest ? t("When are you free?") : t("Meeting poll"));
  const name = meta.finalized?.meetingName || title;
  const locked = finalizedSessions(meta, participants);
  const shown = sessionsInFirstWeek(meta, locked);
  const weekly = meta.dateMode === "weekly";
  const note = seriesNote(meta, shown, tz);
  return (
    <div className="poll-app">
      <Head copy={copy} guest={guest} tz={tz} />
      <OfflineNote at={copy.at} now={now} retry={retry} />
      {shown.length > 0 && (
        <section className="poll-set">
          <small>{say("已定时间", "Confirmed")}</small>
          {shown.map((s) => <strong key={s.startMs}>{localRange(s.startMs, s.endMs, tz, weekly)}</strong>)}
          {note && <span>{note}</span>}
          <DayBand compact startMs={shown[0].startMs} people={participants.map((p) => ({ id: p.id, name: p.codename, tz: p.tz }))} />
          {meta.meetingLink && (
            <a className="btn" href={meta.meetingLink} target="_blank" rel="noopener noreferrer">
              <Icon name="video" size={18} /> {t("Join on {service}", { service: t(meetingService(meta.meetingLink)) })}
            </a>
          )}
          <button type="button" className="btn" onClick={() => void addSessionsToCalendar(meta, name, locked).catch(() => show(t("Couldn’t open Calendar. Try again.")))}>
            <Icon name="calendar" size={18} /> {say("添加到日历", "Add to calendar")}
          </button>
        </section>
      )}
      {participants.length > 0 && (
        <Group title={<>{say("已回复", "Replied")} · {participants.length}</>}>
          {participants.map((p) => (
            <div className="ios-line" key={p.id}>
              <Avatar person={{ id: p.id, name: p.codename }} />
              <span className="ios-line-label">{p.codename}<small>{tzInfo(p.tz).city}</small></span>
            </div>
          ))}
        </Group>
      )}
      <p className="ios-footnote">{say("连上网络后，就能修改时间和查看新回复。", "Reconnect to change times or see new replies.")}</p>
      {node}
    </div>
  );
}
