import type { ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { DateTime } from "luxon";
import NotificationSettings from "../components/NotificationSettings";
import AppearanceOptions from "../components/AppearanceOptions";
import Icon from "../components/Icon";
import PollList from "../components/PollList";
import TimezonePicker from "../components/TimezonePicker";
import MeetingLinkField from "../components/MeetingLinkField";
import MySchedule from "./MySchedule";
import SettingsTemplates from "./SettingsTemplates";
import {
  ACCENTS,
  DEFAULT_PREFS,
  TEXT_SIZES,
  setPrefs,
  usePrefs,
  type Accent,
  type Clock,
  type TextSize,
  type Theme,
} from "../lib/prefs";
import { useMyPolls } from "../lib/useMyPolls";
import { googleFirstName, useUser } from "../lib/useUser";
import { useToast } from "../lib/useToast";
import { isFirebaseConfigured, signInWithGoogle } from "../firebase";
import { t, useLang } from "../lib/i18n";
import { canSignIn, isNative } from "../lib/native";
import AccountCard from "../components/AccountCard";
import { Release } from "../components/Release";
import { PersonalSettings } from "../components/PersonalSettings";

type Tab = "prefs" | "schedule" | "templates" | "polls";

const TABS: { id: Tab; label: string }[] = [
  { id: "prefs", label: "Preferences" },
  { id: "schedule", label: "My schedule" },
  { id: "templates", label: "Email templates" },
  { id: "polls", label: "Your polls" },
];

const ACCENT_LABELS: Record<Accent, string> = {
  indigo: "Indigo",
  blue: "Blue",
  teal: "Teal",
  violet: "Violet",
  rose: "Rose",
};

const SIZE_LABELS: Record<TextSize, string> = {
  sm: "Small",
  md: "Default",
  lg: "Large",
  xl: "Extra large",
};

const THEMES: { id: Theme; label: string }[] = [
  { id: "auto", label: "Automatic" },
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
];

const CLOCKS: { id: Clock; label: string }[] = [
  { id: "auto", label: "Automatic" },
  { id: "12", label: "12-hour" },
  { id: "24", label: "24-hour" },
];

const shortHour = (h: number) => DateTime.fromObject({ hour: h % 24 }).toFormat("h a");

/** Settings: look and feel, remembered choices, the weekly schedule, and every poll. */
export default function Settings() {
  const [params] = useSearchParams();
  const tab: Tab = TABS.some((x) => x.id === params.get("tab")) ? (params.get("tab") as Tab) : "prefs";

  return (
    <div className="settings-page">
      <div className="page-head">
        <h1 className="page-title">{t("Settings")}</h1>
      </div>
      <nav className="settings-tabs" aria-label={t("Settings")}>
        {TABS.map((x) => (
          <Link
            key={x.id}
            to={x.id === "prefs" ? "/settings" : `/settings?tab=${x.id}`}
            replace
            aria-current={tab === x.id ? "page" : undefined}
            className={tab === x.id ? "active" : ""}
          >
            {t(x.label)}
          </Link>
        ))}
      </nav>
      {tab === "prefs" && <Preferences />}
      {tab === "schedule" && <MySchedule embedded />}
      <div hidden={tab !== "templates"}><SettingsTemplates /></div>
      {tab === "polls" && <AllPolls />}
    </div>
  );
}

/** One settings line: the name (and an optional note) on the left, the control on the right. */
function Row({ id, label, note, children }: { id: string; label: string; note?: ReactNode; children: ReactNode }) {
  return (
    <div className="setting-row">
      <div className="setting-name">
        <span id={id}>{label}</span>
        {note && <span className="setting-note">{note}</span>}
      </div>
      <div className="setting-control">{children}</div>
    </div>
  );
}

export type PreferencePanel = "account" | "meetings" | "appearance" | "language" | "about" | "notifications";

function PreferenceSection({ visible, children }: { visible: boolean; children: ReactNode }) {
  return visible ? <section className="card settings-card">{children}</section> : null;
}

function Preferences({ panel }: { panel?: PreferencePanel }) {
  const show = (section: PreferencePanel) => !panel || section === panel;
  const prefs = usePrefs();
  const [lang, setLang] = useLang();
  const user = useUser();
  const signedIn = !!user && !user.isAnonymous;

  return (
    <div className="settings-stack">
      {show("account") && <>
        <AccountCard />
        <PersonalSettings />
      </>}
      {show("notifications") && <NotificationSettings />}
      {show("appearance") && <AppearanceOptions />}
      <PreferenceSection visible={show("meetings")}>
        <h2>{t("About you")}</h2>
        <Row
          id="name-label"
          label={t("What should we call you?")}
          note={t("Filled in as your name when you create or answer a poll. You can still change it for one poll.")}
        >
          <input
            type="text"
            className="setting-input"
            aria-labelledby="name-label"
            value={prefs.name}
            maxLength={80}
            placeholder={googleFirstName(user) || t("e.g. Alex")}
            onChange={(e) => setPrefs({ name: e.target.value })}
            onBlur={(e) => e.target.value !== e.target.value.trim() && setPrefs({ name: e.target.value.trim() })}
          />
        </Row>
      </PreferenceSection>

      <PreferenceSection visible={show("meetings")}>
        <h2>{t("Meetings")}</h2>
        <Row
          id="link-label"
          label={t("Your usual meeting link")}
          note={t("This link is prefilled in new polls. You can change or remove it for each meeting.")}
        >
          <MeetingLinkField
            id="settings-link"
            labelledBy="link-label"
            className="setting-link"
            value={prefs.meetingLink}
            onChange={(meetingLink) => meetingLink !== prefs.meetingLink && setPrefs({ meetingLink })}
          />
        </Row>
      </PreferenceSection>

      <PreferenceSection visible={show("appearance")}>
        {!panel && <h2>{t("Appearance")}</h2>}
        <Row id="theme-label" label={t("Light or dark")} note={t("Automatic follows your device.")}>
          <div className="seg" role="group" aria-labelledby="theme-label">
            {THEMES.map((x) => (
              <button
                type="button"
                key={x.id}
                aria-pressed={prefs.theme === x.id}
                className={prefs.theme === x.id ? "active" : ""}
                onClick={() => setPrefs({ theme: x.id })}
              >
                {t(x.label)}
              </button>
            ))}
          </div>
        </Row>
        <Row id="accent-label" label={t("Theme color")}>
          <div className="swatches" role="group" aria-labelledby="accent-label">
            {ACCENTS.map((a) => (
              <button
                type="button"
                key={a}
                aria-pressed={prefs.accent === a}
                className={`swatch-btn${prefs.accent === a ? " on" : ""}`}
                data-swatch={a}
                title={t(ACCENT_LABELS[a])}
                onClick={() => setPrefs({ accent: a })}
              >
                <span className="swatch-dot" />
                <span className="swatch-name">{t(ACCENT_LABELS[a])}</span>
              </button>
            ))}
          </div>
        </Row>
        <Row id="size-label" label={t("Text size")}>
          <div className="seg" role="group" aria-labelledby="size-label">
            {TEXT_SIZES.map((s) => (
              <button
                type="button"
                key={s}
                aria-pressed={prefs.textSize === s}
                className={prefs.textSize === s ? "active" : ""}
                onClick={() => setPrefs({ textSize: s })}
              >
                {t(SIZE_LABELS[s])}
              </button>
            ))}
          </div>
        </Row>
      </PreferenceSection>

      <PreferenceSection visible={show("language")}>
        {!panel && <h2>{t("Language and time")}</h2>}
        <Row id="lang-label" label={t("Language")}>
          <div className="seg" role="group" aria-labelledby="lang-label">
            <button type="button" aria-pressed={lang === "en"} className={lang === "en" ? "active" : ""} onClick={() => setLang("en")}>
              English
            </button>
            <button type="button" aria-pressed={lang === "zh"} className={lang === "zh" ? "active" : ""} onClick={() => setLang("zh")}>
              中文
            </button>
          </div>
        </Row>
        <Row id="clock-label" label={t("Time format")} note={t("Now: {time}", { time: DateTime.now().toFormat("h:mm a") })}>
          <div className="seg" role="group" aria-labelledby="clock-label">
            {CLOCKS.map((c) => (
              <button
                type="button"
                key={c.id}
                aria-pressed={prefs.clock === c.id}
                className={prefs.clock === c.id ? "active" : ""}
                onClick={() => setPrefs({ clock: c.id })}
              >
                {t(c.label)}
              </button>
            ))}
          </div>
        </Row>
        <Row id="week-label" label={t("Calendars start on")}>
          <div className="seg" role="group" aria-labelledby="week-label">
            {([0, 1] as const).map((d) => (
              <button
                type="button"
                key={d}
                aria-pressed={prefs.weekStart === d}
                className={prefs.weekStart === d ? "active" : ""}
                onClick={() => setPrefs({ weekStart: d })}
              >
                {t(d === 0 ? "Sunday" : "Monday")}
              </button>
            ))}
          </div>
        </Row>
        <Row id="tz-label" label={t("Default time zone")} note={t("New polls use the time zone you last selected.")}>
          <div className="settings-tz">
            <TimezonePicker
              id="settings-tz"
              labelledBy="tz-label"
              value={prefs.tz}
              onChange={(tz) => setPrefs({ tz })}
              placeholder={t("Device time zone")}
            />
            {prefs.tz && (
              <button type="button" className="btn btn-ghost btn-sm" aria-label={t("Clear selection and use the device time zone")} onClick={() => setPrefs({ tz: "" })}>
                {t("Clear")}
              </button>
            )}
          </div>
        </Row>
      </PreferenceSection>

      <PreferenceSection visible={show("meetings")}>
        <h2>{t("Recent custom hours")}</h2>
        <Row
          id="hours-label"
          label={t("Saved hours")}
          note={t("The last 3 custom hours you used for a poll show up under “What hours?” on the create page.")}
        >
          {prefs.customHours.length === 0 ? (
            <span className="setting-empty">{t("None yet. Pick “Custom” hours when you create a poll.")}</span>
          ) : (
            <div className="chips">
              {prefs.customHours.map((h) => (
                <button
                  type="button"
                  key={`${h.start}-${h.end}`}
                  className="chip on"
                  aria-label={t("Remove {name}", { name: `${shortHour(h.start)} – ${shortHour(h.end)}` })}
                  onClick={() =>
                    setPrefs({ customHours: prefs.customHours.filter((x) => x.start !== h.start || x.end !== h.end) })
                  }
                >
                  {shortHour(h.start)} – {shortHour(h.end)} <Icon name="x" size={14} />
                </button>
              ))}
            </div>
          )}
        </Row>
      </PreferenceSection>

      <PreferenceSection visible={show("about")}>
        <h2>{t("Help and sync")}</h2>
        <Row id="tour-label" label={t("Tutorial")} note={t("A short walk through the create page.")}>
          <Link className="btn btn-sm" to="/new?tour=1">
            <Icon name="help" /> {t("Show the tutorial")}
          </Link>
        </Row>
        <Row id="reset-label" label={t("Reset")} note={t("Light or dark, theme color, text size, time format and week start go back to the defaults.")}>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setPrefs({
              theme: DEFAULT_PREFS.theme,
              accent: DEFAULT_PREFS.accent,
              textSize: DEFAULT_PREFS.textSize,
              clock: DEFAULT_PREFS.clock,
              weekStart: DEFAULT_PREFS.weekStart,
            })}
          >
            {t("Reset appearance and time")}
          </button>
        </Row>
        {isFirebaseConfigured && (
          <Row id="sync-label" label={t("Sync")}>
            <p className="settings-sync">
              <Icon name={signedIn ? "check" : "user"} className="icon-brand" />
              <span>
                {signedIn ? (
                  t("Settings sync across devices when you sign in with the same account.")
                ) : isNative ? (
                  canSignIn ? t("Saved on this device. Sign in under Account to use them on your other devices.") : t("Saved on this device.")
                ) : (
                  <>
                    {t("Saved in this browser.")}{" "}
                    <button type="button" className="link-btn link-inline" onClick={() => signInWithGoogle().catch(() => {})}>
                      {t("Sign in with Google")}
                    </button>{" "}
                    {t("to use them on your other devices.")}
                  </>
                )}
              </span>
            </p>
          </Row>
        )}
      </PreferenceSection>

      <PreferenceSection visible={show("about")}>
        <h2>{t("About")}</h2>
        <Release />
        <nav className="about-links" aria-label={t("About")}>
          <Link to="/faq">
            {t("FAQ")} <Icon name="chevronRight" size={16} />
          </Link>
          <Link to="/support">
            {t("Support")} <Icon name="chevronRight" size={16} />
          </Link>
          <Link to="/about">
            {t("About MeetSpan")} <Icon name="chevronRight" size={16} />
          </Link>
          <Link to="/privacy">
            {t("Privacy policy")} <Icon name="chevronRight" size={16} />
          </Link>
          <Link to="/terms">
            {t("Terms of use")} <Icon name="chevronRight" size={16} />
          </Link>
        </nav>
      </PreferenceSection>
    </div>
  );
}

function AllPolls() {
  const { polls, refresh, loading, failed } = useMyPolls();
  const { show, node } = useToast();
  const nav = useNavigate();
  return (
    <section className="card">
      <div className="settings-section-head">
        <h2>{t("Your polls")}</h2>
        {loading ? <span className="muted small" role="status">{t("Loading…")}</span>
          : (!failed || polls.length > 0) && (
            <span className="muted small">{t(polls.length === 1 ? "1 poll" : "{n} polls", { n: polls.length })}</span>
          )}
      </div>
      {failed && (
        <div className="notice notice-warn connection-notice">
          <span role="alert">{t("Couldn’t refresh your polls.")}</span>
          <button type="button" className="btn btn-sm" onClick={refresh}>{t("Try again")}</button>
        </div>
      )}
      {!failed && !loading && polls.length === 0 && (
        <div className="empty-box">{t("No polls yet. Polls you create show up here.")}</div>
      )}
      {polls.length > 0 && (
        <PollList
          polls={polls}
          selecting
          onOpen={(p) => nav(p.token ? `/o/${p.pollId}?k=${p.token}` : `/o/${p.pollId}`)}
          onChanged={refresh}
          onMessage={show}
        />
      )}
      {node}
    </section>
  );
}

export { AllPolls, Preferences };
