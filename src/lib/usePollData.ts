import { useEffect, useRef, useState } from "react";
import { isFirebaseConfigured } from "../firebase";
import { copyOwner, dropPoll, keepPoll, pollCopy, type PollCopy } from "./offlineCopy";
import { subscribeParticipants, subscribePoll } from "./poll";
import type { Participant, PollMeta } from "./types";

/** How long a poll may take to open before the copy on the phone is shown instead. */
const PATIENCE = 2500;

/** A poll and its replies, live. Undefined meta: still loading; null: it doesn't exist. */
export function usePollData(pollId: string, uid: string | null) {
  const [meta, setMeta] = useState<PollMeta | null | undefined>(undefined);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [participantsLoaded, setParticipantsLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [offline, setOffline] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    // Wait for anonymous sign-in: Firestore rules require an authed user.
    if (!isFirebaseConfigured || !pollId || !uid) return;
    const onError = () => setFailed(true);
    const onOffline = () => setOffline(true);
    const unsubA = subscribePoll(pollId, (next) => {
      setMeta(next);
      setOffline(false);
      if (next === null) dropPoll(pollId, uid);
    }, onError, onOffline);
    const unsubB = subscribeParticipants(pollId, (list) => {
      setParticipants(list);
      setParticipantsLoaded(true);
      setOffline(false);
    }, onError, onOffline);
    return () => {
      unsubA();
      unsubB();
    };
  }, [pollId, uid, attempt]);

  const loaded = !!meta && participantsLoaded;
  // Losing the connection later leaves what is on screen alone.
  const readError = failed || (offline && !loaded);
  useEffect(() => {
    if (loaded && uid && !failed) keepPoll(pollId, uid, meta, participants);
  }, [loaded, uid, failed, pollId, meta, participants]);

  return {
    meta, setMeta, participants, participantsLoaded, readError, attempt,
    retry: () => {
      setFailed(false);
      setOffline(false);
      setAttempt((n) => n + 1);
    },
  };
}

/** What this phone last saw of a poll, once it is clear the live one isn't coming soon. */
export function useSavedPoll(pollId: string, uid: string | null, waiting: boolean, failed: boolean): PollCopy | undefined {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    if (!waiting) return;
    const timer = setTimeout(() => setSlow(true), PATIENCE);
    return () => clearTimeout(timer);
  }, [waiting]);
  const copy = useRef<{ key: string; value?: PollCopy }>();
  if (!failed && !(waiting && slow)) return;
  const key = pollId + "/" + uid;
  if (copy.current?.key !== key) copy.current = { key, value: pollCopy(pollId, uid ?? copyOwner()) };
  return copy.current.value;
}
