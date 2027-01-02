import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { withLang } from "../lib/i18n";
import NativeShell from "./NativeShell";
import Me from "./Me";
import Home from "../pages/Home";

vi.mock("../firebase", () => ({
  isFirebaseConfigured: false,
  currentUid: () => null,
  authReady: Promise.resolve(null),
}));

// Exercise the app's layout without invoking the Capacitor bridge or network.
function view(path: string, unread = 0, lang: "zh" | "en" = "zh") {
  return withLang(lang, () => renderToStaticMarkup(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<NativeShell pageKey={path} unread={unread} touring={false} toggleTour={() => {}} />}>
          <Route index element={<Home />} />
          <Route path="settings" element={<Me />} />
          <Route path="contacts" element={<p>direct invite</p>} />
          <Route path="notifications" element={<p>notification tap</p>} />
        </Route>
      </Routes>
    </MemoryRouter>
  ));
}

describe("iOS navigation", () => {
  it("keeps the app home free of the web header and landing page", () => {
    const html = view("/");
    expect(html).toContain("我的投票");
    expect(html).toContain('href="/new?tour=1"');
    expect(html).not.toMatch(/landing-hero|topbar|lang-toggle|theme-toggle/);
    expect(html.match(/<nav\b/g)).toHaveLength(1);
    const dock = html.match(/<nav\b[^>]*class="tabbar ios-dock"[\s\S]*?<\/nav>/)?.[0];
    expect(dock?.match(/<a /g)).toHaveLength(4);
    expect(dock).not.toContain('href="/new"');
    for (const path of ["/", "/contacts", "/new", "/notifications", "/settings"]) {
      expect(html).toContain('href="' + path + '"');
    }
  });
  it("offers a new poll from the home header, not from the tab bar", () => {
    const html = view("/", 0, "en");
    const add = html.match(/<a\b[^>]*class="[^"]*bar-add[^"]*"[^>]*>/)?.[0];
    expect(add).toContain('href="/new"');
    expect(add).toContain('aria-label="New poll"');
    expect(html.match(/<h1\b/g)).toHaveLength(1);
  });
  it("routes links and notification taps straight to the requested screen", () => {
    expect(view("/contacts?code=ABCD234567")).toContain("direct invite");
    const html = view("/notifications", 101);
    expect(html).toContain("notification tap");
    expect(html).toContain("99+");
    expect(html).not.toContain("ios-welcome");
  });
  it("keeps the account, scheduling and display controls discoverable in Me", () => {
    const html = view("/settings", 0, "en");
    for (const tab of ["account", "appearance", "language", "meetings", "schedule", "polls", "templates", "about"]) {
      expect(html).toContain('href="/settings?tab=' + tab + '"');
    }
    expect(html).not.toContain("settings-tabs");
  });
  it("separates language, appearance and update panels", () => {
    const appearance = view("/settings?tab=appearance");
    const language = view("/settings?tab=language");
    expect(appearance).toContain("theme-label");
    expect(appearance).not.toContain("lang-label");
    expect(language).toContain("lang-label");
    expect(language).not.toContain("theme-label");
    expect(view("/settings?tab=about")).toContain('href="/privacy"');
  });
});
