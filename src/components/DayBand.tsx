import { DateTime } from "luxon";
import { avatarColor, initial } from "../lib/avatar";
import { hourComfort } from "../lib/comfort";

export interface BandPerson {
  id: string;
  name: string;
  tz: string;
  /** Dimmed with a strike when they can't make this time. */
  away?: boolean;
  /** Avatar colour; defaults to the stable colour for `id`. */
  color?: string;
}

interface Props {
  /** The moment to show (UTC epoch-ms): where on their own day it lands for each person. */
  startMs: number;
  people: BandPerson[];
  /** No hour scale under the band. */
  compact?: boolean;
  className?: string;
}

/** People this close on the clock share one pin. */
const CLUSTER_MIN = 50;

/**
 * MeetSpan's signature view: one band is a whole day on the clock, midnight
 * to midnight, shaded from night through dawn, daylight and dusk. Each person
 * is pinned where the moment falls on *their* day, so "3 PM for you" visibly
 * lands in the middle of someone else's night.
 */
export default function DayBand({ startMs, people, compact, className }: Props) {
  const placed = people
    .map((p) => {
      const dt = DateTime.fromMillis(startMs, { zone: p.tz });
      return { ...p, minute: dt.hour * 60 + dt.minute, label: dt.toFormat("h:mm a ccc") };
    })
    .sort((a, b) => a.minute - b.minute);

  const clusters: (typeof placed)[] = [];
  for (const p of placed) {
    const last = clusters[clusters.length - 1];
    if (last && p.minute - last[0].minute <= CLUSTER_MIN) last.push(p);
    else clusters.push([p]);
  }

  const hour = (h: number) => DateTime.fromObject({ hour: h % 24 }).toFormat("h a");

  return (
    <div className={`dayband${compact ? " dayband-compact" : ""}${className ? ` ${className}` : ""}`}>
      <div
        className="dayband-track"
        role="img"
        aria-label={placed.map((p) => `${p.name}: ${p.label}`).join("; ")}
      >
        <span className="dayband-sun" aria-hidden="true" />
        {clusters.map((group) => {
          const mid = group.reduce((s, p) => s + p.minute, 0) / group.length;
          const inset = 13 + 9 * Math.min(group.length - 1, 2);
          return (
            <span
              key={group.map((p) => p.id).join("|")}
              className="dayband-pin"
              // Kept off the rounded ends so a pin at midnight isn't cut in half.
              style={{ left: `clamp(${inset}px, ${(mid / 1440) * 100}%, calc(100% - ${inset}px))` }}
            >
              {(group.length > 3 ? group.slice(0, 2) : group).map((p) => (
                <span
                  key={p.id}
                  className={`dayband-dot${p.id === "me" ? " self" : ""}${p.away ? " away" : ""} tod-${hourComfort(p.minute)}`}
                  style={{ background: p.color ?? avatarColor(p.id) }}
                  title={`${p.name} · ${p.label}`}
                >
                  {initial(p.name)}
                </span>
              ))}
              {group.length > 3 && (
                <span className="dayband-dot dayband-more" title={group.slice(2).map((p) => p.name).join(", ")}>
                  +{group.length - 2}
                </span>
              )}
            </span>
          );
        })}
      </div>
      {!compact && (
        <div className="dayband-scale" aria-hidden="true">
          <span>{hour(0)}</span>
          <span>{hour(6)}</span>
          <span>{hour(12)}</span>
          <span>{hour(18)}</span>
          <span>{hour(0)}</span>
        </div>
      )}
    </div>
  );
}
