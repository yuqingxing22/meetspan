import { useState } from "react";
import Dialog from "../components/Dialog";
import Icon from "../components/Icon";
import { joinNames, t } from "../lib/i18n";
import { tick } from "../lib/native";
import { say } from "../lib/social";
import { RowButton } from "./kit";

/** What the list of shared times hands over; times are the ones people will see. */
export interface TimesView {
  days: { key: string; day: string; ranges: { startMs: number; label: string; starts: number[] }[] }[];
  clock: (start: number) => string;
  /** Who would join a meeting at this time in the middle of the night. */
  night: (start: number) => string[];
  length: string;
  perWeek: number;
  locked: Set<number>;
  /** Confirm one time. */
  use: (start: number) => void;
  picks: number[];
  toggle: (start: number) => void;
  clear: () => void;
  smart: () => void;
  /** More picks than meetings go out as an email asking which suits; otherwise they are confirmed. */
  send: { disabled: boolean; email: boolean; run: () => void };
}

const FIRST = 6;

/** Every time that suits everyone: open a stretch, tap a start. Offering several is a sheet of its own. */
export default function AllTimes({ view: v }: { view: TimesView }) {
  const ranges = v.days.flatMap((d) => d.ranges.map((r) => ({ ...r, day: d.day })));
  const [open, setOpen] = useState<number>();
  const [all, setAll] = useState(false);
  const [picking, setPicking] = useState(false);
  const several = v.perWeek > 1;
  const count = ranges.reduce((n, r) => n + r.starts.length, 0);
  if (!count) return null;
  const shown = all ? ranges : ranges.slice(0, FIRST);
  return (
    <section className="ios-section all-times">
      <h2>{say("大家都有空的时间", "Times that suit everyone")}</h2>
      <div className="ios-rows">
        {shown.map((r) => {
          const one = r.starts.length === 1;
          const isOpen = open === r.startMs;
          const late = r.starts.some((s) => v.night(s).length);
          return (
            <div key={r.startMs}>
              <button
                type="button"
                className="ios-line"
                aria-expanded={one || several ? undefined : isOpen}
                onClick={() => {
                  tick();
                  if (several) setPicking(true);
                  else if (one) v.use(r.starts[0]);
                  else setOpen(isOpen ? undefined : r.startMs);
                }}
              >
                <span className="ios-line-label">{r.day}</span>
                <span className="ios-line-value">
                  {late && <><Icon name="moon" size={14} /><span className="sr-only">{say("有人在深夜", "Late night for someone")}</span></>}
                  {r.label}
                </span>
                <Icon name={one || several ? "chevronRight" : "chevronDown"} size={16} className="ios-line-chevron" />
              </button>
              {isOpen && <Starts v={v} starts={r.starts} onPick={v.use} />}
            </div>
          );
        })}
        {ranges.length > shown.length && (
          <RowButton label={say(`显示全部 ${ranges.length} 段`, `Show all ${ranges.length}`)} chevron={false} onClick={() => setAll(true)} />
        )}
        {count > 1 && (
          <RowButton
            icon={several ? "calendar" : "mail"}
            label={several ? say(`选 ${v.perWeek} 个时间`, `Choose ${v.perWeek} times`) : say("选几个发给大家挑", "Email a few options")}
            onClick={() => { tick(); setPicking(true); }}
          />
        )}
      </div>
      {!several && <p className="ios-footnote">{say(`点开后选开始时间，会议 ${v.length}。`, `Open a stretch and tap a start. The meeting takes ${v.length}.`)}</p>}
      {picking && (
        <Dialog title={several ? say(`选 ${v.perWeek} 个时间`, `Choose ${v.perWeek} times`) : say("选几个发给大家挑", "Email a few options")} onClose={() => setPicking(false)}>
          <div className="pick-head">
            <p>{say(`大家都有空，每个 ${v.length}。`, `Everyone is free at all of these, ${v.length} each.`)}</p>
            <button type="button" className="btn" onClick={() => { tick(); v.smart(); }}>
              <Icon name="sparkles" size={17} /> {say("帮我选", "Pick for me")}
            </button>
          </div>
          {v.days.map((d) => (
            <section className="private-day" key={d.key}>
              <h3>{d.day}</h3>
              <Starts v={v} starts={d.ranges.flatMap((r) => r.starts)} picks={v.picks} onPick={v.toggle} />
            </section>
          ))}
          <div className="btn-row modal-actions">
            {v.picks.length > 0 && <button type="button" className="btn btn-ghost" onClick={v.clear}>{t("Clear")}</button>}
            <button type="button" className="btn btn-primary" disabled={v.send.disabled} onClick={() => { setPicking(false); v.send.run(); }}>{
              v.send.disabled ? say("先选时间", "Choose times first") : v.send.email ? say("发给大家", "Send to everyone")
                : v.picks.length === 1 ? say("定这个时间", "Confirm this time") : say(`定这 ${v.picks.length} 个时间`, `Confirm these ${v.picks.length}`)
            }</button>
          </div>
        </Dialog>
      )}
    </section>
  );
}

function Starts({ v, starts, picks, onPick }: { v: TimesView; starts: number[]; picks?: number[]; onPick: (start: number) => void }) {
  return (
    <div className="time-grid">
      {starts.map((s) => {
        const night = v.night(s);
        return (
          <button type="button" key={s} aria-pressed={picks?.includes(s)} data-set={v.locked.has(s) || undefined} onClick={() => { tick(); onPick(s); }}>
            {v.locked.has(s) && !picks && <Icon name="check" size={15} />}
            {v.clock(s)}
            {night.length > 0 && <><Icon name="moon" size={13} /><span className="sr-only">{t("Late night for {names}", { names: joinNames(night) })}</span></>}
          </button>
        );
      })}
    </div>
  );
}
