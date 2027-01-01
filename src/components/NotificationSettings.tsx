import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { device } from "../lib/release";
import { isNative } from "../lib/native";
import { say, useSocial, reason } from "../lib/social";
import Icon from "./Icon";
import Toggle from "./Toggle";
import { changePush, subscription } from "../lib/coordinationApi";
export default function NotificationSettings() {
  const { uid, data, run } = useSocial();
  const [status, setStatus] = useState("loading");
  const [enabled, setEnabled] = useState(() => !!subscription(uid));
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    setEnabled(!!subscription(uid));
    const load = () => {
      if (isNative)
        void device
          .notificationStatus()
          .then((s) => {
            if (active) setStatus(s.status);
          })
          .catch(() => {
            if (active) setStatus("error");
          });
    };
    load();
    document.addEventListener("visibilitychange", load);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", load);
    };
  }, [uid]);
  async function change(on: boolean) {
    setBusy(true);
    setError("");
    try {
      await changePush(uid, on);
      setEnabled(on);
      setStatus((await device.notificationStatus()).status);
    } catch {
      setError(
        say(
          "请检查网络和系统通知权限后重试。",
          "Check your connection and notification permission, then retry.",
        ),
      );
    } finally {
      setBusy(false);
    }
  }
  async function preference(field: "meetings" | "groups", value: boolean) {
    setBusy(true);
    setError("");
    try {
      await run({
        op: "notificationSettings",
        meetings: true,
        groups: true,
        ...data?.notificationSettings,
        [field]: value,
      });
    } catch (e) {
      setError(reason(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="card ms-stack">
      <h2>{say("通知设置", "Notification settings")}</h2>
      {!uid || !data?.me ? (
        <Link to="/settings?tab=account">
          {say(
            "登录并完善资料后接收通知",
            "Sign in and complete your profile to receive notifications",
          )}
        </Link>
      ) : (
        <>
          {isNative ? (
            <>
              <p className="ms-hint" role="status">
                {
                  {
                    loading: say("正在检查系统权限…", "Checking permission…"),
                    ask: say(
                      "尚未允许系统通知",
                      "Notification permission has not been requested",
                    ),
                    denied: say(
                      "系统通知已关闭",
                      "Notifications are disabled in system settings",
                    ),
                    allowed: say("系统已允许通知", "Notifications are allowed"),
                    error: say(
                      "暂时无法读取系统权限",
                      "Unable to read system permissions",
                    ),
                  }[status]
                }
              </p>
              {status === "denied" && (
                <button
                  className="btn btn-primary"
                  onClick={() =>
                    void device
                      .openSettings()
                      .catch(() =>
                        setError(
                          say(
                            "请在系统设置中打开几时见的通知。",
                            "Open MeetSpan notifications in Settings.",
                          ),
                        ),
                      )
                  }
                >
                  {say("打开系统设置", "Open system settings")}
                </button>
              )}
            </>
          ) : (
            <p className="ms-hint">
              {say(
                "在 iPhone 或 iPad 上打开几时见，允许系统通知。",
                "Open MeetSpan on iPhone or iPad to enable push notifications.",
              )}
            </p>
          )}
          <div className="ms-toggles">
            {isNative && (
              <Toggle
                label={say("在这台设备接收通知", "Notifications on this device")}
                disabled={busy || status === "denied"}
                checked={enabled && status === "allowed"}
                onChange={change}
              />
            )}
            <Toggle
              label={say("好友邀请与排期变化", "Friend invitations and poll updates")}
              disabled={busy}
              checked={data.notificationSettings?.meetings !== false}
              onChange={(on) => preference("meetings", on)}
            />
            <Toggle
              label={say("小组邀请与回复", "Group invitations and replies")}
              disabled={busy}
              checked={data.notificationSettings?.groups !== false}
              onChange={(on) => preference("groups", on)}
            />
            <Link className="ms-item" to="/settings?tab=account">
              <span className="ms-item-text">{say("免打扰时段", "Quiet hours")}</span>
              <small>
                {data.me.quietStart === data.me.quietEnd
                  ? say("关闭", "Off")
                  : data.me.quietStart + ":00 – " + data.me.quietEnd + ":00"}
              </small>
              <Icon name="chevronRight" />
            </Link>
          </div>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
