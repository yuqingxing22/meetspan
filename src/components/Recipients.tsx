import { Link } from "react-router-dom";
import { useSocial, say } from "../lib/social";
import { accountKey } from "../lib/accountStorage";
import { nativeUI } from "../lib/nativeUI";
import { Duration } from "./PersonalSettings";

export interface Draft {
  key: string;
  group?: string;
  title: string;
  dates: string[];
  tz: string;
  startHour: number;
  endHour: number;
  deadline: string;
  minutes: number;
  recipients: string[];
  meetingLink: string;
}
export function readDraft(uid: string): Draft | undefined {
  try {
    return JSON.parse(localStorage.getItem(accountKey("invitation", uid)) || "null") ?? undefined;
  } catch {
    return;
  }
}
export function saveDraft(uid: string, d?: Draft) {
  try {
    const k = accountKey("invitation", uid);
    if (d) localStorage.setItem(k, JSON.stringify(d));
    else localStorage.removeItem(k);
    return true;
  } catch {
    return false;
  }
}

export function Recipients({
  privatePoll,
  groupId,
  onGroupChange,
  change,
  ids,
  setIds,
  minutes,
  setMinutes,
}: {
  privatePoll: boolean;
  groupId?: string;
  onGroupChange?: (id: string) => void;
  change: (p: boolean) => void;
  ids: string[];
  setIds: (ids: string[]) => void;
  minutes: number;
  setMinutes: (n: number) => void;
}) {
  const { data, uid, failed } = useSocial();
  if (!privatePoll && !data?.me) return null;
  const group = data?.groups?.find(g => g.id === groupId && g.status === "active");
  const contacts = group ? group.members.filter(p => p.id !== uid).map(p => ({ ...p, favorite: 0, alias: "", groupName: "" })) : data?.contacts ?? [];
  return (
    <div className="ms-stack ms-scope" data-private-poll={privatePoll ? "yes" : "no"}>
      <div className="ms-switch">
        <button type="button" aria-pressed={!privatePoll} onClick={() => change(false)}>
          {say("持链接者可参与", "Anyone with link")}
        </button>
        <button type="button" aria-pressed={privatePoll} onClick={() => change(true)}>
          {say("仅受邀账号", "Invite only")}
        </button>
        {nativeUI.Thumb && <nativeUI.Thumb />}
      </div>
      {!privatePoll ? (
        <p className="ms-hint">{say("收到链接的人可转发给其他人。", "Anyone can forward this link.")}</p>
      ) : (
        <>
          {!!data?.groups?.some(g => g.status === "active") && onGroupChange && <label className="ms-field">{say("一起邀请", "Invite a group")}<select value={groupId || ""} onChange={e => onGroupChange(e.target.value)}><option value="">{say("选择好友", "Choose friends")}</option>{data.groups.filter(g => g.status === "active").map(g => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>}
          <p className="ms-hint">
            {say(
              "仅限下方选中的账号。转发链接无法授权。",
              "Only selected accounts can open the poll, even if a link is forwarded.",
            )}
          </p>
          {!data?.me ? (
            <Link to="/contacts">
              {!uid
                ? say("请登录后再邀请", "Sign in to invite")
                : failed
                  ? say("同步失败，前往好友重试", "Sync failed. Retry in Friends")
                  : say("查看好友资料", "Check your profile")}
            </Link>
          ) : !contacts.length ? (
            <Link to={group ? "/contacts?group=" + group.id : "/contacts?tab=friends"}>{group ? say("先邀请好友加入小组", "Invite friends to the group first") : say("先添加一位好友", "Add a friend first")}</Link>
          ) : (
            <div className="ms-choices">
              {contacts.map((c) => (
                <label className="ms-check" key={c.id}>
                  <input
                    type="checkbox"
                    checked={ids.includes(c.id)}
                    disabled={ids.length >= 20 && !ids.includes(c.id)}
                    onChange={(e) => setIds(e.target.checked ? [...ids, c.id] : ids.filter((id) => id !== c.id))}
                  />
                  <span>
                    {c.favorite ? "★ " : ""}
                    {c.alias || c.name}
                    {c.groupName ? " · " + c.groupName : ""}
                  </span>
                </label>
              ))}
            </div>
          )}
          {data && ids.some((id) => !contacts.some((c) => c.id === id)) && (
            <button className="btn" onClick={() => setIds(ids.filter((id) => contacts.some((c) => c.id === id)))}>
              {say("移除已失效的邀请对象", "Remove unavailable people")}
            </button>
          )}
          <div className="ms-field">
            {say("会议时长", "Meeting length")}
            <Duration minutes={minutes} set={setMinutes} />
          </div>
        </>
      )}
    </div>
  );
}
