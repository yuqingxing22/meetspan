import { accountKey } from "./accountStorage";
import { isNative } from "./native";
import type { WeeklySchedule } from "./schedule";
import type { Overview, PrivateMeeting } from "./socialTypes";
import type { Participant, PollMeta } from "./types";

/**
 * What the app showed last, kept on the phone: it opens with something to read,
 * and without a connection the next meeting and its link are still there. The
 * website keeps no such copy, since a browser may be shared.
 */
const OWNER = "meetspan.copyOwner";
const PREFIX = "copy.";
/** Most polls kept, and the characters they may take together. Drafts and keys share the same storage. */
const MAX_POLLS = 24;
const MAX_ONE = 150_000;
const MAX_ALL = 1_000_000;

export interface PollCopy {
  pollId: string;
  at: number;
  meta: PollMeta;
  participants: Participant[];
  /** Set for polls on the home list; an invitation that was only looked at has none. */
  role?: "organizer" | "guest";
  fresh?: number;
}

/** Whose copies are on this phone, known before the sign-in has been restored. */
export function copyOwner(): string | null {
  if (!isNative) return null;
  try {
    return localStorage.getItem(OWNER);
  } catch {
    return null;
  }
}

function read<T>(name: string, uid: string): T | undefined {
  if (!isNative) return;
  try {
    return JSON.parse(localStorage.getItem(accountKey(PREFIX + name, uid)) || "null") ?? undefined;
  } catch {
    return;
  }
}

function write(name: string, uid: string, value: unknown) {
  if (!isNative || !uid) return;
  const key = accountKey(PREFIX + name, uid);
  try {
    const text = JSON.stringify(value);
    if (text.length > MAX_ONE) return localStorage.removeItem(key);
    localStorage.setItem(key, text);
    localStorage.setItem(OWNER, uid);
  } catch {
    // Full storage must never cost a draft: give this copy's space back.
    try { localStorage.removeItem(key); } catch { /* unavailable */ }
  }
}

const prefix = (uid: string) => accountKey(PREFIX + "poll.", uid);

/** Every poll kept for this account, newest copy first. */
export function pollCopies(uid: string): PollCopy[] {
  if (!isNative) return [];
  const out: PollCopy[] = [];
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(prefix(uid))) continue;
      const copy = read<PollCopy>("poll." + key.slice(prefix(uid).length), uid);
      if (copy?.meta && Array.isArray(copy.participants)) out.push(copy);
    }
  } catch { /* unavailable */ }
  return out.sort((a, b) => b.at - a.at);
}

export const pollCopy = (pollId: string, uid: string | null) =>
  uid ? read<PollCopy>("poll." + pollId, uid) : undefined;

/** Keep what a poll's own page just received. Its place on the home list stays as it was. */
export function keepPoll(pollId: string, uid: string, meta: PollMeta, participants: Participant[]) {
  if (!isNative) return;
  const old = pollCopy(pollId, uid);
  write("poll." + pollId, uid, { role: old?.role, fresh: old?.fresh, pollId, at: Date.now(), meta, participants } satisfies PollCopy);
  trim(uid);
}

export function dropPoll(pollId: string, uid?: string) {
  if (!isNative) return;
  try { localStorage.removeItem(accountKey(PREFIX + "poll." + pollId, uid)); } catch { /* unavailable */ }
}

/** The home list as it just loaded. Once all of it has, polls no longer on it are forgotten. */
export function keepHome(uid: string, cards: Omit<PollCopy, "at">[], complete: boolean) {
  if (!isNative) return;
  const listed = new Set(cards.map((c) => c.pollId));
  if (complete) for (const old of pollCopies(uid)) if (old.role && !listed.has(old.pollId)) dropPoll(old.pollId, uid);
  const at = Date.now();
  for (const c of cards) write("poll." + c.pollId, uid, { ...c, at });
  trim(uid);
}

function trim(uid: string) {
  let size = 0;
  pollCopies(uid).forEach((copy, i) => {
    size += JSON.stringify(copy).length;
    if (i >= MAX_POLLS || size > MAX_ALL) dropPoll(copy.pollId, uid);
  });
}

/** Friends, groups and invite-only polls, as last synced. */
export const overviewCopy = (uid: string) => read<Overview>("overview", uid);
export function keepOverview(uid: string, data: Overview) {
  if (!isNative) return;
  write("overview", uid, { ...data, code: null });
  const listed = new Set(data.cards.map((c) => c.id));
  const start = accountKey(PREFIX + "private.", uid);
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(start) && !listed.has(key.slice(start.length))) localStorage.removeItem(key);
    }
  } catch { /* unavailable */ }
}
export const privateCopy = (id: string, uid: string | null) => uid ? read<PrivateMeeting>("private." + id, uid) : undefined;
/** The usual week, so that two phones can compare free times anywhere. */
export const scheduleCopy = (uid: string) => read<WeeklySchedule>("schedule", uid);
export const keepSchedule = (uid: string, s: WeeklySchedule | null) => write("schedule", uid, s);
export const keepPrivate = (uid: string, m: PrivateMeeting) => write("private." + m.id, uid, m);

/** Another account took over: nothing of the one before stays readable here. */
export function claimCopies(uid: string) {
  const before = copyOwner();
  if (before && before !== uid) forgetCopies(before);
}

/** Signing out leaves nothing of this account's polls to read on the phone. */
export function forgetCopies(uid: string) {
  if (!isNative) return;
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(accountKey(PREFIX, uid))) localStorage.removeItem(key);
    }
    if (localStorage.getItem(OWNER) === uid) localStorage.removeItem(OWNER);
  } catch { /* unavailable */ }
}
