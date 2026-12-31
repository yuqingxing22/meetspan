import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { isFirebaseConfigured } from "./firebase";
import AccountMenu from "./components/AccountMenu";
import Icon from "./components/Icon";
import Tour, { TOUR_EVENT, startTour } from "./components/Tour";
import { resolvedTheme, setPrefs, usePrefs } from "./lib/prefs";
import { startPrefsSync } from "./lib/prefsSync";
import { startNative } from "./lib/nativeInit";
import { isNative, tick } from "./lib/native";
import { t, useLang } from "./lib/i18n";
import markUrl from "./assets/meetspan-mark.svg";

/** Where the create form lives; the tutorial walks through it. */
const CREATE_PATH = "/new";

export default function App() {
  const { pathname } = useLocation();
  const nav = useNavigate();
  const [lang, setLang] = useLang();
  const { clock, theme } = usePrefs();
  const [touring, setTouring] = useState(false);
  const dark = resolvedTheme() === "dark";

  useEffect(() => startPrefsSync(), []);
  // Inside the iPhone / iPad app: status bar, keyboard, and links opened from outside.
  useEffect(() => startNative((route) => nav(route)), [nav]);

  useEffect(() => {
    const onTour = () => setTouring(true);
    window.addEventListener(TOUR_EVENT, onTour);
    return () => window.removeEventListener(TOUR_EVENT, onTour);
  }, []);
  useEffect(() => {
    if (pathname !== CREATE_PATH) setTouring(false);
  }, [pathname]);

  // A new page starts at the top (the router keeps the old scroll position).
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  function tutorial() {
    if (pathname !== CREATE_PATH) nav(CREATE_PATH);
    startTour();
  }

  const onSettings = pathname === "/settings";
  const publicPath = lang === "zh" ? "/zh/" : "/";
  // Only built web pages have these paths. Keep native and local hash routes intact.
  const docs = import.meta.env.PROD && !isNative;
  useEffect(() => {
    const labels = document.getElementById("home-labels");
    if (!docs || !labels?.textContent) return;
    const [title, description] = JSON.parse(labels.textContent)[lang];
    const url = "https://meetspan.app" + publicPath;
    document.title = title;
    document.querySelector('link[rel="canonical"]')?.setAttribute("href", url);
    document.querySelector('meta[property="og:url"]')?.setAttribute("content", url);
    document.querySelector('meta[property="og:title"]')?.setAttribute("content", title);
    for (const meta of document.querySelectorAll('meta[name="description"],meta[property="og:description"]')) {
      meta.setAttribute("content", description);
    }
    const schema = document.querySelector('script[type="application/ld+json"]');
    if (schema?.textContent) schema.textContent = JSON.stringify({
      ...JSON.parse(schema.textContent), url, description, inLanguage: document.documentElement.lang,
    });
  }, [lang, docs, publicPath]);

  const info = (page: string, label: string) => docs
    ? <a href={publicPath + page + "/"}>{t(label)}</a>
    : <Link to={"/" + page}>{t(label)}</Link>;

  return (
    // Keyed by language and clock so every page re-renders its text and dates.
    <div className="app" key={`${lang}-${clock}`} data-theme-pref={theme}>
      <header className="topbar">
        <Link to="/" className="brand">
          <img className="brand-mark" src={markUrl} alt="" width={30} height={30} />
          MeetSpan
        </Link>
        <nav className="topnav" aria-label={t("Main")}>
          <NavLink to="/" end data-tour="polls">
            {t("Polls")}
          </NavLink>
          <NavLink to={CREATE_PATH}>{t("New poll")}</NavLink>
        </nav>
        <div className="topbar-right">
          <AccountMenu />
          <button
            type="button"
            className="btn btn-sm icon-only theme-toggle"
            aria-label={dark ? t("Switch to light mode") : t("Switch to dark mode")}
            title={dark ? t("Switch to light mode") : t("Switch to dark mode")}
            onClick={() => {
              tick();
              setPrefs({ theme: dark ? "light" : "dark" });
            }}
          >
            <span className={`theme-icon${dark ? " is-dark" : ""}`}>
              <Icon name="sun" />
              <Icon name="moon" />
            </span>
          </button>
          <button
            type="button"
            className="btn btn-sm lang-toggle"
            onClick={() => {
              const next = lang === "zh" ? "en" : "zh";
              if (docs && (location.pathname === "/" || location.pathname === "/zh/")) {
                history.replaceState(history.state, "", (next === "zh" ? "/zh/" : "/") + location.search + location.hash);
              }
              setLang(next);
            }}
            aria-label={lang === "zh" ? "Switch to English" : "切换到中文"}
            title={lang === "zh" ? "Switch to English" : "切换到中文"}
          >
            {lang === "zh" ? "EN" : "中文"}
          </button>
          <button
            type="button"
            className="btn btn-sm icon-only desktop-only"
            aria-label={t("Tutorial")}
            title={t("Tutorial")}
            onClick={tutorial}
          >
            <Icon name="help" />
          </button>
          <Link
            to="/settings"
            className={`btn btn-sm icon-only desktop-only${onSettings ? " active" : ""}`}
            aria-label={t("Settings")}
            title={t("Settings")}
            data-tour="settings"
          >
            <Icon name="settings" />
          </Link>
        </div>
      </header>

      {!isFirebaseConfigured && (
        <div className="banner banner-warn">
          {t("Firebase isn't configured yet. Copy .env.example to .env and fill in your Firebase web config (see README.md). Until then, creating and joining polls won't work.")}
        </div>
      )}

      <main className="content">
        {/* Keyed so each page fades and rises in (see motion.css). */}
        <div className="page-enter" key={pathname}>
          <Outlet />
        </div>
      </main>
      {touring && pathname === CREATE_PATH && <Tour onClose={() => setTouring(false)} />}

      {/* The app keeps these links in Settings instead of a web footer. */}
      {!isNative && (
        <footer className="footer">
          <div className="footer-grid">
            <div className="footer-brandcol">
              <Link to="/" className="footer-logo">
                <img src={markUrl} alt="" width={24} height={24} />
                MeetSpan
              </Link>
              <p>{t("No sign-up · Share-link only · Your times stay in your timezone")}</p>
            </div>
            <nav className="footer-col" aria-label={t("Help")}>
              <h2>{t("Help")}</h2>
              {info("faq", "FAQ")}
              {info("support", "Support")}
            </nav>
            <nav className="footer-col" aria-label={t("Company")}>
              <h2>{t("Company")}</h2>
              {info("about", "About MeetSpan")}
              {info("privacy", "Privacy policy")}
              {info("terms", "Terms of use")}
            </nav>
          </div>
          <p className="footer-feedback">
            {t("How was your experience? Give feedback about our website:")}{" "}
            <a href="mailto:hello@meetspan.app?subject=MeetSpan%20feedback">hello@meetspan.app</a>
          </p>
          <p className="footer-copy">{t("© {year} MeetSpan. All rights reserved.", { year: String(new Date().getFullYear()) })}</p>
        </footer>
      )}

      {/* Phones and the app: the three places you go, under your thumb. */}
      <nav className="tabbar" aria-label={t("Main")}>
        <NavLink to="/" end className="tab" data-tour="polls" onClick={tick}>
          <Icon name="layers" size={22} />
          <span>{t("Polls")}</span>
        </NavLink>
        <NavLink to={CREATE_PATH} className="tab tab-new" onClick={tick} aria-label={t("New poll")}>
          <span className="tab-plus">
            <Icon name="plus" size={24} strokeWidth={2.4} />
          </span>
        </NavLink>
        <NavLink to="/settings" className="tab" data-tour="settings" onClick={tick}>
          <Icon name="settings" size={22} />
          <span>{t("Settings")}</span>
        </NavLink>
      </nav>
    </div>
  );
}
