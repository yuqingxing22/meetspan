import { useEffect, useMemo, useRef, useState } from "react";
import { DateTime } from "luxon";
import DayBand from "./DayBand";
import Icon from "./Icon";
import { detectTz, tzInfo } from "../lib/slots";
import { hourComfort, type Comfort } from "../lib/comfort";
import { joinNames, t } from "../lib/i18n";
import { getPrefs } from "../lib/prefs";
import { tick } from "../lib/native";

const CAST = [
  { name: "Mei", tz: "Asia/Shanghai", color: "#BE185D" },
  { name: "Alex", tz: "Europe/London", color: "#0E7490" },
  { name: "Sam", tz: "America/New_York", color: "#B45309" },
  { name: "Priya", tz: "Asia/Kolkata", color: "#7C3AED" },
  { name: "Jo", tz: "America/Los_Angeles", color: "#047857" },
  { name: "Liam", tz: "Australia/Sydney", color: "#1D4ED8" },
];

/** Half-hour steps the slider covers: 6:00 to 23:30, the hours someone would propose. */
const FIRST = 12;
const LAST = 47;

/**
 * The landing page's live demo: drag a meeting time on your own clock and
 * watch where it lands on two other people's day. It plays by itself until
 * touched.
 */
export default function HeroBand() {
  const myTz = useMemo(() => getPrefs().tz || detectTz(), []);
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

  const [step, setStep] = useState(20); // 10:00
  const touched = useRef(false);
  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    let dir = 1;
    const id = window.setInterval(() => {
      if (touched.current) return;
      setStep((s) => {
        if (s >= 42) dir = -1;
        else if (s <= 16) dir = 1;
        return s + dir;
      });
    }, 900);
    return () => window.clearInterval(id);
  }, []);

  const start = DateTime.now()
    .setZone(myTz)
    .startOf("day")
    .plus({ minutes: step * 30 });
  const ms = start.toMillis();
  const people = [
    { id: "me", name: t("You"), tz: myTz, color: "var(--brand)" },
    ...cast.map((c) => ({ id: c.name, name: c.name, tz: c.tz, color: c.color })),
  ];
  const comfort = (tz: string): Comfort => {
    const dt = DateTime.fromMillis(ms, { zone: tz });
    return hourComfort(dt.hour * 60 + dt.minute);
  };
  const night = people.filter((p) => comfort(p.tz) === "night").map((p) => p.name);
  const edge = people.filter((p) => comfort(p.tz) === "edge").map((p) => p.name);
  const tone = night.length ? "night" : edge.length ? "edge" : "day";

  return (
    <div className="heroband card">
      <div className="heroband-head">
        <span className="eyebrow">{t("Try it")}</span>
        <span className={`heroband-verdict ${tone}`} role="status">
          {tone === "night" && <Icon name="moon" size={13} />}
          {tone === "day" && <Icon name="check" size={13} strokeWidth={2.6} />}
          {tone === "night"
            ? t("Late night for {names}", { names: joinNames(night) })
            : tone === "edge"
            ? t("Outside work hours for {names}", { names: joinNames(edge) })
            : t("Daytime for everyone")}
        </span>
      </div>
      <div className="heroband-time">
        <span className="heroband-clock">{start.toFormat("h:mm a")}</span>
        <span className="heroband-zone">{t("your time")}</span>
      </div>
      <input
        type="range"
        className="heroband-slider"
        min={FIRST}
        max={LAST}
        step={1}
        value={step}
        aria-label={t("Meeting time on your clock")}
        aria-valuetext={start.toFormat("h:mm a")}
        onChange={(e) => {
          touched.current = true;
          setStep(Number(e.target.value));
          tick();
        }}
        onPointerDown={() => (touched.current = true)}
      />
      <DayBand startMs={ms} people={people} />
      <ul className="heroband-people">
        {people.map((p) => {
          const dt = DateTime.fromMillis(ms, { zone: p.tz });
          const c = comfort(p.tz);
          return (
            <li key={p.id} className={`tod-${c}`}>
              <span className="avatar avatar-sm" style={{ background: p.color }}>
                {p.name.charAt(0)}
              </span>
              <span className="heroband-who">
                <b>{p.name}</b>
                <span>{tzInfo(p.tz).city}</span>
              </span>
              <span className="heroband-local">
                {c === "night" && <Icon name="moon" size={12} />}
                {dt.toFormat("h:mm a")}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
