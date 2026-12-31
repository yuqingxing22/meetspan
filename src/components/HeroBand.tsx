import { useMemo, useState } from "react";
import { DateTime } from "luxon";
import DayBand from "./DayBand";
import Icon from "./Icon";
import { detectTz, tzInfo } from "../lib/slots";
import { hourComfort } from "../lib/comfort";
import { getLang, t } from "../lib/i18n";
import { usePrefs } from "../lib/prefs";
import { tick } from "../lib/native";

const CAST = [
  { name: "Mei", tz: "Asia/Shanghai", color: "#BE185D" },
  { name: "Alex", tz: "Europe/London", color: "#0E7490" },
  { name: "Sam", tz: "America/New_York", color: "#B45309" },
  { name: "Priya", tz: "Asia/Kolkata", color: "#7C3AED" },
  { name: "Jo", tz: "America/Los_Angeles", color: "#047857" },
  { name: "Liam", tz: "Australia/Sydney", color: "#1D4ED8" },
];

/** A local wall-clock preview. Move the time only on user input. */
export default function HeroBand() {
  const myTz = usePrefs().tz || detectTz();
  const cast = useMemo(() => {
    const mine = DateTime.now().setZone(myTz).offset;
    const picked: typeof CAST = [];
    // Two people far from the visitor, and from each other.
    for (const c of CAST) {
      const off = DateTime.now().setZone(c.tz).offset;
      if (Math.abs(off - mine) < 180) continue;
      if (picked.some((p) => Math.abs(DateTime.now().setZone(p.tz).offset - off) < 180)) continue;
      picked.push(c);
      if (picked.length === 2) break;
    }
    return picked;
  }, [myTz]);

  const [step, setStep] = useState(20);
  const start = DateTime.now().setZone(myTz).set({
    hour: Math.floor(step / 2), minute: (step % 2) * 30, second: 0, millisecond: 0,
  });
  const ms = start.toMillis();
  const lang = getLang();
  const people = useMemo(() => [
    { id: "me", name: t("You"), tz: myTz, color: "var(--accent-base)", city: tzInfo(myTz).city },
    ...cast.map((c) => ({ ...c, id: c.name, city: tzInfo(c.tz).city })),
  ], [cast, myTz, lang]);

  function move(value: number) {
    setStep(value);
    tick();
  }

  return (
    <section className="heroband card" aria-label={t("Time zone preview")}>
      <div className="heroband-head">
        <h2><Icon name="globe" size={17} />{t("Time zone preview")}</h2>
        <span>{start.toFormat("ccc, LLL d")}</span>
      </div>
      <div className="heroband-time">
        <span className="heroband-clock">{start.toFormat("h:mm a")}</span>
        <span className="heroband-zone">{t("your time")}</span>
        <div className="heroband-controls">
          <button type="button" disabled={step === 0} aria-label={t("30 minutes earlier")} onClick={() => move(step - 1)}>
            <Icon name="chevronLeft" size={19} />
          </button>
          <button type="button" disabled={step === 47} aria-label={t("30 minutes later")} onClick={() => move(step + 1)}>
            <Icon name="chevronRight" size={19} />
          </button>
        </div>
      </div>
      <div className="heroband-axis">
        <DayBand startMs={ms} people={people} />
        <input
          type="range"
          className="heroband-slider"
          min={0}
          max={47}
          step={1}
          value={step}
          aria-label={t("Meeting time on your clock")}
          aria-valuetext={start.toFormat("h:mm a")}
          onChange={(e) => move(Number(e.target.value))}
        />
      </div>
      <p className="heroband-guide">{t("Drag the timeline to compare local times.")}</p>
      <ul className="heroband-people" aria-live="polite" aria-atomic="true">
        {people.map((p) => {
          const dt = start.setZone(p.tz);
          const c = hourComfort(dt.hour * 60 + dt.minute);
          const differentDay = dt.toISODate() !== start.toISODate();
          return (
            <li key={p.id} className={`tod-${c}`}>
              <span aria-hidden="true" className="avatar avatar-sm" style={{ background: p.color }}>
                {p.name.charAt(0)}
              </span>
              <span className="heroband-who">
                <b>{p.name}</b>
                <span>{p.city}</span>
              </span>
              <span className={`heroband-date${differentDay ? " changed" : ""}`}>{dt.toFormat("LLL d")}</span>
              <span className="heroband-local">
                {c === "night" && <><Icon name="moon" size={14} /><span className="sr-only">{t("Night")}</span></>}
                {dt.toFormat("h:mm a")}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
