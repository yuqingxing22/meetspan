import { useEffect, useMemo, useState } from "react";
import { forgetParticipant, listAnsweredPolls, loadSeenReplies, removeMyPoll } from "./adminStore";
import { useMyPolls, type MyPollEntry } from "./useMyPolls";
import { useAuthState } from "./useAuthState";
import { isFirebaseConfigured } from "../firebase";
import type { Participant, PollMeta } from "./types";

/** Everything a poll card on the home page shows. */
export interface PollCard {
  pollId: string;
  /** Organizer key, "" when this poll is the visitor's through their account or as a guest. */
  token: string;
  role: "organizer" | "guest";
  title: string;
  createdAt: number;
  /** Unknown until the poll has been read (the card shows a skeleton). */
  meta?: PollMeta;
  failed?: boolean;
  participants?: Participant[];
  /** Replies that arrived since the organizer last opened the poll. */
  fresh: number;
}

/** How many cards read their poll and replies; older polls stay in Settings → Your polls. */
export const CARD_LIMIT = 12;

/**
 * The home page's polls: the ones this visitor organizes and the ones they
 * answered as a guest, each with its details and replies (read once per
 * visit, newest first).
 */
export function usePollCards(): { cards: PollCard[]; loading: boolean; total: number } {
  const auth = useAuthState();
  const uid = auth !== "loading" && auth !== "error" ? auth : null;
  // These cards already read the full poll, including status.
  const { polls } = useMyPolls({ readLocalStatus: false });
  const [details, setDetails] = useState<Record<string, { meta: PollMeta; participants: Participant[] } | null>>({});
  const [failed, setFailed] = useState<Set<string>>(() => new Set());
  const answered = useMemo(() => listAnsweredPolls(), [polls]);

  const base = useMemo(() => {
    const mine: Pick<PollCard, "pollId" | "token" | "role" | "title" | "createdAt">[] = polls.map((p: MyPollEntry) => ({
      pollId: p.pollId,
      token: p.token,
      role: "organizer" as const,
      title: p.title,
      createdAt: p.createdAt,
    }));
    const mineIds = new Set(mine.map((p) => p.pollId));
    const guest = answered
      .filter((a) => !mineIds.has(a.pollId))
      .map((a) => ({ pollId: a.pollId, token: "", role: "guest" as const, title: "", createdAt: 0 }));
    return [...mine.slice(0, CARD_LIMIT), ...guest.slice(0, CARD_LIMIT)];
  }, [polls, answered]);

  const key = base.map((p) => p.pollId).join(",");
  useEffect(() => {
    if (!isFirebaseConfigured || !uid) return;
    let alive = true;
    setFailed(new Set());
    for (const p of base) {
      import("./poll")
        .then(({ getPoll, getParticipants }) => Promise.all([getPoll(p.pollId), getParticipants(p.pollId)]))
        .then(([meta, participants]) => {
          if (!alive) return;
          if (meta === null) {
            // Deleted since: stop listing it.
            if (p.role === "guest") forgetParticipant(p.pollId);
            else removeMyPoll(p.pollId);
          }
          setDetails((d) => ({ ...d, [p.pollId]: meta ? { meta, participants } : null }));
        })
        .catch(() => {
          if (alive) setFailed((prev) => new Set(prev).add(p.pollId));
        });
    }
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, uid]);

  const cards = useMemo(
    () =>
      base
        .filter((p) => details[p.pollId] !== null)
        .map((p): PollCard => {
          const d = details[p.pollId];
          const seen = loadSeenReplies(p.pollId);
          const count = d?.participants.length ?? 0;
          return {
            ...p,
            title: d?.meta.title ?? p.title,
            createdAt: d?.meta.createdAt ?? p.createdAt,
            meta: d?.meta,
            failed: !d && (auth === "error" || !isFirebaseConfigured || failed.has(p.pollId)),
            participants: d?.participants,
            fresh: p.role === "organizer" && d && seen >= 0 ? Math.max(0, count - seen) : 0,
          };
        })
        .sort((a, b) => b.createdAt - a.createdAt),
    [base, details, failed, auth]
  );

  const loading = cards.some((p) => !p.meta && !p.failed);
  return { cards, loading, total: polls.length };
}
