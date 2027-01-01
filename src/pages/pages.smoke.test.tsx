import { describe, expect, it, vi } from "vitest";
import { withLang } from "../lib/i18n";
import { getPrefs, setPrefs } from "../lib/prefs";
import { renderToString } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import LandingCopy from "../components/LandingCopy";
import InviteQR from "../components/InviteQR";
import Home from "./Home";
import Create from "./Create";
import Participate from "./Participate";
import Organizer from "./Organizer";

// Render smoke tests: mount each page (no Firebase env configured) and assert
// it renders without throwing. Effects don't run under renderToString, so no
// network calls happen — this just catches render-time crashes.
describe("page render smoke tests", () => {
  it.each([["en", "Create a poll"], ["zh", "新建排期"]] as const)(
    "keeps the %s new-poll link usable before React mounts",
    (lang, label) => {
      const html = withLang(lang, () => renderToString(<LandingCopy />));
      expect(html).toContain('href="#/new"');
      expect(html).toContain('href="#/new?tour=1"');
      expect(html).toContain(label);
      const product = lang === "zh" ? "几时见" : "MeetSpan";
      expect(html).toContain(`<h1 class="display">${product}</h1>`);
      expect(html.match(/<h1\b/g)).toHaveLength(1);
      const native = withLang(lang, () => renderToString(<LandingCopy native />));
      expect(native).toContain(lang === "zh" ? "跨时区开会" : "Find a time");
      expect(native).not.toContain("landing-heading");
    }
  );

  it.each([true, false])("keeps QR downloads disabled while the encoder loads (compact=%s)", (compact) => {
    const html = renderToString(<InviteQR compact={compact} url="https://example.org/" />);
    expect(html).toContain('role="status"');
    expect(html).toMatch(/<button[^>]*disabled/);
  });

  it("Create renders the create form", () => {
    const html = renderToString(
      <MemoryRouter initialEntries={["/new"]}>
        <Create />
      </MemoryRouter>
    );
    expect(html).toContain("Which days?");
  });

  it("Home renders the landing page for a first-time visitor", () => {
    const html = renderToString(
      <MemoryRouter>
        <Home />
      </MemoryRouter>
    );
    expect(html.replace(/<[^>]*>/g, "")).toContain("Find a time that works for everyone");
  });

  it("shows the next local date in the Chinese time zone preview", () => {
    const prefs = getPrefs();
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-12-31T18:00:00Z"));
      setPrefs({ tz: "America/Los_Angeles", clock: "auto" });
      const html = withLang("zh", () => renderToString(
        <MemoryRouter>
          <Home />
        </MemoryRouter>
      ));
      expect(html).toContain('aria-label="提前 30 分钟"');
      expect(html).toContain('aria-valuetext="10:00"');
      expect(html).toContain('class="heroband-date">12月31日');
      expect(html).toContain('class="heroband-date changed">1月1日');
    } finally {
      setPrefs(prefs, { fromAccount: true });
      vi.useRealTimers();
    }
  });

  it("Participate mounts (loading or not-configured state)", () => {
    const html = renderToString(
      <MemoryRouter initialEntries={["/p/abc"]}>
        <Participate />
      </MemoryRouter>
    );
    // Depending on whether a local .env configures Firebase, it shows the
    // not-configured notice, the sign-in state, or loading — all mean it mounted.
    expect(html).toMatch(/setup is complete|Loading|Connecting/);
  });

  it("Organizer mounts (loading or not-configured state)", () => {
    const html = renderToString(
      <MemoryRouter initialEntries={["/o/abc?k=tok"]}>
        <Organizer />
      </MemoryRouter>
    );
    expect(html).toMatch(/setup is complete|Loading|Connecting/);
  });
});
