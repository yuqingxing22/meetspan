import { useSyncExternalStore } from "react";

// Use a separate namespace even while Firebase is restoring a session.
let active: string | null = null;
let revision = 0;
const subscribers = new Set<() => void>();
const prefix = (uid: string) => "meetspan.user." + encodeURIComponent(uid) + "/";
export function accountKey(key: string, uid = active): string {
  return (uid ? prefix(uid) : "meetspan.pending/") + key;
}

export function clearAccountStorage(uid: string) {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(prefix(uid))) localStorage.removeItem(key);
    }
  } catch { /* unavailable in private mode */ }
}

/** A guest who switches to an existing account gets a new anonymous UID on
 * sign-out. Carry only that guest's portable links, never replies or settings.
 * Linking an account to the same UID retires the guest pointer. */
function rememberGuest(uid: string, anonymous: boolean) {
  const key = "meetspan.lastGuest";
  try {
    const guest = localStorage.getItem(key);
    if (!anonymous) {
      if (guest === uid) localStorage.removeItem(key);
      return;
    }
    if (guest && guest !== uid) {
      const old = prefix(guest);
      for (const source of Object.keys(localStorage)) {
        if (!source.startsWith(old)) continue;
        const name = source.slice(old.length);
        if (name !== "meetspan.mypolls" && !name.startsWith("meetspan.admin.")) continue;
        const target = accountKey(name, uid);
        if (localStorage.getItem(target) === null) {
          localStorage.setItem(target, localStorage.getItem(source)!);
        }
      }
    }
    localStorage.setItem(key, uid);
  } catch { /* private mode */ }
}

/** Legacy browser-wide secrets belong only to a restored session. Never
 * assign them to an unrelated account or a newly created anonymous visitor. */
export function migrateLegacyStorage(restored: string | null) {
  const marker = "meetspan.storageMigrated";
  try {
    if (localStorage.getItem(marker)) return;
    if (restored) {
      for (const key of Object.keys(localStorage)) {
        if (!/^meetspan\.(admin\.|participant\.|seen\.|mypolls$|prefs$|organizerName$|recentTzs$|recentTitles$)/.test(key)) continue;
        const value = localStorage.getItem(key);
        const dest = accountKey(key, restored);
        if (value !== null && localStorage.getItem(dest) === null) localStorage.setItem(dest, value);
        localStorage.removeItem(key);
      }
    }
    localStorage.setItem(marker, "1");
  } catch { /* private mode */ }
}

export function selectAccount(uid: string | null, anonymous = false) {
  if (uid) rememberGuest(uid, anonymous);
  if (uid === active) return;
  if (active) revision++;
  active = uid;
  subscribers.forEach(fn => fn());
}

export function onAccountChange(fn: () => void) {
  subscribers.add(fn);
  return () => { subscribers.delete(fn); };
}

/** A draft typed before the initial connection can stay on /new until a real switch. */
export function useAccountKey(isCreate: boolean) {
  return useSyncExternalStore(onAccountChange, () => isCreate ? String(revision) : active ?? "", () => "");
}
