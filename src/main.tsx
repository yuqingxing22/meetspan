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

const Create = React.lazy(() => import("./pages/Create"));
const Participate = React.lazy(() => import("./pages/Participate"));
const Organizer = React.lazy(() => import("./pages/Organizer"));
const Settings = React.lazy(() => isNative ? import("./ios/Me") : import("./pages/Settings"));
const Privacy = React.lazy(() => import("./pages/Privacy"));
const Faq = React.lazy(() => import("./pages/Faq"));
const Support = React.lazy(() => import("./pages/Support"));
const About = React.lazy(() => import("./pages/About"));
const Terms = React.lazy(() => import("./pages/Terms"));
const Contacts = React.lazy(() => import("./pages/Contacts"));
const Notifications = React.lazy(() => import("./pages/Notifications"));
const PrivatePoll = React.lazy(() => import("./pages/PrivatePoll"));

// Refresh localized elements without remounting the active page or losing drafts.
function AppRoutes() {
  useLang();
  usePrefs();
  return (
    <Routes>
      <Route element={<App />}>
        <Route index element={<Home />} />
        <Route path="new" element={<Create />} />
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
