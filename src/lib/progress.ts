import { DateTime } from "luxon";
import type { Participant, PollMeta } from "./types";

const same = (name: string) => name.trim().toLowerCase();

/** Expected names that haven't answered yet. */
export function waitingOn(meta: Pick<PollMeta, "expected">, participants: readonly Pick<Participant, "codename">[]): string[] {
  const answered = new Set(participants.map((p) => same(p.codename)));
  return (meta.expected ?? []).filter((n) => !answered.has(same(n)));
}

/** The deadline is a whole day on the organizer's calendar. */
export function deadlinePassed(meta: Pick<PollMeta, "deadline" | "organizerTz">, now = Date.now()): boolean {
  return !!meta.deadline && DateTime.fromMillis(now, { zone: meta.organizerTz }).toISODate()! > meta.deadline;
}

/** Every date offered has gone by. A weekly poll has no last date. */
export function datesPassed(meta: Pick<PollMeta, "dateMode" | "slots" | "granularityMin">, now = Date.now()): boolean {
  return meta.dateMode !== "weekly" && meta.slots.length > 0
    && meta.slots[meta.slots.length - 1] + meta.granularityMin * 60_000 <= now;
}

/** Nothing more to wait for: others have answered, and either everyone expected has or the deadline is over. */
export function readyToDecide(meta: PollMeta, participants: readonly Participant[], now = Date.now()): boolean {
  if (meta.status !== "open" || meta.finalized || datesPassed(meta, now)) return false;
  if (!participants.some((p) => p.ownerUid !== meta.organizerUid)) return false;
  return deadlinePassed(meta, now) || (!!meta.expected?.length && !waitingOn(meta, participants).length);
}
