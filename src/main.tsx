import { useLang } from "./lib/i18n"; // first: localizes date formatting before anything renders
import { usePrefs } from "./lib/prefs";
import React from "react";
import ReactDOM from "react-dom/client";
import { HashRouter, Navigate, Routes, Route } from "react-router-dom";
import App from "./App";
import { isNative } from "./lib/native";
import Home from "./pages/Home";
import ErrorBoundary from "./components/ErrorBoundary";
import { installErrorReporting } from "./lib/errorReport";
import "./fonts.css";
import "./styles.css";
import "./styles/tokens.css";
import "./styles/shell.css";
import "./styles/motion.css";
import "./styles/social.css";
import { SocialProvider } from "./lib/social";

installErrorReporting();

const waiting: (() => Promise<unknown>)[] = [];
/**
 * A page that loads when it is first needed. The app fetches all of them from
 * its own files soon after it starts, so that opening one never shows an
 * empty screen; once fetched, a page is there in the same frame.
 */
function screen(load: () => Promise<{ default: React.ComponentType }>) {
  let Ready: React.ComponentType | undefined;
  const fetch = () => load().then((m) => {
    Ready = m.default;
    return m;
  });
  const Lazy = React.lazy(fetch);
  waiting.push(fetch);
  return function Page() {
    // Decided once: changing it later would start the page over.
    const [View] = React.useState(() => Ready ?? Lazy);
    return <View />;
  };
}
const Create = screen(() => import("./pages/Create"));
const Participate = screen(() => import("./pages/Participate"));
const Organizer = screen(() => import("./pages/Organizer"));
const Settings = screen(() => isNative ? import("./ios/Me") : import("./pages/Settings"));
const Privacy = screen(() => import("./pages/Privacy"));
const Faq = screen(() => import("./pages/Faq"));
const Support = screen(() => import("./pages/Support"));
const About = screen(() => import("./pages/About"));
const Terms = screen(() => import("./pages/Terms"));
const Contacts = screen(() => import("./pages/Contacts"));
const Notifications = screen(() => import("./pages/Notifications"));
const PrivatePoll = screen(() => import("./pages/PrivatePoll"));
// Two phones next to each other: only the app can do that.
const Tap = isNative ? screen(() => import("./ios/TapScreen")) : undefined;

if (isNative) window.setTimeout(() => {
  for (const load of waiting) void load().catch(() => { /* Opening the page tries again. */ });
}, 300);

// Refresh localized elements without remounting the active page or losing drafts.
function AppRoutes() {
  useLang();
  usePrefs();
  return (
    <Routes>
      <Route element={<App />}>
        <Route index element={<Home />} />
        <Route path="new" element={<Create />} />
        {Tap && <Route path="tap" element={<Tap />} />}
        <Route path="contacts" element={<Contacts />} />
        <Route path="notifications" element={<Notifications />} />
        <Route path="private/:id" element={<PrivatePoll />} />
        <Route path="p/:pollId" element={<Participate />} />
        <Route path="o/:pollId" element={<Organizer />} />
        <Route path="settings" element={<Settings />} />
        {/* "My schedule" moved into Settings; old links still work. */}
        <Route path="schedule" element={<Navigate to="/settings?tab=schedule" replace />} />
        <Route path="privacy" element={<Privacy />} />
        <Route path="faq" element={<Faq />} />
        <Route path="support" element={<Support />} />
        <Route path="about" element={<About />} />
        <Route path="terms" element={<Terms />} />
        <Route path="*" element={isNative ? <Navigate to="/" replace /> : <Home />} />
      </Route>
    </Routes>
  );
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary>
      {/* HashRouter keeps deep links (#/p/<id>) working on GitHub Pages,
          which has no SPA server-side fallback. */}
      <HashRouter>
        <SocialProvider><AppRoutes /></SocialProvider>
      </HashRouter>
    </ErrorBoundary>
  </React.StrictMode>
);
