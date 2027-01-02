import { accountKey } from "./accountStorage";
import { dropPoll } from "./offlineCopy";
import type { PollMeta } from "./types";
import { getPrefs, setPrefs } from "./prefs";

// Small localStorage helpers so a returning organizer keeps control of their
// poll, and a returning participant keeps their identity/selections.

const ADMIN_PREFIX = "meetspan.admin.";
const PART_PREFIX = "meetspan.participant.";
const MYPOLLS_KEY = "meetspan.mypolls";
/** Fired on window when this browser's poll list changes. */
export const MYPOLLS_EVENT = "meetspan:mypolls";

/** Ignore storage notifications for other accounts, preferences, and drafts. */
export function isPollStorageKey(key: string | null) {
  return key === null || key === accountKey(MYPOLLS_KEY) || key.startsWith(accountKey(PART_PREFIX));
}

function announce(): void {
  try {
    window.dispatchEvent(new Event(MYPOLLS_EVENT));
  } catch {
    /* not in a browser */
  }
}

export function saveAdminToken(pollId: string, token: string): void {
  try {
    localStorage.setItem(accountKey(ADMIN_PREFIX + pollId), token);
  } catch {
    /* ignore private-mode failures */
  }
}

export function loadAdminToken(pollId: string): string | null {
  try {
    return localStorage.getItem(accountKey(ADMIN_PREFIX + pollId));
  } catch {
    return null;
  }
}

/** A poll the organizer created on this browser (holds the admin token). */
export interface MyPoll {
  pollId: string;
  token: string;
  title: string;
  createdAt: number;
}

export interface MyPollEntry extends MyPoll {
  status?: PollMeta["status"];
  meta?: PollMeta;
}

/** Cloud records supply the current title and status. Only this browser
 * knows the private link, including links carried over from a guest session. */
export function mergeMyPolls(local: MyPoll[], remote: Map<string, PollMeta>): MyPollEntry[] {
  const byId = new Map<string, MyPollEntry>(local.map(p => [p.pollId, p]));
  for (const [pollId, meta] of remote) {
    byId.set(pollId, {
      pollId, token: byId.get(pollId)?.token ?? "", title: meta.title,
      createdAt: meta.createdAt, status: meta.status, meta,
    });
  }
  return [...byId.values()].sort((a, b) => b.createdAt - a.createdAt);
}

export function listMyPolls(): MyPoll[] {
  try {
    const raw = localStorage.getItem(accountKey(MYPOLLS_KEY));
    const list = raw ? (JSON.parse(raw) as MyPoll[]) : [];
    return list.sort((a, b) => b.createdAt - a.createdAt);
  } catch {
    return [];
  }
}

export function addMyPoll(p: MyPoll): void {
  try {
    const list = listMyPolls().filter((x) => x.pollId !== p.pollId);
    list.unshift(p);
    localStorage.setItem(accountKey(MYPOLLS_KEY), JSON.stringify(list));
    announce();
  } catch {
    /* ignore */
  }
}

export function removeMyPoll(pollId: string): void {
  try {
    const list = listMyPolls().filter((x) => x.pollId !== pollId);
    localStorage.setItem(accountKey(MYPOLLS_KEY), JSON.stringify(list));
    localStorage.removeItem(accountKey(ADMIN_PREFIX + pollId));
    localStorage.removeItem(accountKey(SEEN_PREFIX + pollId));
    forgetParticipant(pollId);
    dropPoll(pollId);
    announce();
  } catch {
    /* ignore */
  }
}

export interface StoredParticipant {
  id: string;
  codename: string;
  tz: string;
  email?: string;
  updatedAt?: number;
}

export function saveParticipant(pollId: string, p: StoredParticipant): void {
  try {
    localStorage.setItem(accountKey(PART_PREFIX + pollId), JSON.stringify(p));
    announce();
  } catch {
    /* ignore */
  }
}

export function loadParticipant(pollId: string): StoredParticipant | null {
  try {
    const raw = localStorage.getItem(accountKey(PART_PREFIX + pollId));
    return raw ? (JSON.parse(raw) as StoredParticipant) : null;
  } catch {
    return null;
  }
}

/** Polls this browser has answered as a guest (its saved identity per poll). */
export function listAnsweredPolls(): { pollId: string; codename: string }[] {
  const out: { pollId: string; codename: string; updatedAt: number }[] = [];
  const prefix = accountKey(PART_PREFIX);
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(prefix)) continue;
      try {
        const p = JSON.parse(localStorage.getItem(key) ?? "null") as StoredParticipant | null;
        if (p?.id) out.push({ pollId: key.slice(prefix.length), codename: p.codename, updatedAt: p.updatedAt ?? 0 });
      } catch { /* One damaged invitation must not hide the others. */ }
    }
  } catch {
    /* private mode */
  }
  return out.sort((a, b) => b.updatedAt - a.updatedAt).map(({ pollId, codename }) => ({ pollId, codename }));
}

/** Forget this browser's answer identity for a poll (e.g. the poll was deleted). */
export function forgetParticipant(pollId: string): void {
  try {
    localStorage.removeItem(accountKey(PART_PREFIX + pollId));
    localStorage.removeItem(accountKey("draft.reply." + pollId));
  } catch {
    /* ignore */
  }
}

const SEEN_PREFIX = "meetspan.seen.";

/** How many replies the organizer had seen when they last looked at this poll (-1: never looked). */
export function loadSeenReplies(pollId: string): number {
  try {
    const n = Number(localStorage.getItem(accountKey(SEEN_PREFIX + pollId)));
    return localStorage.getItem(accountKey(SEEN_PREFIX + pollId)) !== null && Number.isFinite(n) ? n : -1;
  } catch {
    return -1;
  }
}

export function saveSeenReplies(pollId: string, n: number): void {
  try {
    localStorage.setItem(accountKey(SEEN_PREFIX + pollId), String(n));
  } catch {
    /* ignore */
  }
}

/** What to call this person (Settings → Preferences), used to prefill names. */
export function loadMyName(): string {
  return getPrefs().name;
}

/**
 * Remember a name typed when creating or answering a poll, as the default for
 * next time. A name already chosen in Settings is kept: a one-off name for one
 * poll shouldn't replace it.
 */
export function saveMyName(name: string): void {
  if (name.trim() && !getPrefs().name) setPrefs({ name: name.trim() });
}

/** First name from a Google profile, used when no name was typed before. */
export function firstName(displayName: string | null | undefined): string {
  return (displayName ?? "").trim().split(/\s+/)[0] ?? "";
}
