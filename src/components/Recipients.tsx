import { Link } from "react-router-dom";
import { useSocial, say } from "../lib/social";
import { accountKey } from "../lib/accountStorage";
import { Duration } from "./PersonalSettings";

export interface Draft {
  key: string;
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
  change,
  ids,
  setIds,
  minutes,
  setMinutes,
}: {
  privatePoll: boolean;
  change: (p: boolean) => void;
  ids: string[];
  setIds: (ids: string[]) => void;
  minutes: number;
  setMinutes: (n: number) => void;
}) {
  const { data, uid, failed } = useSocial();
  if (!privatePoll && !data?.me) return null;
  const contacts = data?.contacts ?? [];
  return (
    <div className="ms-stack ms-scope" data-private-poll={privatePoll ? "yes" : "no"}>
      <div className="ms-switch">
        <button type="button" aria-pressed={!privatePoll} onClick={() => change(false)}>
          {say("持链接者可参与", "Anyone with link")}
        </button>
        <button type="button" aria-pressed={privatePoll} onClick={() => change(true)}>
          {say("仅受邀账号", "Invite only")}
        </button>
      </div>
      {!privatePoll ? (
        <p className="ms-hint">{say("收到链接的人可转发给其他人。", "Anyone can forward this link.")}</p>
      ) : (
        <>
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
                  ? say("同步失败，前往联系人重试", "Sync failed. Retry in Contacts")
                  : say("查看联系人资料", "Check your profile")}
            </Link>
          ) : !contacts.length ? (
            <Link to="/contacts">{say("先添加一位联系人", "Add a contact first")}</Link>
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
              {say("移除已失效的联系人", "Remove unavailable contacts")}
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
