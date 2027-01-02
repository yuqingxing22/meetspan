import { registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { App } from "@capacitor/app";
import { SITE_URL } from "./native";

export interface DeviceInfo {
  channel: "development" | "testflight" | "store";
  country: string;
}
export interface PushToken {
  token: string;
  sandbox: boolean;
}
export const device = registerPlugin<{
  releaseInfo(): Promise<DeviceInfo>;
  pushEnvironment(): Promise<{ sandbox: boolean }>;
  notificationStatus(): Promise<{ status: "ask" | "denied" | "allowed" }>;
  openSettings(): Promise<void>;
  enablePush(): Promise<PushToken>;
  disablePush(): Promise<void>;
  /** Keyboards, menus and the area behind the page follow the app's own light or dark setting. */
  appearance(options: { theme: "auto" | "light" | "dark"; background: number[] }): Promise<void>;
  pullToRefresh(options: { enabled: boolean; top: number }): Promise<void>;
  endRefresh(): Promise<void>;
  addListener(event: "refresh" | "refreshReleased", handler: () => void): Promise<PluginListenerHandle>;
  addListener(event: "shortcut", handler: (event: { action: string }) => void): Promise<PluginListenerHandle>;
  addListener(event: "inbox" | "inboxUpdated", handler: (event: { route?: string }) => void): Promise<PluginListenerHandle>;
}>("MeetSpanDevice");
export interface Policy {
  published: boolean;
  version: string;
  minimumForInvites: string;
  appId: string;
  storefronts: string[];
  en: string;
  zh: string;
}
const valid = (v: string) => typeof v === "string" && /^\d{1,6}(\.\d{1,6}){0,2}$/.test(v);
export function compareVersions(a: string, b: string) {
  const x = a.split(".").map(Number),
    y = b.split(".").map(Number);
  return x[0] - y[0] || (x[1] || 0) - (y[1] || 0) || (x[2] || 0) - (y[2] || 0);
}
export function evaluate(p: Policy, installed: string, info: DeviceInfo) {
  if (
    !valid(installed) ||
    !valid(p.version) ||
    !valid(p.minimumForInvites) ||
    typeof p.published !== "boolean" ||
    typeof p.zh !== "string" ||
    typeof p.en !== "string" ||
    compareVersions(p.version, p.minimumForInvites) < 0
  )
    throw new Error("invalid");
  if (!p.published || info.channel !== "store") return null;
  if (!/^\d{6,14}$/.test(p.appId) || !Array.isArray(p.storefronts) || !/^[A-Z]{3}$/.test(info.country))
    throw new Error("invalid");
  if (!p.storefronts.includes(info.country) || compareVersions(p.version, installed) <= 0) return null;
  return {
    url: "https://apps.apple.com/app/id" + p.appId,
    version: p.version,
    restricted: compareVersions(p.minimumForInvites, installed) > 0,
  };
}
export async function installed() {
  const [app, info] = await Promise.all([App.getInfo(), device.releaseInfo()]);
  return { ...info, version: app.version, build: app.build };
}
export type Installed = Awaited<ReturnType<typeof installed>>;
export type Update = NonNullable<ReturnType<typeof evaluate>>;
let running: Promise<Policy> | undefined;
async function download() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8500);
  try {
    const response = await fetch(SITE_URL + "ios-release.json", { cache: "no-store", signal: controller.signal });
    if (!response.ok) throw new Error("offline");
    return (await response.json()) as Policy;
  } finally {
    clearTimeout(timer);
  }
}
export async function checkVersion(info: Installed, manual = false) {
  const key = "meetspan.release." + info.channel + "." + info.country;
  let p: Policy | undefined;
  if (!manual) {
    try {
      const saved = JSON.parse(localStorage.getItem(key) || "null");
      if (saved && Date.now() >= saved.at && Date.now() - saved.at < 86400000) p = saved.p;
    } catch {
      /* No cached response. */
    }
  }
  if (!p) {
    running ??= download().finally(() => {
      running = undefined;
    });
    p = await running;
    evaluate(p, info.version, info);
    try {
      localStorage.setItem(key, JSON.stringify({ at: Date.now(), p }));
    } catch {
      /* optional */
    }
  }
  return { policy: p, update: evaluate(p, info.version, info) };
}
