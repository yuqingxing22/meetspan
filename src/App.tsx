import { useAccountKey } from "./lib/accountStorage";
import { lazy, Suspense, useEffect, useRef } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { isFirebaseConfigured } from "./firebase";
import AccountMenu from "./components/AccountMenu";
import Icon from "./components/Icon";
import Tour from "./components/Tour";
import { resolvedTheme, setPrefs, usePrefs } from "./lib/prefs";
import { startPrefsSync } from "./lib/prefsSync";
import { startNative } from "./lib/nativeInit";
import { isNative, tick } from "./lib/native";
import { t, useLang } from "./lib/i18n";
import markUrl from "./assets/meetspan-mark.svg";
import { useSocial, say } from "./lib/social";
import { Inbox } from "./components/Inbox";

/** Where the create form lives; the tutorial walks through it. */
const CREATE_PATH = "/new";
const NativeShell = lazy(() => import("./ios/NativeShell"));

export default function App() {
  const { pathname, search } = useLocation();
  const nav = useNavigate();
  const account = useAccountKey(pathname === CREATE_PATH);
  const [lang, setLang] = useLang();
  const brand = t("MeetSpan");
  const { theme } = usePrefs();
  const touring = pathname === CREATE_PATH && new URLSearchParams(search).get("tour") === "1";
  const dark = resolvedTheme() === "dark";
  const { visible, data }=useSocial();
  const unread=(data?.cards.filter(c=>c.changed>c.seen).length||0)+(data?.requests.filter(r=>r.incoming).length||0);
  const alerts=say("通知","Alerts");
  const contacts=say("联系人","Contacts");

  useEffect(() => startPrefsSync(), []);
  // Inside the iPhone / iPad app: status bar, keyboard, and links opened from outside.
  // React Router replaces navigate on a route change. Reuse the listeners and
  // read the cold-start URL only once, even after opening another screen.
  const navRef = useRef(nav);
  useEffect(() => { navRef.current = nav; }, [nav]);
  useEffect(() => startNative((route) => navRef.current(route)), []);

  // Warm just the most likely next screen after the landing page has painted.
  useEffect(() => {
    if (pathname !== "/") return;
    const { connection } = navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } };
    if (!navigator.onLine || connection?.saveData || connection?.effectiveType?.endsWith("2g")) return;
    // Yield the first paint, then start the request before a quick first tap.
    let timer: number | undefined;
    const frame = requestAnimationFrame(() => {
      timer = window.setTimeout(() => {
        void import("./pages/Create").catch(() => { /* Navigation can still retry. */ });
      }, 0);
    });
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [pathname]);

  const main = useRef<HTMLElement>(null);
  useEffect(()=>{
    const key=()=>main.current?.classList.add("keyboard-focus");
    const pointer=()=>main.current?.classList.remove("keyboard-focus");
    window.addEventListener("keydown",key);
    window.addEventListener("pointerdown",pointer);
    return ()=>{window.removeEventListener("keydown",key);window.removeEventListener("pointerdown",pointer);};
  },[]);
  const previousPath = useRef(pathname);
  // Leave initial focus, dialogs and in-page settings changes alone.
  useEffect(() => {
    window.scrollTo(0, 0);
    if (previousPath.current === pathname) return;
    previousPath.current = pathname;
    if (!main.current?.contains(document.activeElement) && !document.querySelector("dialog[open]")) {
      main.current?.focus({ preventScroll: true });
    }
  }, [pathname]);

  function toggleTutorial(open: boolean) {
    // Preserve the current form (including a copied poll) when toggling help.
    const onCreate = pathname === CREATE_PATH;
    const params = new URLSearchParams(onCreate ? search : "");
    if (open) params.set("tour", "1");
    else params.delete("tour");
    nav({ pathname: CREATE_PATH, search: params.toString() }, { replace: onCreate });
  }

  useEffect(() => {
    const title = pathname.startsWith("/private/") ? say("受邀排期","Private poll") : ({
      "/contacts":contacts, "/notifications":alerts,
      "/new": "New poll", "/settings": "Settings",
      "/faq": "FAQ", "/support": "Support", "/terms": "Terms of use", "/privacy": "Privacy policy",
    } as Record<string, string>)[pathname];
    document.title = pathname === "/about" ? t("About MeetSpan")
      : title ? `${t(title)} · ${brand}` : t("MeetSpan · Schedule meetings across time zones");
  }, [brand, pathname]);

  const onSettings = pathname === "/settings";
  const publicPath = lang === "zh" ? "/zh/" : "/";
  // Only built web pages have these paths. Keep native and local hash routes intact.
  const docs = import.meta.env.PROD && !isNative;
  useEffect(() => {
    const labels = document.getElementById("home-labels");
    if (!docs || !labels?.textContent) return;
    const [title, description] = JSON.parse(labels.textContent)[lang];
    const url = "https://meetspan.app" + publicPath;
    if (pathname === "/") document.title = title;
    document.querySelector('link[rel="canonical"]')?.setAttribute("href", url);
    document.querySelector('meta[property="og:url"]')?.setAttribute("content", url);
    document.querySelector('meta[property="og:title"]')?.setAttribute("content", title);
    for (const meta of document.querySelectorAll('meta[property="og:site_name"],meta[name="apple-mobile-web-app-title"]')) {
      meta.setAttribute("content", brand);
    }
    for (const meta of document.querySelectorAll('meta[name="description"],meta[property="og:description"]')) {
      meta.setAttribute("content", description);
    }
    const schema = document.querySelector('script[type="application/ld+json"]');
    if (schema?.textContent) {
      const data = JSON.parse(schema.textContent);
      const website = data.isPartOf;
      schema.textContent = JSON.stringify({
        ...data, name: brand, url, description, inLanguage: document.documentElement.lang,
        mainEntityOfPage: { "@type": "WebPage", "@id": url },
        alternateName: lang === "zh" ? website?.name : website?.alternateName,
      });
    }
  }, [lang, brand, docs, publicPath, pathname]);

  if (isNative) return (
    <div className="app ios-app" data-theme-pref={theme}>
      <main ref={main} className="content" tabIndex={-1}>
        <Suspense fallback={null}>
          <NativeShell pageKey={account + ":" + pathname} unread={unread} touring={touring}
            toggleTour={toggleTutorial} />
        </Suspense>
      </main>
    </div>
  );

  const info = (page: string, label: string) => docs
    ? <a href={publicPath + page + "/"}>{t(label)}</a>
    : <Link to={"/" + page}>{t(label)}</Link>;

  return (
    <div className="app" data-theme-pref={theme}>
      <button type="button" className="btn btn-primary skip-content" onClick={() => {
        window.scrollTo(0, 0);
        main.current?.focus({ preventScroll: true });
      }}>
        {t("Skip to main content")}
      </button>
      <header className="topbar">
        <Link to="/" className="brand">
          <img className="brand-mark" src={markUrl} alt="" width={30} height={30} />
          {brand}
        </Link>
        <nav className="topnav" aria-label={t("Main")}>
          <NavLink to="/" end data-tour="polls">
            {t("Polls")}
          </NavLink>
          <NavLink to={CREATE_PATH}>{t("New poll")}</NavLink>
          {visible && <><NavLink to="/contacts">{contacts}</NavLink>
            <NavLink to="/notifications">{alerts}{unread>0?" · "+unread:""}</NavLink></>}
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
              <Icon name="moon" />
              <Icon name="sun" />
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
            onClick={() => toggleTutorial(true)}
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
          {t("Polls are unavailable until the site owner finishes setup.")}
        </div>
      )}

      <main ref={main} className="content" tabIndex={-1}>
        {/* Keep the first page visible as the public HTML gives way to React. */}
        <div className={pathname === "/" ? "page-home" : "page-enter"} key={account + ":" + pathname}>
          <Suspense fallback={<p className="muted" role="status">{t("Loading…")}</p>}>
            {pathname==="/" && data?.me && <Inbox compact />}
            <Outlet />
            {touring && <Tour onClose={() => toggleTutorial(false)} />}
          </Suspense>
        </div>
      </main>

      <footer className="footer">
        <div className="footer-grid">
          <div className="footer-brandcol">
            <Link to="/" className="footer-logo">
              <img src={markUrl} alt="" width={24} height={24} />
              {brand}
            </Link>
            <p>{t("Schedule across time zones with one link.")}</p>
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
          {t("Send feedback to")}{" "}
          <a href={`mailto:hello@meetspan.app?subject=${encodeURIComponent(t("MeetSpan feedback"))}`}>hello@meetspan.app</a>
        </p>
        <p className="footer-copy">{t("© {year} MeetSpan. All rights reserved.", { year: String(new Date().getFullYear()) })}</p>
      </footer>

      <nav className={visible?"tabbar ms-tabs":"tabbar"} aria-label={t("Main")}>
        <NavLink to="/" end className="tab" data-tour="polls" onClick={tick}>
          <Icon name="layers" size={22} />
          <span>{t("Polls")}</span>
        </NavLink>
        {visible && <NavLink to="/contacts" className="tab" onClick={tick}>
          <Icon name="users" size={22} /><span>{contacts}</span>
        </NavLink>}
        <NavLink to={CREATE_PATH} className="tab tab-new" onClick={tick} aria-label={t("New poll")}>
          <span className="tab-plus">
            <Icon name="plus" size={22} strokeWidth={2.4} />
          </span>
          <span>{visible?say("新建","New"):t("New poll")}</span>
        </NavLink>
        {visible && <NavLink to="/notifications" className="tab" onClick={tick}>
          <Icon name="bell" size={22} /><span>{alerts}</span>
          {unread>0 && <b className="ms-dot">{unread>99?"99+":unread}</b>}
        </NavLink>}
        <NavLink to="/settings" className="tab" data-tour="settings" onClick={tick}>
          <Icon name="settings" size={22} />
          <span>{visible?say("我的","Me"):t("Settings")}</span>
        </NavLink>
      </nav>
    </div>
  );
}
