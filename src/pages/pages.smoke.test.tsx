import { afterAll, describe, expect, it, vi } from "vitest";
import { withLang } from "../lib/i18n";
import { getPrefs, setPrefs } from "../lib/prefs";
import { renderToString } from "react-dom/server";
import { Route, Routes } from "react-router-dom";
import { StaticRouter } from "react-router-dom/server";
import LandingCopy from "../components/LandingCopy";
import InviteQR from "../components/InviteQR";
import Home from "./Home";
import Create from "./Create";
import Participate from "./Participate";
import Organizer from "./Organizer";

// Firebase starts authentication on module import, before React effects run.
// Keep these server-render tests independent of a developer's local .env.
vi.hoisted(() => {
  vi.stubEnv("VITE_FIREBASE_API_KEY", "");
});
afterAll(() => { vi.unstubAllEnvs(); });

describe("page render smoke tests", () => {
  it.each([["en", "Create a poll"], ["zh", "新建投票"]] as const)(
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
      <StaticRouter location="/new">
        <Create />
      </StaticRouter>
    );
    expect(html).toContain("Which days?");
  });

  it("Home renders the landing page for a first-time visitor", () => {
    const html = renderToString(
      <StaticRouter location="/">
        <Home />
      </StaticRouter>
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
        <StaticRouter location="/">
          <Home />
        </StaticRouter>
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

  it("Participate shows the setup notice without Firebase", () => {
    const html = renderToString(
      <StaticRouter location="/p/abc">
        <Routes><Route path="/p/:pollId" element={<Participate />} /></Routes>
      </StaticRouter>
    );
    expect(html).toContain("setup is complete");
  });

  it("Organizer shows the setup notice without Firebase", () => {
    const html = renderToString(
      <StaticRouter location="/o/abc?k=tok">
        <Routes><Route path="/o/:pollId" element={<Organizer />} /></Routes>
      </StaticRouter>
    );
    expect(html).toContain("setup is complete");
  });
});
