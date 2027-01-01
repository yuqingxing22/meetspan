import { Suspense, useEffect, useState } from "react";
import { DateTime } from "luxon";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { subscribeUserChanges, isFirebaseConfigured } from "../firebase";
import { t, useLang } from "../lib/i18n";
import { canSignIn, tap, tick } from "../lib/native";
import { say, useSocial } from "../lib/social";
import { usePrefs } from "../lib/prefs";
import Icon from "../components/Icon";
import { Release } from "../components/Release";
import SignInButtons from "../components/SignInButtons";
import Tour from "../components/Tour";
import { Inbox } from "../components/Inbox";
import { Sky } from "./Sky";
import "./native.css";

const welcomeKey = "meetspan.welcome.v1";

function needsWelcome(path: string) {
  if (path !== "/" || !isFirebaseConfigured || !canSignIn) return false;
  try {
    return !localStorage.getItem(welcomeKey);
  } catch {
    return true;
  }
}

function Welcome({ done }: { done: () => void }) {
  return (
    <section className="ios-welcome">
      <Sky />
      <div className="ios-intro">
        <h1>{t("MeetSpan")}</h1>
        <p>{say("跨越时区，找到大家都有空的时间。", "Find a time that works across time zones.")}</p>
      </div>
      <div className="ios-access">
        <p>{say("登录后可同步排期、邀请好友和小组，接收会议提醒。", "Sign in to sync polls, invite friends and groups, and get meeting alerts.")}</p>
        <SignInButtons onDone={done} />
        <button className="ios-skip" onClick={() => { tick(); done(); }}>
          {say("以访客身份继续", "Continue as guest")}
        </button>
      </div>
      <nav className="ios-legal">
        <Link to="/privacy?welcome=1">{t("Privacy policy")}</Link>
        <span aria-hidden="true">·</span>
        <Link to="/terms?welcome=1">{t("Terms of use")}</Link>
      </nav>
    </section>
  );
}

function EmptyPolls() {
  const { data } = useSocial();
  if (data?.cards.length) return null;
  return (
    <section className="ios-empty">
      <Sky small />
      <h2>{say("还没有排期", "No polls yet")}</h2>
      <p>{say("选几个合适的日期，让大家在各自的时区里选时间。", "Pick a few dates. Everyone can reply in their own time zone.")}</p>
      <Link className="ios-tutorial" to="/new?tour=1">
        <Icon name="help" size={17} />{say("看看怎么用", "Take a quick tour")}
      </Link>
    </section>
  );
}

function Today() {
  const { tz } = usePrefs();
  const [lang] = useLang();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const update = () => setNow(new Date());
    const id = window.setInterval(update, 60000);
    document.addEventListener("visibilitychange", update);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  const date = DateTime.fromJSDate(now).setZone(tz || "local").setLocale(lang === "zh" ? "zh-CN" : "en-US");
  const label = (date.isValid ? date : DateTime.fromJSDate(now)).toFormat(lang === "zh" ? "M月d日 cccc" : "cccc, LLLL d");
  return <header className="ios-today">
    <div><span>{label}</span><h1>{say("我的排期", "My polls")}</h1></div>
    <Link className="btn btn-primary" to="/new" onClick={tap}><Icon name="plus" size={18} />{t("New poll")}</Link>
  </header>;
}

function TabBar({ unread }: { unread: number }) {
  const { data } = useSocial();
  const togetherUnread = (data?.groups || []).reduce((n, g) => n + (g.status === "invited" ? 1 : g.unread), 0) + (data?.requests.filter(r => r.incoming).length || 0);
  const tabs = [
    ["/", "calendar", say("排期", "Polls"), "polls"],
    ["/contacts", "users", say("一起", "Together"), "contacts"],
    ["/notifications", "bell", say("通知", "Alerts"), "alerts"],
    ["/settings", "user", say("我的", "Me"), "settings"],
  ] as const;
  return (
    <nav className="tabbar ios-dock" aria-label={t("Main")}>
      {tabs.map(([to, icon, label, target]) => (
        <NavLink key={to} to={to} end data-tour={target} data-action={icon} onClick={tick}>
          <span><Icon name={icon} size={23} strokeWidth={1.85} /></span>
          {label}
          {icon === "users" && togetherUnread > 0 && <b className="ms-dot">{togetherUnread > 99 ? "99+" : togetherUnread}</b>}
          {icon === "bell" && unread > 0 && <b className="ms-dot">{unread > 99 ? "99+" : unread}</b>}
        </NavLink>
      ))}
    </nav>
  );
}

interface Props {
  pageKey: string;
  unread: number;
  touring: boolean;
  toggleTour: (open: boolean) => void;
}

export default function NativeShell({ pageKey, unread, touring, toggleTour }: Props) {
  const { pathname, search } = useLocation();
  const { data } = useSocial();
  const [entry, setEntry] = useState<"checking" | "welcome" | "app">(() => needsWelcome(pathname) ? "checking" : "app");
  function finish() {
    try { localStorage.setItem(welcomeKey, "1"); } catch { /* Session only */ }
    setEntry("app");
  }
  // Wait for Firebase to restore an existing account, not for a network sign-in.
  useEffect(() => {
    if (entry === "app") return;
    return subscribeUserChanges(user => {
      if (user && !user.isAnonymous) finish();
      else setEntry("welcome");
    });
  }, [entry]);
  const legal = pathname === "/privacy" || pathname === "/terms";
  const fromWelcome = legal && new URLSearchParams(search).has("welcome") && entry !== "app";
  useEffect(() => {
    // Incoming URLs and notification taps always win over onboarding.
    if (pathname !== "/" && !fromWelcome) setEntry("app");
  }, [pathname, fromWelcome]);
  const home = pathname === "/";
  if (home && entry === "checking") return null;
  if (home && entry === "welcome") return <Welcome done={finish} />;

  const details = legal || ["/faq", "/support", "/about"].includes(pathname);
  const invited = pathname.startsWith("/private/");
  const back = fromWelcome ? "/" : details ? "/settings?tab=about" : invited ? "/notifications" : pathname === "/new" ? "/" : null;
  const showInbox = home && data?.me && (data.cards.length > 0 || data.requests.some(r => r.incoming));
  return (
    <>
      {!fromWelcome && <Release banner />}
      {back && <Link className="ios-back" to={back} replace><Icon name="chevronLeft" />{pathname === "/new" ? say("排期", "Polls") : say("返回", "Back")}</Link>}
      <div key={pageKey} className="page-enter ios-page" data-screen={pathname.split("/")[1] || "home"}>
        {home && <Today />}
        {showInbox && <Inbox compact />}
        <Suspense fallback={<p role="status" className="muted">{t("Loading…")}</p>}>
          <Outlet context={{ emptyHome: <EmptyPolls /> }} />
          {touring && <Tour onClose={() => {
            toggleTour(false);
            window.scrollTo({ top: 0, behavior: "instant" });
          }} />}
        </Suspense>
      </div>
      {!fromWelcome && <TabBar unread={unread} />}
    </>
  );
}
