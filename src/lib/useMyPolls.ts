import { useCallback, useEffect, useMemo, useState } from "react";
import {
  isPollStorageKey, listMyPolls, mergeMyPolls, MYPOLLS_EVENT, removeMyPoll, type MyPollEntry,
} from "./adminStore";
import { deletePoll } from "./mailer";
import { connect, currentUid, isFirebaseConfigured } from "../firebase";
import { useAuthState } from "./useAuthState";
import type { PollMeta } from "./types";

export type { MyPollEntry } from "./adminStore";

interface Snapshot {
  uid: string;
  version: number;
  polls: Map<string, PollMeta>;
  failed: boolean;
}

const empty = new Map<string, PollMeta>();

/** Query once per visit. Local-only links may belong to an earlier guest
 * session, so absence from the account query is not evidence of deletion. */
export function useMyPolls({ readLocalStatus = true } = {}) {
  const auth = useAuthState();
  const uid = auth !== "loading" && auth !== "error" ? auth : null;
  const [local, setLocal] = useState(listMyPolls);
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => {
    if (auth === "error") void connect();
    setVersion(n => n + 1);
  }, [auth]);

  useEffect(() => {
    const onChange = () => setLocal(listMyPolls());
    const onStorage = (event: StorageEvent) => {
      if (!isPollStorageKey(event.key)) return;
      onChange();
      refresh();
    };
    window.addEventListener(MYPOLLS_EVENT, onChange);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(MYPOLLS_EVENT, onChange);
      window.removeEventListener("storage", onStorage);
    };
  }, [refresh]);

  useEffect(() => {
    if (!uid) return;
    let alive = true;
    const active = () => alive && currentUid() === uid;
    async function load(owner: string) {
      const { listPollsByOrganizer, getPoll } = await import("./poll");
      if (!active()) return;
      const { polls, fromCache } = await listPollsByOrganizer(owner);
      if (!active()) return;
      let failed = fromCache;
      if (readLocalStatus && !fromCache) {
        const extra = listMyPolls().filter(p => !polls.has(p.pollId));
        await Promise.all(extra.map(async ({ pollId }) => {
          try {
            const meta = await getPoll(pollId);
            if (!active()) return;
            if (meta) polls.set(pollId, meta);
            else removeMyPoll(pollId);
          } catch { failed = true; }
        }));
      }
      if (!active()) return;
      setSnapshot(prev => ({
        uid: owner, version, failed,
        polls: fromCache && prev?.uid === owner ? new Map([...prev.polls, ...polls]) : polls,
      }));
    }
    load(uid).catch(() => {
      if (active()) setSnapshot(prev => ({
        uid, version, failed: true, polls: prev?.uid === uid ? prev.polls : empty,
      }));
    });
    return () => { alive = false; };
  }, [uid, version, readLocalStatus]);

  const current = snapshot?.uid === uid ? snapshot : undefined;
  const remote = current?.polls ?? empty;
  const polls = useMemo(() => mergeMyPolls(local, remote), [local, remote]);
  const loading = auth === "loading" || (!!uid && current?.version !== version);
  const failed = isFirebaseConfigured && !loading && (auth === "error" || !!current?.failed);
  useEffect(() => {
    if (!failed) return;
    window.addEventListener("online", refresh);
    return () => window.removeEventListener("online", refresh);
  }, [failed, refresh]);

  return { polls, refresh, uid, loading, failed, version };
}

export interface BatchResult {
  done: number;
  failed: number;
}

async function each(polls: MyPollEntry[], fn: (p: MyPollEntry) => Promise<void>): Promise<BatchResult> {
  const results = await Promise.allSettled(polls.map(fn));
  results.forEach((r) => r.status === "rejected" && console.error(r.reason));
  const failed = results.filter((r) => r.status === "rejected").length;
  return { done: results.length - failed, failed };
}

/** Close several polls (they stop taking answers; they can be reopened). */
export function closePolls(polls: MyPollEntry[]): Promise<BatchResult> {
  return each(polls, async (p) => {
    const { closePoll } = await import("./poll");
    try {
      await closePoll(p.pollId);
    } catch (e) {
      if (!p.token || (e as { code?: string }).code !== "permission-denied") throw e;
      await closePoll(p.pollId, p.token);
    }
  });
}

/** Delete several polls with their replies and emails, and forget them here. */
export function deletePolls(polls: MyPollEntry[]): Promise<BatchResult> {
  const uid = currentUid();
  return each(polls, async (p) => {
    await deletePoll(p.pollId, p.token || null);
    if (currentUid() === uid) removeMyPoll(p.pollId);
  });
}
