import { useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { usePrefs } from "../lib/prefs";
import { useSocial, say, reason } from "../lib/social";
import { durations, type Person } from "../lib/socialTypes";
import { detectTz } from "../lib/slots";
import { isNative, canSignIn } from "../lib/native";
import { changePush, subscription } from "../lib/coordinationApi";
import TimezonePicker from "./TimezonePicker";
import SignInButtons from "./SignInButtons";
import Icon from "./Icon";

const avatars = ["🌿", "🌙", "🌊", "☀️", "🪐", "🦊", "🐼", "🌻"];
export function Identity({ person, sub }: { person: Person; sub?: string }) {
  return (
    <div className="ms-identity">
      <span aria-hidden="true">{avatars[person.avatar]}</span>
      <div>
        <strong>{person.name}</strong>
        {sub && <small>{sub}</small>}
      </div>
    </div>
  );
}
export function Gate({
  children,
  title,
  icon = "users",
}: {
  children: ReactNode;
  title: string;
  icon?: "users" | "bell";
}) {
  const { uid, data, failed, refresh, restricted } = useSocial();
  const { pathname, search } = useLocation();
  const code = new URLSearchParams(search).get("code");
  const mobileWeb =
    !isNative &&
    (/iPhone|iPad/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
  const deepLink =
    pathname === "/contacts" && code && /^[A-Z2-9]{10}$/.test(code)
      ? "meetspan://contacts?code=" + code
      : /^\/private\/[\w-]+$/.test(pathname)
        ? "meetspan:/" + pathname
        : "";
  return (
    <div className="ms-page ms-stack">
      <div className="ms-between">
        <h1 className="page-title">{title}</h1>
        {uid && (
          <button className="btn btn-sm" onClick={() => void refresh()}>
            {say("刷新", "Refresh")}
          </button>
        )}
      </div>
      {mobileWeb && deepLink && (
        <a className="btn" href={deepLink}>
          {say("在几时见 App 中打开", "Open in MeetSpan")}
        </a>
      )}
      {restricted && (
        <Link className="notice notice-warn" to={isNative ? "/settings?tab=about" : "/settings"}>
          {say("请更新后再发送新邀请", "Update to send new invitations")}
        </Link>
      )}
      {!uid ? (
        <section className="card ms-empty ms-stack">
          <span className="ms-symbol">
            <Icon name={icon} size={30} />
          </span>
          <h2>
            {icon === "users"
              ? say("用邀请码添加熟人", "Connect by invitation")
              : say("把邀请和结果放在一起", "Invitations and decisions")}
          </h2>
          <p>
            {icon === "users"
              ? say(
                  "双方确认后，就能直接邀请对方选时间。你的通讯录和日历始终由你掌握。",
                  "Once you both agree, invite each other to pick a time. Your address book and calendar stay private.",
                )
              : say(
                  "登录后，在这里选择时间、查看改期和确认结果。",
                  "Sign in to select times, review changes and see confirmed meetings.",
                )}
          </p>
          {canSignIn ? (
            <SignInButtons />
          ) : (
            <p className="ms-hint">
              {say(
                "此开发版暂未配置登录。你仍可用链接发起和参与排期。",
                "Sign-in is not configured in this build. Link polls still work.",
              )}
            </p>
          )}
          <Link className="btn" to="/new">
            {say("新建链接排期", "New link poll")}
          </Link>
        </section>
      ) : (
        <>
          {failed && (
            <p className="notice notice-warn" role="status">
              {say("暂时无法同步，请稍后刷新。", "Unable to sync. Refresh to retry.")}
            </p>
          )}
          {!data ? (
            !failed && <p role="status">{say("正在同步…", "Syncing…")}</p>
          ) : data.me ? (
            children
          ) : (
            <PersonalSettings />
          )}
        </>
      )}
    </div>
  );
}
export function PersonalSettings() {
  const { data, uid, push } = useSocial();
  if (isNative && !canSignIn && !uid)
    return (
      <section className="card settings-card ms-stack">
        <h2>{say("访客模式", "Guest mode")}</h2>
        <p className="ms-hint">
          {say(
            "你可以创建和参与链接排期，偏好设置保存在本机。当前开发版尚未配置账号登录。",
            "Create and respond to link polls. Preferences stay on this device. Sign-in is awaiting setup in this development build.",
          )}
        </p>
      </section>
    );
  if (!data) return null;
  return (
    <section className="card settings-card ms-stack">
      <h2>{say("联系人资料", "Contact profile")}</h2>
      <Editor key={JSON.stringify(data.me)} />
      {data.me && isNative && (push || subscription(uid)) && <PushSetting key={uid} />}
    </section>
  );
}
function PushSetting() {
  const { uid } = useSocial();
  const [on, setOn] = useState(() => !!subscription(uid)),
    [error, setError] = useState(false),
    [busy, setBusy] = useState(false);
  async function change() {
    setBusy(true);
    setError(false);
    try {
      await changePush(uid, !on);
      setOn(!on);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="ms-stack">
      <label className="ms-check">
        <input type="checkbox" checked={on} disabled={busy} onChange={() => void change()} />
        {say("在这台设备接收系统通知", "Push notifications on this device")}
      </label>
      {error && (
        <p role="alert">
          {say("请检查网络和系统通知权限，再重试。", "Check connectivity and notification permissions and retry.")}
        </p>
      )}
    </div>
  );
}
export function Duration({ minutes, set }: { minutes: number; set: (value: number) => void }) {
  return (
    <div className="ms-switch">
      {durations.map((n) => (
        <button type="button" key={n} aria-pressed={minutes === n} onClick={() => set(n)}>
          {n}
          {say(" 分", " min")}
        </button>
      ))}
    </div>
  );
}
function Editor() {
  const { data, run } = useSocial(),
    prefs = usePrefs(),
    me = data?.me;
  const [name, setName] = useState(me?.name ?? prefs.name.slice(0, 32)),
    [avatar, setAvatar] = useState(me?.avatar ?? 0);
  const [zone, setZone] = useState(me?.zone || prefs.tz || detectTz()),
    [share, setShare] = useState(!!me?.shareZone);
  const [duration, setDuration] = useState(me?.duration ?? 60),
    [start, setStart] = useState(me?.quietStart ?? 22),
    [end, setEnd] = useState(me?.quietEnd ?? 8);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [editing, setEditing] = useState(!me);
  async function save() {
    setBusy(true);
    try {
      await run({
        op: "profile",
        name,
        zone,
        avatar,
        shareZone: share,
        duration,
        quietStart: start,
        quietEnd: end,
      });
      setEditing(false);
    } catch (e) {
      setError(reason(e));
    } finally {
      setBusy(false);
    }
  }
  if (me && !editing)
    return (
      <div className="ms-between">
        <Identity
          person={me}
          sub={
            me.duration +
            say(" 分钟 · ", " min · ") +
            (me.quietStart === me.quietEnd
              ? say("免打扰关闭", "Quiet hours off")
              : say("免打扰 ", "Quiet ") + me.quietStart + ":00 – " + me.quietEnd + ":00")
          }
        />
        <button className="btn btn-sm" onClick={() => setEditing(true)}>
          {say("编辑", "Edit")}
        </button>
      </div>
    );
  const hours = Array.from({ length: 24 }, (_, i) => (
    <option key={i} value={i}>
      {String(i).padStart(2, "0")}:00
    </option>
  ));
  return (
    <div className="ms-stack">
      <p className="ms-hint">
        {say(
          "先选一个头像和称呼，对方在确认申请前就能看到。",
          "Choose an avatar and a name people will recognize before accepting.",
        )}
      </p>
      <div className="ms-avatars">
        {avatars.map((a, i) => (
          <button key={a} aria-pressed={avatar === i} onClick={() => setAvatar(i)}>
            {a}
          </button>
        ))}
      </div>
      <label className="ms-field">
        {say("显示名称", "Display name")}
        <input maxLength={32} value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <TimezonePicker value={zone} onChange={setZone} label={say("免打扰时区", "Quiet hours time zone")} />
      <label className="ms-check">
        <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} />
        {say("向联系人显示这个时区", "Share this time zone with contacts")}
      </label>
      <div className="ms-field">
        {say("常用会议时长", "Default meeting length")}
        <Duration minutes={duration} set={setDuration} />
      </div>
      <div className="ms-field">
        {say("免打扰时段", "Quiet hours")}
        <div className="ms-hours">
          <select aria-label={say("开始", "Start")} value={start} onChange={(e) => setStart(+e.target.value)}>
            {hours}
          </select>
          <span>–</span>
          <select aria-label={say("结束", "End")} value={end} onChange={(e) => setEnd(+e.target.value)}>
            {hours}
          </select>
        </div>
      </div>
      <p className="ms-hint">
        {say(
          "只暂停系统推送。起止相同即关闭免打扰。",
          "Only pauses push notifications. Choose equal hours to turn this off.",
        )}
      </p>
      {error && <p role="alert">{error}</p>}
      <div className="ms-actions">
        <button disabled={!name.trim() || busy} className="btn btn-primary" onClick={() => void save()}>
          {say("保存资料", "Save profile")}
        </button>
        {me && (
          <button className="btn" onClick={() => setEditing(false)}>
            {say("取消", "Cancel")}
          </button>
        )}
      </div>
    </div>
  );
}
