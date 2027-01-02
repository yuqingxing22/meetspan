import { finalizedSessions } from "./finalized";
import type { TimeWindow } from "./ranges";
import { nextOccurrence, sessionsInFirstWeek } from "./repeat";
import type { Card } from "./socialTypes";
import { DAYS } from "./tapCard";
import type { PollCard } from "./usePollCards";

const SPAN = DAYS * 86_400_000;

/** When a confirmed poll meets next, whoever goes. Nothing once it is all over. */
export function nextMeeting({ meta, participants = [] }: Pick<PollCard, "meta" | "participants">, now = Date.now()): TimeWindow | undefined {
  const next = meta?.finalized && nextOccurrence(meta, sessionsInFirstWeek(meta, finalizedSessions(meta, participants)), now);
  return next && { startMs: next.startMs, endMs: next.endMs };
}

/** A poll's confirmed meetings in the next two weeks that this person goes to. */
export function meetingsOf({ meta, participants = [] }: Pick<PollCard, "meta" | "participants">, uid: string | null, now = Date.now()): TimeWindow[] {
  if (!meta?.finalized) return [];
  const me = participants.find((p) => p.ownerUid === uid)?.id;
  const sessions = sessionsInFirstWeek(meta, finalizedSessions(meta, participants)).filter((s) => !me || !s.missing.includes(me));
  const out: TimeWindow[] = [];
  for (let from = now; out.length < 200;) {
    const next = nextOccurrence(meta, sessions, from);
    if (!next || next.startMs > now + SPAN) break;
    out.push({ startMs: next.startMs, endMs: next.endMs });
    from = next.endMs;
  }
  return out;
}

/** Everything confirmed in the next two weeks, from polls and private invitations. */
export function busyTimes(polls: readonly Pick<PollCard, "meta" | "participants">[], cards: readonly Card[], uid: string | null, now = Date.now()): TimeWindow[] {
  return [
    ...polls.flatMap((c) => meetingsOf(c, uid, now)),
    ...cards.filter((c) => c.state === "confirmed" && c.status !== "declined").map((c) => ({ startMs: c.start, endMs: c.start + c.minutes * 60_000 })),
  ].filter((w) => w.endMs > now && w.startMs < now + SPAN);
}
