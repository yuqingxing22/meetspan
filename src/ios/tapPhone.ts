import { useEffect } from "react";
import { registerPlugin, type PluginListenerHandle } from "@capacitor/core";

/** The phone's part in "Tap phones" and AirDrop (ios/App/App/Tap.swift). */
export const phone = registerPlugin<{
  /** Look for other phones with this screen open, and be found by them. */
  start(options: { name: string }): Promise<{ id: string; measures: boolean }>;
  stop(): Promise<void>;
  keep(options: { peer: string }): Promise<void>;
  send(options: { peer: string; text: string }): Promise<{ sent: boolean }>;
  offer(options: { url?: string; title?: string }): Promise<void>;
  addListener(event: "join", handler: (e: { peer: string; name: string; measured: boolean }) => void): Promise<PluginListenerHandle>;
  /** "met": measured close together. "knocked": both felt a knock, which may be chance. */
  addListener(event: "leave" | "met" | "knocked", handler: (e: { peer: string }) => void): Promise<PluginListenerHandle>;
  addListener(event: "distance", handler: (e: { peer: string; meters: number }) => void): Promise<PluginListenerHandle>;
  addListener(event: "message", handler: (e: { peer: string; text: string }) => void): Promise<PluginListenerHandle>;
  addListener(event: "problem", handler: (e: { what: PhoneProblem | "fine" }) => void): Promise<PluginListenerHandle>;
  addListener(event: "paused", handler: () => void): Promise<PluginListenerHandle>;
}>("MeetSpanTap");

/** "Local Network" is off; "Nearby Interaction" is off; three knocked at once; it can't start. */
export type PhoneProblem = "network" | "nearby" | "crowded" | "failed";

/**
 * While this page is open, holding two iPhones together sends its link by
 * AirDrop (iOS 17 and later). The public link only, never an organizer's.
 */
export function useAirDrop(url: string | undefined, title = "") {
  useEffect(() => {
    if (!url) return;
    void phone.offer({ url, title }).catch(() => {});
    return () => void phone.offer({}).catch(() => {});
  }, [url, title]);
}

const KEY = "meetspan.tap.v1";
/** "asked": the permissions were explained. "met": it has worked once. */
export function tapStage(): "" | "asked" | "met" {
  try {
    return (localStorage.getItem(KEY) as "asked" | "met" | null) ?? "";
  } catch {
    return "";
  }
}
export const remember = (stage: "asked" | "met") => {
  try { localStorage.setItem(KEY, stage); } catch { /* It is explained again next time. */ }
};
