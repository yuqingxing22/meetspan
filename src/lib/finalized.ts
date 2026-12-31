import type { Session } from "./overlap";
import type { Participant, PollMeta } from "./types";

/** Rebuild a Session for a saved start time (e.g. a finalized poll on reload). */
export function sessionAt(
  startMs: number,
  durationMin: number,
  meta: PollMeta,
  participants: Participant[]
): Session {
  const endMs = startMs + durationMin * 60_000;
  const { freeIds, flexibleIds, missing } = classifyAttendance(
    [{ startMs, endMs }], participants, meta.granularityMin
  );
  return {
    startMs, endMs, slotCount: Math.ceil(durationMin / meta.granularityMin),
    count: freeIds.length, freeIds, flexibleIds, missing, blockId: 0,
  };
}

/** The organizer's locked-in sessions, if the poll has been finalized. */
export function finalizedSessions(meta: PollMeta, participants: Participant[]): Session[] {
  const f = meta.finalized;
  if (!f) return [];
  return [...f.chosenSlots]
    .sort((a, b) => a - b)
    .map((ms) => sessionAt(ms, f.durationMin, meta, participants));
}

/** A fallback can be shorter than requested, or split into several meetings. */
export function confirmedTiming(sessions: Session[]) {
  if (!sessions.length) throw new Error("No meeting selected");
  const chosen = [...sessions].sort((a, b) => a.startMs - b.startMs);
  const durationMin = (chosen[0].endMs - chosen[0].startMs) / 60000;
  return {
    durationMin,
    sessionsPerWeek: chosen.length,
    chosenSlots: chosen.map((s) => s.startMs),
  };
}

export function sameTimes(a: Session[], b: Session[]): boolean {
  return a.length === b.length && a.every((x) =>
    b.some((y) => x.startMs === y.startMs && x.endMs === y.endMs)
  );
}

/** Classify by ID on the poll's original timeline, before moving recurring meetings. */
function classifyAttendance(
  sessions: Pick<Session, "startMs" | "endMs">[], people: Participant[], stepMin: number
) {
  const freeIds: string[] = [];
  const flexibleIds: string[] = [];
  const missing: string[] = [];
  for (const p of people) {
    const free = new Set(p.selectedSlots);
    const maybe = new Set(p.maybeSlots);
    let usesMaybe = false;
    const absent = sessions.some((s) => {
      for (let ms = s.startMs; ms < s.endMs; ms += stepMin * 60000) {
        if (free.has(ms)) continue;
        if (!maybe.has(ms)) return true;
        usesMaybe = true;
      }
      return false;
    });
    (absent ? missing : usesMaybe ? flexibleIds : freeIds).push(p.id);
  }
  return { freeIds, flexibleIds, missing };
}

export function attendance(sessions: Session[], people: Participant[], stepMin: number) {
  const { flexibleIds, missing } = classifyAttendance(sessions, people, stepMin);
  const names = new Map(people.map(p => [p.id, p.codename]));
  return { unavailable: missing.map(id => names.get(id)!), flexible: flexibleIds.map(id => names.get(id)!) };
}
