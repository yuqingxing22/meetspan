import { useCallback, useEffect, useMemo, useState } from "react";
import { listAnsweredPolls, loadSeenReplies, removeMyPoll } from "./adminStore";
import { useMyPolls } from "./useMyPolls";
import { currentUid, isFirebaseConfigured } from "../firebase";
import type { Participant, PollMeta } from "./types";

/** Everything a poll card on the home page shows. */
export interface PollCard {
  pollId: string;
  /** Organizer key, "" when this poll is the visitor's through their account or as a guest. */
  token: string;
  role: "organizer" | "guest";
  title: string;
  createdAt: number;
  meta?: PollMeta;
  failed?: boolean;
  participants?: Participant[];
  /** Replies that arrived since the organizer last opened the poll. */
  fresh: number;
}

export const CARD_LIMIT = 12;

type Detail = Pick<PollCard, "meta" | "participants" | "failed">;

async function loadCard(pollId: string, meta?: PollMeta): Promise<Detail | null> {
  try {
    const { getPoll, getParticipants } = await import("./poll");
    const poll = meta ?? await getPoll(pollId);
    if (!poll) return null;
    meta = poll;
    return { meta, participants: await getParticipants(pollId) };
  } catch {
    return { meta, failed: true };
  }
}

/** Keep each request within this account and visit. Expanding invitations or
 * pruning deleted links should not restart the reads for the other cards. */
export function usePollCards() {
  const { polls, uid, failed, loading, refresh, version } = useMyPolls({ readLocalStatus: false });
  const [limit, setLimit] = useState(CARD_LIMIT);
  const [details, setDetails] = useState<Map<string, Detail | null>>(() => new Map());
  const requests = useMemo(() => new Map<string, ReturnType<typeof loadCard>>(), [uid, version]);
  const [attempt, setAttempt] = useState(0);
  const { base, more } = useMemo(() => {
    const mine = new Set(polls.map(p => p.pollId));
    const guests = listAnsweredPolls().filter(p => !mine.has(p.pollId));
    return {
      base: [
        ...polls.slice(0, CARD_LIMIT).map(p => ({ ...p, role: "organizer" as const })),
        ...guests.slice(0, limit).map(({ pollId }) => ({
          pollId, role: "guest" as const, token: "", title: "", createdAt: 0, meta: undefined,
        })),
      ],
      more: guests.length > limit,
    };
  }, [polls, limit]);

  useEffect(() => {
    if (!uid || loading) return;
    let alive = true;
    for (const p of base) {
      const id = p.pollId;
      const request = requests.get(id) ?? loadCard(id, p.meta);
      requests.set(id, request);
      request.then(detail => {
        if (!alive || currentUid() !== uid) return;
        if (detail === null) removeMyPoll(id);
        setDetails(prev => prev.get(id) === detail ? prev : new Map(prev).set(id, detail));
      });
    }
    return () => { alive = false; };
  }, [base, uid, loading, requests, attempt]);

  const cards = useMemo(() => base
    .filter(p => details.get(p.pollId) !== null)
    .map((p): PollCard => {
      const d = details.get(p.pollId);
      const meta = p.meta ?? d?.meta;
      const seen = loadSeenReplies(p.pollId);
      return {
        ...p, meta, participants: d?.participants,
        title: meta?.title ?? p.title,
        createdAt: meta?.createdAt ?? p.createdAt,
        failed: d?.failed || !isFirebaseConfigured || (failed && !uid),
        fresh: p.role === "organizer" && seen >= 0 && d?.participants
          ? Math.max(0, d.participants.length - seen) : 0,
      };
    })
    .sort((a, b) => b.createdAt - a.createdAt), [base, details, uid, failed]);

  const retry = useCallback(() => {
    if (failed) return refresh();
    for (const [id, detail] of details) if (detail?.failed) requests.delete(id);
    setAttempt(n => n + 1);
  }, [details, failed, requests, refresh]);
  const cardError = cards.some(card => card.failed);
  useEffect(() => {
    if (failed || !cardError) return;
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [failed, cardError, retry]);

  return {
    cards, total: polls.length, more, showMore: () => setLimit(n => n + CARD_LIMIT),
    loading: loading || cards.some(c => !c.participants && !c.failed),
    failed: failed || cardError, retry, refresh,
  };
}
