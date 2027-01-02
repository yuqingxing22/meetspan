import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { getLang } from "./i18n";
import { currentUid } from "../firebase";
import { useUser } from "./useUser";
import { isNative } from "./native";
import { api, status, subscription, changePush } from "./coordinationApi";
import { copyOwner, keepOverview, overviewCopy } from "./offlineCopy";
import type { Command, Overview, Result } from "./socialTypes";
import type { Update } from "./release";
export const say = (zh: string, en: string) => (getLang() === "zh" ? zh : en);
export function reason(e: unknown) {
  const messages: Record<string, string> = {
    groupFull: say("小组已满或加入的小组过多。", "This group or your group list is full."),
    groupOwner: say("组长可在小组设置中解散小组。", "The owner can dissolve the group in its settings."),
    code: say("邀请码无效、已使用或已过期。", "This code is invalid, used or expired."),
    contact: say("邀请对象已变化，请重新选择。", "The people you can invite changed. Select them again."),
    pending: say("已有一条待确认的申请。", "A request is already pending."),
    denied: say("你没有访问权限，或邀请已撤销。", "Access denied or invitation revoked."),
    profile: say("请先完善个人资料。", "Set up your profile first."),
    login: say("请重新登录。", "Sign in again."),
    times: say(
      "请选择未来的完整时段，最多 1500 个，限两年内。",
      "Choose up to 1,500 future times within two years.",
    ),
    content: say(
      "请移除网址、联系方式或不适当的内容。",
      "Remove links, contact details or inappropriate content.",
    ),
    link: say(
      "请使用 Zoom、Google Meet、Teams、腾讯会议或 Webex 的 HTTPS 会议链接。",
      "Use an HTTPS meeting link from Zoom, Meet, Teams, Tencent Meeting or Webex.",
    ),
    deadline: say("回复截止日期须早于首个候选日期。", "The deadline must precede the first option."),
    stale: say("投票已变化，请刷新后重试。", "The poll changed. Refresh and try again."),
    closed: say("此操作已结束或对方已回复。", "This action has closed or the guest has replied."),
    rate: say("操作太频繁，请稍后再试。", "Too many attempts. Try again later."),
    invalid: say("请检查输入内容和长度。", "Check your entries and their length."),
    reminded: say("每人每个投票 24 小时内只能提醒一次。", "One reminder per guest per poll every 24 hours."),
    update: say(
      "发送新邀请前请在设置中更新，草稿已保留。",
      "Update in Settings before sending new invitations. Your draft is kept.",
    ),
  };
  return (
    messages[e instanceof Error ? e.message : ""] ||
    say("暂时无法连接，请检查网络后重试。", "Cannot connect. Check your connection and retry.")
  );
}
interface Store {
  uid: string;
  data?: Overview;
  failed: boolean;
  push: boolean;
  visible: boolean;
  restricted: boolean;
  refresh: () => Promise<void>;
  run: (c: Command) => Promise<Result>;
}
const Context = createContext<Store>({
  uid: "",
  failed: false,
  push: false,
  visible: false,
  restricted: false,
  refresh: async () => {},
  run: async () => {
    throw new Error("login");
  },
});
export const useSocial = () => useContext(Context);

export function SocialProvider({ children }: { children: ReactNode }) {
  const user = useUser(),
    uid = user && !user.isAnonymous ? user.uid : "";
  const [snapshot, setSnapshot] = useState<{ uid: string; data: Overview; push: boolean }>();
  const [failed, setFailed] = useState(false),
    [restricted, setRestricted] = useState(false);
  const seq = useRef(0),
    active = useRef(""),
    enabled = useRef(false),
    renewed = useRef("");
  const refresh = useCallback(async () => {
    const request = ++seq.current;
    if (!uid || uid !== currentUid()) return;
    try {
      if (active.current !== uid) {
        const service = await status();
        if (!service.ready || seq.current !== request) throw new Error();
        enabled.current = service.push;
        active.current = uid;
      }
      const { overview } = await api(uid, { op: "overview" });
      if (seq.current !== request || !overview) return;
      setSnapshot({ uid, data: overview, push: enabled.current });
      setFailed(false);
      keepOverview(uid, overview);
      if (isNative && enabled.current && renewed.current !== uid && subscription(uid)) {
        renewed.current = uid;
        void changePush(uid, true).catch(() => {});
      }
    } catch {
      if (seq.current === request) {
        setFailed(true);
        active.current = "";
      }
    }
  }, [uid]);
  useEffect(() => {
    setSnapshot(undefined);
    setFailed(false);
    renewed.current = "";
    if (!uid) return;
    void refresh();
    const resume = () => {
      if (!document.hidden && navigator.onLine) void refresh();
    };
    const timer = setInterval(resume, 45000);
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("online", resume);
    window.addEventListener("meetspan.inbox", resume);
    return () => {
      seq.current++;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", resume);
      window.removeEventListener("meetspan.inbox", resume);
    };
  }, [refresh, uid]);
  useEffect(() => {
    const listener = (e: Event) => setRestricted(!!(e as CustomEvent<Update | null>).detail?.restricted);
    window.addEventListener("meetspan.update", listener);
    return () => window.removeEventListener("meetspan.update", listener);
  }, []);
  const run = useCallback(
    async (c: Command) => {
      if (restricted && ["create", "issue", "request", "groupCreate", "groupInvite", "groupSend"].includes(c.op)) throw new Error("update");
      const result = await api(uid, c);
      if (!["lookup", "detail", "groupDetail", "groupSeen"].includes(c.op)) await refresh();
      return result;
    },
    [uid, refresh, restricted],
  );
  const snap = snapshot?.uid === uid ? snapshot : undefined;
  // Until it has synced, show what this phone last had, even while the sign-in is being restored.
  const owner = uid || (user ? null : copyOwner());
  const copy = useMemo(() => owner ? overviewCopy(owner) : undefined, [owner]);
  return (
    <Context.Provider
      value={{
        uid,
        data: snap ? snap.data : copy,
        failed,
        push: !!snap?.push,
        visible: isNative || !!snap,
        refresh,
        run,
        restricted,
      }}
    >
      {children}
    </Context.Provider>
  );
}
