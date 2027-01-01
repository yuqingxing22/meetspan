import { currentUid, getIdToken } from "../firebase";
import { getLang } from "./i18n";
import { accountKey } from "./accountStorage";
import { isNative } from "./native";
import { device, type PushToken } from "./release";
import type { Command, Result } from "./socialTypes";

const url = (import.meta.env.VITE_MAILER_URL || "").trim().replace(/\/+$/, "");
async function post(path: string, body?: Command, auth?: string) {
  if (!url || !navigator.onLine) throw new Error("offline");
  const stop = new AbortController(),
    timer = setTimeout(() => stop.abort(), 12000);
  try {
    const r = await fetch(url + "/coordination" + path, {
      method: "POST",
      signal: stop.signal,
      cache: "no-store",
      headers: auth ? { authorization: "Bearer " + auth, "content-type": "application/json" } : {},
      body: JSON.stringify(body),
    });
    const data = await r.json().catch(() => null);
    if (!r.ok || !data) throw new Error(data?.error || "unavailable");
    return data;
  } finally {
    clearTimeout(timer);
  }
}
export async function status(): Promise<{ ready: boolean; push: boolean }> {
  const environment = isNative ? await device.pushEnvironment().catch(() => null) : null;
  const result = await post(environment?.sandbox ? "/status?sandbox=1" : "/status");
  return { ready: result.ready, push: !!environment && result.push === true };
}
export async function api(uid: string, cmd: Command): Promise<Result> {
  if (!uid || uid !== currentUid()) throw new Error("login");
  const token = await getIdToken();
  if (!token || uid !== currentUid()) throw new Error("login");
  const result = await post("", cmd, token);
  if (uid !== currentUid() || result.ok !== true) throw new Error("login");
  return result;
}
const key = (id: string) => accountKey("push", id);
export function subscription(uid: string): PushToken | null {
  try {
    return JSON.parse(localStorage.getItem(key(uid)) || "null");
  } catch {
    return null;
  }
}
export async function changePush(uid: string, on: boolean) {
  const previous = subscription(uid);
  if (on) {
    const next = await device.enablePush();
    if (previous && previous.token !== next.token)
      await api(uid, { op: "unregister", ...previous, lang: getLang() });
    await api(uid, { op: "register", ...next, lang: getLang() });
    localStorage.setItem(key(uid), JSON.stringify(next));
  } else if (previous) {
    await device.disablePush().catch(() => {});
    try {
      await api(uid, { op: "unregister", ...previous, lang: getLang() });
    } finally {
      localStorage.removeItem(key(uid));
    }
  }
}
