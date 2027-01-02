import { useCallback, useEffect, useState } from "react";
import type { User } from "firebase/auth";
import { currentUid } from "../firebase";
import { useUser } from "./useUser";
import { keepSchedule } from "./offlineCopy";
import { loadSchedule, type WeeklySchedule } from "./schedule";

export interface MySchedule {
  /** Signed in with Google (the schedule then follows them to other devices). */
  signedIn: boolean;
  /** Anyone with a session, anonymous or Google: the key their schedule is saved under. */
  uid: string | null;
  user: User | null;
  /** undefined while loading; null when the user hasn't set one up yet. */
  schedule: WeeklySchedule | null | undefined;
  failed: boolean;
  retry: () => void;
  setSchedule: (s: WeeklySchedule) => void;
}

/** The visitor's saved weekly schedule, if any. Anonymous visitors keep one too (per browser). */
export function useMySchedule(): MySchedule {
  const user = useUser();
  const [result, setResult] = useState<{ uid: string; schedule: WeeklySchedule | null }>();

  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const signedIn = !!user && !user.isAnonymous;
  const uid = user?.uid ?? null;

  useEffect(() => {
    setFailed(false);
    setResult(undefined);
    if (!uid) return;
    let alive = true;
    loadSchedule(uid)
      .then((schedule) => {
        if (!alive || currentUid() !== uid) return;
        keepSchedule(uid, schedule);
        setResult({ uid, schedule });
      })
      .catch((e) => {
        console.error("Couldn't load your schedule", e);
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [uid, attempt]);

  const schedule = result?.uid === uid ? result.schedule : undefined;
  const setSchedule = useCallback((next: WeeklySchedule) => {
    if (!uid || currentUid() !== uid) return;
    keepSchedule(uid, next);
    setResult({ uid, schedule: next });
  }, [uid]);
  return { signedIn, uid, user, schedule, setSchedule, failed, retry: () => setAttempt((n) => n + 1) };
}
