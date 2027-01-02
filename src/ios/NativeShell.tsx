import { Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import { DateTime } from "luxon";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { subscribeUserChanges, isFirebaseConfigured } from "../firebase";
import { t, useLang } from "../lib/i18n";
import { canSignIn, reducedMotion, tap, tick } from "../lib/native";
import { say, useSocial } from "../lib/social";
import { usePrefs } from "../lib/prefs";
import Icon from "../components/Icon";
import { Release } from "../components/Release";
import SignInButtons from "../components/SignInButtons";
import { nativeUI } from "../lib/nativeUI";
import AllTimes from "./AllTimes";
import Best from "./Best";
import CreateFlow from "./CreateFlow";
import CreatedScreen from "./CreatedScreen";
import Guide from "./Guide";
import { AskHost, BottomBar, NavBar, TabTitle } from "./kit";
import PollDetail from "./PollDetail";
import PrivateDetail from "./PrivateDetail";
import Room from "./Room";
import Notices from "./Notices";
import People from "./People";
import PollsHome from "./PollsHome";
import ReplyFlow from "./ReplyFlow";
import Saved, { Opening } from "./Saved";
import { Scene, Sky } from "./Sky";
import { setSprings } from "./spring";
import { forgetScreens, isRoot, Screen, screenOf } from "./stack";
import Tell from "./Tell";
import Thumb from "./Thumb";
import { swipeDays, turnDay } from "./days";
import ZoneField from "./ZoneField";
import { followTextSize, matchAppearance, sheet, usePullToRefresh, useRefresh } from "./system";
import "./native.css";
import "./screens.css";
import "./system.css";
import "./sheets.css";
import "./people.css";
import "./feed.css";
import "./motion.css";
import "./tap.css";

setSprings();

Object.assign(nativeUI, {
  Home: PollsHome, Create: CreateFlow, Created: CreatedScreen, Poll: PollDetail, Result: Best, Times: AllTimes, Reply: ReplyFlow, Private: PrivateDetail, Saved, Opening, Tell, Thumb, turnDay, swipeDays, Room, Notices, People, Scene, Zone: ZoneField, NavBar, BottomBar, TabTitle, sheet,
} satisfies typeof nativeUI);

const helpPages = /^\/(faq|support|about|privacy|terms)$/;
const roots = ["/", "/contacts", "/notifications", "/settings"];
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
        <p>{say("登录后可同步投票、邀请好友和小组，接收会议提醒。", "Sign in to sync polls, invite friends and groups, and get meeting alerts.")}</p>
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
  return (
    <TabTitle title={say("我的投票", "My polls")} over={label}>
      <Link className="bar-btn bar-tap" to="/tap" aria-label={say("贴一贴", "Tap phones")} onClick={tap}><Icon name="tap" size={22} /></Link>
      <Link className="bar-btn bar-add" to="/new" aria-label={t("New poll")} onClick={tap}><Icon name="plus" size={22} /></Link>
    </TabTitle>
  );
}

function TabBar({ unread }: { unread: number }) {
  const { data } = useSocial();
  const { pathname, search } = useLocation();
  // A screen opened from a tab still belongs to it.
  const owner = useRef(helpPages.test(pathname) ? "/settings" : "/");
  if (isRoot(pathname)) owner.current = pathname;
  // Tapping the tab you are on goes back to the top of its list.
  function choose(e: React.MouseEvent, to: string) {
    tick();
    if (to !== pathname || search) return;
    e.preventDefault();
    window.scrollTo({ top: 0, behavior: reducedMotion() ? "auto" : "smooth" });
  }
  const togetherUnread = (data?.groups || []).reduce((n, g) => n + (g.status === "invited" ? 1 : g.unread), 0) + (data?.requests.filter(r => r.incoming).length || 0);
  const tabs = [
    ["/", "calendar", say("投票", "Polls"), "polls"],
    ["/contacts", "users", say("一起", "Together"), "contacts"],
    ["/notifications", "bell", say("通知", "Alerts"), "alerts"],
    ["/settings", "user", say("我的", "Me"), "settings"],
  ] as const;
  return (
    <nav className="tabbar ios-dock" aria-label={t("Main")}>
      {tabs.map(([to, icon, label, target]) => (
        <NavLink key={to} to={to} end data-on={to === owner.current ? "" : undefined} data-tour={target} data-action={icon} onClick={(e) => choose(e, to)}>
          <span><Icon name={icon} size={23} strokeWidth={1.85} /></span>
          {label}
          {icon === "users" && togetherUnread > 0 && <b className="ms-dot">{togetherUnread > 99 ? "99+" : togetherUnread}</b>}
          {icon === "bell" && unread > 0 && <b className="ms-dot">{unread > 99 ? "99+" : unread}</b>}
        </NavLink>
      ))}
      <Thumb lazy />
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
  useLayoutEffect(followTextSize, []);
  useEffect(matchAppearance, []);
  const { refresh, uid } = useSocial();
  // Nobody sees what the account before had on its screens.
  useEffect(() => forgetScreens, [uid]);
  useRefresh(refresh);
  const listing = roots.slice(0, 3).includes(pathname) && !new URLSearchParams(search).has("group") && entry === "app";
  usePullToRefresh(listing);
  const legal = pathname === "/privacy" || pathname === "/terms";
  const fromWelcome = legal && new URLSearchParams(search).has("welcome") && entry !== "app";
  useEffect(() => {
    // Incoming URLs and notification taps always win over onboarding.
    if (pathname !== "/" && !fromWelcome) setEntry("app");
  }, [pathname, fromWelcome]);
  const home = pathname === "/";
  if (home && entry === "checking") return null;
  if (home && entry === "welcome") return <Welcome done={finish} />;

  const info = ({ "/faq": t("FAQ"), "/support": t("Support"), "/about": t("About MeetSpan"),
    "/privacy": t("Privacy policy"), "/terms": t("Terms of use") } as Record<string, string>)[pathname];
  return (
    <>
      <Screen root screen={screenOf(pathname + search)} />
      {!fromWelcome && <Release banner />}
      <div key={pageKey} className="ios-page" data-screen={pathname.split("/")[1] || "home"}>
        {info && <NavBar title={info} back={fromWelcome ? "/" : "/settings?tab=about"} />}
        {/* Until a poll has loaded, or if it is gone, there is still a way back. */}
        {/^\/(o|p|private)\//.test(pathname) && <div className="ios-nav-spare"><NavBar title="" back="/" /></div>}
        {home && <Today />}
        <Suspense fallback={<p role="status" className="muted">{t("Loading…")}</p>}>
          <Outlet />
          {touring && <Guide onClose={() => toggleTour(false)} />}
        </Suspense>
      </div>
      {!fromWelcome && <TabBar unread={unread} />}
      <AskHost />
    </>
  );
}
