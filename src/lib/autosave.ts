import { useEffect } from "react";
import { accountKey } from "./accountStorage";

interface Draft<T> { data: T; failed: boolean }
type Pending = { timer: ReturnType<typeof setTimeout>; run: () => void };
const pending = new Map<string, Pending>();
const running = new Map<string, Promise<void>>();
const latest = new Map<string, symbol>();

export function draftKey(uid: string | null, name: string) {
  return accountKey("draft." + name, uid);
}
export function readDraft<T>(key: string): Draft<T> | undefined {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null") ?? undefined;
  } catch { return undefined; }
}

export function flush(key: string) {
  const task = pending.get(key);
  if (!task) return;
  pending.delete(key);
  clearTimeout(task.timer);
  task.run();
}

export function useFlushOnLeave(key: string) {
  useEffect(() => () => flush(key), [key]);
}

if (typeof window !== "undefined") {
  window.addEventListener("pagehide", () => {
    for (const key of pending.keys()) flush(key);
  });
}

/** Persist before debouncing. Only the newest version may clear a draft or
 * report status. An older in-flight write must finish before the next starts. */
export function queueSave<T>(
  key: string, data: T, write: (data: T) => Promise<void>, done: (ok: boolean) => void
) {
  const version = Symbol();
  latest.set(key, version);
  const raw = JSON.stringify({ data, failed: false });
  try { localStorage.setItem(key, raw); } catch { /* memory only */ }
  const previous = pending.get(key);
  if (previous) clearTimeout(previous.timer);
  const run = () => {
    const work = async () => {
      if (latest.get(key) !== version) return;
      let ok = false;
      try {
        await write(data);
        ok = true;
      } catch (e) {
        console.warn("Could not save changes", e);
      }
      if (latest.get(key) !== version) return;
      latest.delete(key);
      try {
        if (localStorage.getItem(key) === raw) {
          if (ok) localStorage.removeItem(key);
          else localStorage.setItem(key, JSON.stringify({ data, failed: true }));
        }
      } catch { /* memory only */ }
      done(ok);
    };
    const tail = (running.get(key) ?? Promise.resolve()).then(work);
    running.set(key, tail);
    void tail.finally(() => {
      if (running.get(key) === tail) running.delete(key);
    });
  };
  pending.set(key, { timer: setTimeout(() => flush(key), 800), run });
}
