import { App } from "@capacitor/app";
import { device } from "./release";
import { Keyboard } from "@capacitor/keyboard";
import { SplashScreen } from "@capacitor/splash-screen";
import { StatusBar, Style } from "@capacitor/status-bar";
import { isNative, routeFromUrl } from "./native";
import { focusTappedLabel, setKeyboardHeight } from "./nativeKeyboard";
import { resolvedTheme, subscribePrefs } from "./prefs";

/**
 * One-time setup inside the iPhone / iPad app; does nothing on the website.
 * `go` navigates to a MeetSpan route when an invite link is opened from
 * Messages, Mail or a QR code while the app is installed.
 */
export function startNative(go: (route: string) => void): () => void {
  if (!isNative) return () => {};
  const root = document.documentElement;
  root.classList.add("native");
  document.addEventListener("pointerup", focusTappedLabel);

  // Status bar text: dark on the light theme, light on the dark one.
  const paint = () =>
    void StatusBar.setStyle({ style: resolvedTheme() === "dark" ? Style.Dark : Style.Light }).catch(() => {});
  paint();
  const offPrefs = subscribePrefs(paint);
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  media.addEventListener("change", paint);

  const handles: Promise<{ remove: () => Promise<void> }>[] = [
    device.addListener("inbox", ({ route }) => {
      const target = route && (/^\/contacts(?:\?|$)/.test(route) || /^\/private\/[\w-]+$/.test(route)) ? route : "/notifications";
      window.dispatchEvent(new Event("meetspan.inbox"));
      go(target);
    }),
    device.addListener("inboxUpdated", () => window.dispatchEvent(new Event("meetspan.inbox"))),
    device.addListener("refresh", () => window.dispatchEvent(new Event("meetspan.refresh"))),
    device.addListener("refreshReleased", () => window.dispatchEvent(new Event("meetspan.released"))),
    device.addListener("shortcut", ({ action }) => {
      if (action === "new" || action === "tap") go("/" + action);
    }),
    App.addListener("appUrlOpen", ({ url }) => {
      const route = routeFromUrl(url);
      if (route) go(route);
    }),
    // The tab bar would otherwise ride up on top of the keyboard.
    Keyboard.addListener("keyboardWillShow", ({ keyboardHeight }) => {
      root.classList.add("kb-open");
      setKeyboardHeight(keyboardHeight);
    }),
    Keyboard.addListener("keyboardWillHide", () => {
      root.classList.remove("kb-open");
      setKeyboardHeight(0);
    }),
  ];

  // The app was opened by tapping a link while it was closed.
  void App.getLaunchUrl()
    .then((launch) => {
      const route = launch?.url ? routeFromUrl(launch.url) : null;
      if (route) go(route);
    })
    .catch(() => {});

  void SplashScreen.hide({ fadeOutDuration: 250 }).catch(() => {});

  return () => {
    document.removeEventListener("pointerup", focusTappedLabel);
    offPrefs();
    media.removeEventListener("change", paint);
    handles.forEach((h) => void h.then((x) => x.remove()).catch(() => {}));
  };
}
