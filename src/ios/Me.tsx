import { useLayoutEffect, useRef } from "react";
import { Link, useSearchParams } from "react-router-dom";
import ConnectionNotice from "../components/ConnectionNotice";
import { useAuthState } from "../lib/useAuthState";
import Icon, { type IconName } from "../components/Icon";
import { t, useLang } from "../lib/i18n";
import { tick } from "../lib/native";
import { avatarColor, initial } from "../lib/avatar";
import { usePrefs } from "../lib/prefs";
import { say, useSocial } from "../lib/social";
import { useUser } from "../lib/useUser";
import MySchedule from "../pages/MySchedule";
import SettingsTemplates from "../pages/SettingsTemplates";
import { NavBar, TabTitle } from "./kit";
import ManagePolls from "./ManagePolls";
import { About, Account, Appearance, Language, Meetings, Notifications } from "./Panels";
import { place } from "./system";

type Panel = "account" | "notifications" | "appearance" | "language" | "meetings" | "schedule" | "templates" | "polls" | "about";
interface Row {
  id: Panel | "tour";
  icon: IconName;
  label: string;
  value?: string;
  color: string;
}

const PANELS = {
  account: Account, notifications: Notifications, appearance: Appearance, language: Language, meetings: Meetings,
  schedule: () => <MySchedule embedded />, templates: SettingsTemplates, about: About,
};

export default function Me() {
  const [search] = useSearchParams();
  const user = useUser();
  const auth = useAuthState();
  const [lang] = useLang();
  const prefs = usePrefs();
  const { data, failed, refresh } = useSocial();
  const name = data?.me?.name || user?.displayName || user?.email || t("Signed in");
  const signedIn = !!user && !user.isAnonymous;
  const title = say("我的", "Me");
  const profile = say("账号与资料", "Account & profile");
  const groups: Row[][] = [
    [
      { id: "notifications", label: say("通知", "Notifications"), icon: "bell", color: "#be631c" },
      { id: "appearance", label: t("Appearance"), icon: "sun", color: "#6852cf", value: t(({ auto: "Automatic", light: "Light", dark: "Dark" })[prefs.theme]) },
      { id: "language", label: t("Language and time"), icon: "globe", color: "#2473cb", value: lang === "zh" ? "中文" : "English" },
    ],
    [
      { id: "schedule", label: t("My schedule"), icon: "clock", color: "#138472" },
      { id: "meetings", label: say("会议偏好", "Meeting defaults"), icon: "video", color: "#336ed8" },
      { id: "templates", label: t("Email templates"), icon: "mail", color: "#ac509b" },
      { id: "polls", label: say("管理排期", "Manage polls"), icon: "layers", color: "#7860cb" },
    ],
    [
      { id: "tour", label: t("Tutorial"), icon: "help", color: "#be631c" },
      { id: "about", label: say("帮助与关于", "Help & about"), icon: "info", color: "#617084" },
    ],
  ];
  const tab = search.get("tab");
  const row = groups.flat().find(r => r.id === tab && r.id !== "tour");
  const panel = tab === "account" ? "account" : row?.id;
  const header = useRef<HTMLHeadingElement>(null);
  const previous = useRef(panel);
  useLayoutEffect(() => {
    if (panel === previous.current) return;
    previous.current = panel;
    place(0);
    header.current?.focus({ preventScroll: true });
  }, [panel]);

  const Panel = panel && PANELS[panel as keyof typeof PANELS];
  if (panel === "polls") return <ManagePolls title={row!.label} />;
  if (panel && panel !== "tour") return (
    <div className="ios-me ios-detail" data-panel={panel} key={panel}>
      <NavBar title={panel === "account" ? profile : row?.label} back="/settings" stacked />
      <h1 className="page-title" ref={header} tabIndex={-1}>{panel === "account" ? profile : row?.label}</h1>
      {panel === "account" && !user && (
        auth === "error" ? <ConnectionNotice /> : <p role="status">{t("Loading…")}</p>
      )}
      {panel === "account" && failed && (
        <button className="btn" onClick={() => void refresh()}>{say("资料同步失败，点此重试", "Profile sync failed. Tap to retry.")}</button>
      )}
      {Panel && <Panel />}
    </div>
  );

  return (
    <div className="ios-me">
      <TabTitle title={title} heading={header} />
      <Link to="/settings?tab=account" className="ios-identity" onClick={tick}>
        <span className="ios-portrait" aria-hidden="true" style={signedIn ? { backgroundColor: avatarColor(data?.me?.id || user.uid), color: "white" } : undefined}>{signedIn ? initial(name) : <Icon name="user" size={29} />}</span>
        <span>
          <strong>{signedIn ? name : say("登录几时见", "Sign in to MeetSpan")}</strong>
          <small>{signedIn ? say("账号、好友资料与通知", "Account, profile & alerts") :
            say("同步排期，接收邀请", "Sync polls and receive invitations")}</small>
        </span>
        <Icon name="chevronRight" size={19} />
      </Link>
      {groups.map((group, index) => (
        <section className="ios-settings-section" key={group[0].id}>
          <h2>{[say("通用", "General"), say("排期偏好", "Scheduling"), say("帮助", "Help")][index]}</h2>
          <div className="ios-group">
          {group.map(({ id, icon, label, value, color }) => (
            <Link className="ios-row" key={id} onClick={tick}
              to={id === "tour" ? "/new?tour=1" : "/settings?tab=" + id}>
              <span style={{ background: color }}><Icon name={icon} size={19} /></span>
              <span>{label}</span>
              {value && <small>{value}</small>}
              <Icon name="chevronRight" size={16} />
            </Link>
          ))}
          </div>
        </section>
      ))}
    </div>
  );
}
