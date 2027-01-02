import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import AccountCard from "../components/AccountCard";
import Icon from "../components/Icon";
import MeetingLinkField from "../components/MeetingLinkField";
import { useNotifications } from "../components/NotificationSettings";
import { PersonalSettings } from "../components/PersonalSettings";
import TimezonePicker from "../components/TimezonePicker";
import { Release } from "../components/Release";
import Toggle from "../components/Toggle";
import { ask } from "../lib/ask";
import { hourLabel } from "../components/useHourOptions";
import { t, useLang } from "../lib/i18n";
import { tick } from "../lib/native";
import { ACCENTS, DEFAULT_PREFS, setPrefs, TEXT_SIZES, usePrefs, type Accent, type TextSize } from "../lib/prefs";
import { device } from "../lib/release";
import { googleFirstName, useUser } from "../lib/useUser";
import { detectTz, tzInfo } from "../lib/slots";
import { reason, say, useSocial } from "../lib/social";
import { durations } from "../lib/socialTypes";
import { Group, RowButton } from "./kit";

/** One setting with a short list of values, changed from the system's own menu. */
function SelectRow<T extends string | number>({ id, label, value, options, disabled, onChange }: {
  id?: string;
  label: string;
  value: T;
  options: readonly { id: T; label: string }[];
  disabled?: boolean;
  onChange: (next: T) => void;
}) {
  return (
    <label className="ios-line">
      <span className="ios-line-label" id={id}>{label}</span>
      <select aria-label={label} value={value} disabled={disabled} onChange={(e) => {
        tick();
        onChange(options.find((o) => String(o.id) === e.target.value)!.id);
      }}>
        {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
      </select>
    </label>
  );
}

const COLORS: Record<Accent, string> = { indigo: "Indigo", blue: "Blue", teal: "Teal", violet: "Violet", rose: "Rose" };
const SIZES: Record<TextSize, string> = { sm: "Small", md: "Default", lg: "Large", xl: "Extra large" };

export function Appearance() {
  const prefs = usePrefs();
  return (
    <>
      <Group note={t("Automatic follows your device.")}>
        <SelectRow id="theme-label" label={t("Light or dark")} value={prefs.theme} onChange={(theme) => setPrefs({ theme })} options={[
          { id: "auto", label: t("Automatic") }, { id: "light", label: t("Light") }, { id: "dark", label: t("Dark") },
        ]} />
        <div className="ios-line color-row">
          <span className="ios-line-label" id="accent-label">{t("Theme color")}</span>
          <span role="group" aria-labelledby="accent-label">
            {ACCENTS.map((a) => (
              <button type="button" key={a} className="swatch-btn" data-swatch={a} aria-label={t(COLORS[a])} aria-pressed={prefs.accent === a}
                onClick={() => { tick(); setPrefs({ accent: a }); }}>
                <span className="swatch-dot">{prefs.accent === a && <Icon name="check" size={15} strokeWidth={3} />}</span>
              </button>
            ))}
          </span>
        </div>
      </Group>
      <Group title={say("阅读", "Reading")}>
        <SelectRow label={t("Text size")} value={prefs.textSize} onChange={(textSize) => setPrefs({ textSize })}
          options={TEXT_SIZES.map((id) => ({ id, label: t(SIZES[id]) }))} />
        <SelectRow label={say("列表间距", "List spacing")} value={prefs.spacing} onChange={(spacing) => setPrefs({ spacing })} options={[
          { id: "comfortable", label: say("舒适", "Comfortable") }, { id: "compact", label: say("紧凑", "Compact") },
        ]} />
        <Toggle label={say("减少动态效果", "Reduce motion")} checked={prefs.reduceMotion} onChange={(reduceMotion) => setPrefs({ reduceMotion })} />
        <Toggle label={say("减少透明效果", "Reduce transparency")} checked={prefs.reduceTransparency} onChange={(reduceTransparency) => setPrefs({ reduceTransparency })} />
      </Group>
    </>
  );
}

export function Language() {
  const prefs = usePrefs();
  const [lang, setLang] = useLang();
  return (
    <>
      <Group>
        <SelectRow id="lang-label" label={t("Language")} value={lang} onChange={setLang} options={[{ id: "zh", label: "中文" }, { id: "en", label: "English" }]} />
      </Group>
      <Group title={say("日期与时间", "Date and time")} note={t("New polls use the time zone you last selected.")}>
        <SelectRow label={t("Time format")} value={prefs.clock} onChange={(clock) => setPrefs({ clock })} options={[
          { id: "auto", label: t("Automatic") },
          { id: "12", label: t("12-hour") }, { id: "24", label: t("24-hour") },
        ]} />
        <SelectRow label={say("每周开始于", "Week starts on")} value={prefs.weekStart} onChange={(weekStart) => setPrefs({ weekStart })} options={[
          { id: 0, label: t("Sunday") }, { id: 1, label: t("Monday") },
        ]} />
        <div className="zone-row">
          <TimezonePicker value={prefs.tz} onChange={(tz) => setPrefs({ tz })} label={t("Default time zone")} placeholder={t("Device time zone")} />
        </div>
        {prefs.tz && (
          <RowButton label={say("改用设备时区", "Use the device’s time zone")} chevron={false} onClick={() => setPrefs({ tz: "" })} />
        )}
      </Group>
    </>
  );
}

export function Meetings() {
  const prefs = usePrefs();
  const user = useUser();
  return (
    <>
      <Group note={t("Filled in as your name when you create or answer a poll. You can still change it for one poll.")}>
        <label className="flow-row">
          <span>{t("What should we call you?")}</span>
          <input type="text" value={prefs.name} maxLength={80} autoComplete="nickname" placeholder={googleFirstName(user) || t("e.g. Alex")}
            onChange={(e) => setPrefs({ name: e.target.value })}
            onBlur={(e) => e.target.value !== e.target.value.trim() && setPrefs({ name: e.target.value.trim() })} />
        </label>
      </Group>
      <Group title={t("Your usual meeting link")} note={t("This link is prefilled in new polls. You can change or remove it for each meeting.")}>
        <MeetingLinkField id="settings-link" value={prefs.meetingLink}
          onChange={(meetingLink) => meetingLink !== prefs.meetingLink && setPrefs({ meetingLink })} />
      </Group>
      {prefs.customHours.length > 0 && (
        <Group title={t("Recent custom hours")} note={say("新建投票时可以直接选用。点一下移除。", "Offered when you create a poll. Tap one to remove it.")}>
          {prefs.customHours.map((h) => {
            const name = hourLabel(h.start, true) + " – " + hourLabel(h.end, true);
            return (
              <button type="button" className="ios-line" key={name} aria-label={t("Remove {name}", { name })}
                onClick={() => { tick(); setPrefs({ customHours: prefs.customHours.filter((x) => x !== h) }); }}>
                <span className="ios-line-label">{name}</span>
                <Icon name="x" size={17} className="ios-line-chevron" />
              </button>
            );
          })}
        </Group>
      )}
    </>
  );
}

interface ProfileChange { name?: string; zone?: string; shareZone?: boolean; duration?: number; quietStart?: number; quietEnd?: number }

/** The signed-in person's profile, where each change is saved as it is made. */
function useProfile() {
  const { data, run } = useSocial();
  const me = data?.me;
  // Changes still on their way, so a second one doesn't send back the old value of the first.
  const sending = useRef<ProfileChange>({});
  const waiting = useRef(0);
  const [pending, setPending] = useState<ProfileChange>({});
  const [error, setError] = useState("");
  const now = me && {
    name: me.name, zone: me.zone || detectTz(), avatar: me.avatar, shareZone: !!me.shareZone, duration: me.duration,
    quietStart: me.quietStart, quietEnd: me.quietEnd, ...pending,
  };
  async function save(change: ProfileChange) {
    if (!now) return;
    sending.current = { ...sending.current, ...change };
    setPending(sending.current);
    setError("");
    waiting.current++;
    try {
      await run({ op: "profile", ...now, ...sending.current });
    } catch (e) {
      setError(reason(e));
    } finally {
      if (!--waiting.current) {
        sending.current = {};
        setPending({});
      }
    }
  }
  return { me: now, save, error };
}

export function Account() {
  const { me, save, error } = useProfile();
  const [name, setName] = useState(me?.name ?? "");
  useEffect(() => setName(me?.name ?? ""), [me?.name]);
  return (
    <div className="settings-stack">
      <AccountCard>
        {me ? (
          <Group title={say("好友资料", "Profile")} note={error ? <span role="alert" className="error-text">{error}</span>
            : say("好友和小组成员会看到这个名字。", "Friends and group members see this name.")}>
            <label className="flow-row">
              <span>{say("显示名称", "Display name")}</span>
              <input type="text" maxLength={32} value={name} onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                onBlur={() => {
                  const next = name.trim();
                  setName(next || me.name);
                  if (next && next !== me.name) void save({ name: next });
                }} />
            </label>
            <div className="zone-row">
              <TimezonePicker value={me.zone} onChange={(zone) => void save({ zone })} label={say("所在时区", "Time zone")} />
            </div>
            <Toggle label={say("向好友显示时区", "Share time zone with friends")} checked={me.shareZone} onChange={(shareZone) => save({ shareZone })} />
            <SelectRow label={say("常用会议时长", "Default meeting length")} value={me.duration} onChange={(duration) => void save({ duration })}
              options={[...new Set([...durations, me.duration])].sort((a, b) => a - b).map((n) => ({ id: n, label: n + say(" 分钟", " min") }))} />
          </Group>
        ) : <PersonalSettings />}
      </AccountCard>
    </div>
  );
}

const HOURS = Array.from({ length: 24 }, (_, id) => id);

export function Notifications() {
  const n = useNotifications();
  const { me, save, error } = useProfile();
  if (!n.uid || !me) return (
    <Group note={say("登录并完善资料后，可以接收邀请、改期和小组回复的通知。", "Sign in and complete your profile to hear about invitations, changes and group replies.")}>
      <Link className="ios-line" to="/settings?tab=account">
        <span className="ios-line-label">{say("登录与资料", "Sign in and profile")}</span>
        <Icon name="chevronRight" size={16} className="ios-line-chevron" />
      </Link>
    </Group>
  );
  const quiet = me.quietStart !== me.quietEnd;
  const hours = HOURS.map((id) => ({ id, label: hourLabel(id) }));
  const problem = n.error || error;
  return (
    <>
      <Group note={n.status === "denied" ? say("几时见的通知在系统设置里被关闭了。", "Notifications for MeetSpan are turned off in Settings.")
        : n.status === "error" ? say("暂时无法读取系统权限", "Unable to read system permissions") : undefined}>
        <Toggle label={say("在这台设备接收通知", "Notifications on this device")} disabled={n.busy || n.status === "denied"}
          checked={n.enabled && n.status === "allowed"} onChange={n.change} />
        {n.status === "denied" && (
          <RowButton label={say("打开系统设置", "Open system settings")} onClick={() => void device.openSettings()
            .catch(() => n.setError(say("请在系统设置中打开几时见的通知。", "Open MeetSpan notifications in Settings.")))} />
        )}
      </Group>
      {problem && <p role="alert" className="ios-footnote error-text">{problem}</p>}
      <Group title={say("通知内容", "Notify me about")}>
        <Toggle label={say("好友邀请与投票变化", "Friend invitations and poll updates")} disabled={n.busy}
          checked={n.data?.notificationSettings?.meetings !== false} onChange={(on) => n.preference("meetings", on)} />
        <Toggle label={say("小组邀请与回复", "Group invitations and replies")} disabled={n.busy}
          checked={n.data?.notificationSettings?.groups !== false} onChange={(on) => n.preference("groups", on)} />
      </Group>
      <Group title={say("免打扰", "Quiet hours")} note={say("这段时间不推送，通知仍会出现在“通知”页。", "Nothing is pushed during these hours. It still shows up under Notifications.")
        + (quiet ? say("按" + tzInfo(me.zone).city + "时间计算。", " Hours follow " + tzInfo(me.zone).city + " time.") : "")}>
        <Toggle label={say("每天免打扰", "Quiet every day")} checked={quiet}
          onChange={(on) => save(on ? { quietStart: 22, quietEnd: 8 } : { quietStart: 0, quietEnd: 0 })} />
        {quiet && <>
          <SelectRow label={say("从", "From")} value={me.quietStart} options={hours.filter((h) => h.id !== me.quietEnd)} onChange={(quietStart) => void save({ quietStart })} />
          <SelectRow label={say("到", "To")} value={me.quietEnd} options={hours.filter((h) => h.id !== me.quietStart)} onChange={(quietEnd) => void save({ quietEnd })} />
        </>}
      </Group>
    </>
  );
}

const PAGES = [["/faq", "FAQ"], ["/support", "Support"], ["/about", "About MeetSpan"], ["/privacy", "Privacy policy"], ["/terms", "Terms of use"]];

export function About() {
  const user = useUser();
  const signedIn = !!user && !user.isAnonymous;
  const [reset, setReset] = useState(false);
  return (
    <>
      <Group>
        {PAGES.map(([to, label]) => (
          <Link className="ios-line" to={to} key={to} onClick={tick}>
            <span className="ios-line-label">{t(label)}</span>
            <Icon name="chevronRight" size={16} className="ios-line-chevron" />
          </Link>
        ))}
      </Group>
      <Release />
      <Group note={<span role="status">{reset ? say("已恢复默认。", "Back to the defaults.")
        : signedIn ? t("Settings sync across devices when you sign in with the same account.") : t("Saved on this device.")}</span>}>
        <RowButton label={say("恢复默认外观和时间格式", "Reset appearance and time format")} chevron={false} onClick={async () => {
          if (!(await ask({
            title: say("恢复默认设置？", "Reset to the defaults?"),
            body: say("深浅色、主题色、文字大小、时间格式和每周第一天会恢复默认。", "Light or dark, theme color, text size, time format and week start go back to the defaults."),
            yes: say("恢复", "Reset"),
          }))) return;
          const { theme, accent, textSize, clock, weekStart } = DEFAULT_PREFS;
          setPrefs({ theme, accent, textSize, clock, weekStart });
          setReset(true);
        }} />
      </Group>
    </>
  );
}
