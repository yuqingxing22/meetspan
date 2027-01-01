import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { say, useSocial, reason } from "../lib/social";
import type { Command, GroupDetail, GroupReply } from "../lib/socialTypes";
import { Identity } from "./PersonalSettings";
import Dialog from "./Dialog";
import Icon from "./Icon";
import { localTime } from "./Inbox";
import { useToast } from "../lib/useToast";

export const groupReplyLabel = (reply: string) =>
  ({
    ack: say("已收到", "Received"),
    works: say("时间合适", "That time works"),
    reschedule: say("希望改期", "Please reschedule"),
    more: say("请补充时段", "More times, please"),
    link: say("会议链接", "Meeting link"),
    poll: say("发起了排期", "Started a poll"),
  }[reply] || "");
export default function GroupSpace() {
  const { data, uid, run } = useSocial();
  const [params, setParams] = useSearchParams();
  const id = params.get("group");
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const key = useRef(crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const { node, show } = useToast();
  async function act(command: Command) {
    if (busy) return;
    setBusy(true);
    try {
      const result = await run(command);
      if (command.op === "groupCreate") {
        setCreating(false);
        setName("");
        setSelected([]);
        key.current = crypto.randomUUID();
        setParams({ group: result.id! });
      }
    } catch (e) {
      show(reason(e));
    } finally {
      setBusy(false);
    }
  }
  const group = data?.groups?.find((g) => g.id === id);
  if (id && group?.status === "active")
    return <GroupRoom key={uid + id} id={id} />;
  return (
    <div className="ms-stack">
      <div className="ms-between">
        <h2>{say("我的小组", "My groups")}</h2>
        <button className="btn btn-primary" onClick={() => setCreating(true)}>
          <Icon name="plus" />
          {say("建立小组", "New group")}
        </button>
      </div>
      {id && !group && (
        <p role="status">
          {say(
            "邀请已失效或你已离开小组。",
            "This invitation expired or you left the group."
          )}
        </p>
      )}
      {!data?.groups?.length && (
        <section className="card ms-empty">
          <Icon name="users" size={36} />
          <h2>{say("常约的人，放在一起", "Keep your regulars together")}</h2>
          <p>
            {say(
              "建立小组，下次一起选时间。",
              "Create a group to plan your next meeting together."
            )}
          </p>
        </section>
      )}
      {data?.groups?.map((g) => (
        <section className="card ms-stack" key={g.id}>
          {g.status === "active" ? (
            <Link
              className="ms-between group-link"
              to={"/contacts?group=" + g.id}
            >
              <div>
                <h2>{g.name}</h2>
                <small>
                  {g.members.length}
                  {say(" 位成员", " members")}
                </small>
              </div>
              <span>
                {g.unread > 0 && <b className="group-count">{g.unread}</b>}
                <Icon name="chevronRight" />
              </span>
            </Link>
          ) : (
            <>
              <h2>{g.name}</h2>
              <p>{say("邀请你加入小组", "You’re invited to join")}</p>
              <div className="ms-actions">
                <button
                  className="btn btn-primary"
                  disabled={busy}
                  onClick={() => void act({ op: "groupAccept", id: g.id })}
                >
                  {say("加入", "Join")}
                </button>
                <button
                  className="btn"
                  disabled={busy}
                  onClick={() => void act({ op: "groupLeave", id: g.id })}
                >
                  {say("忽略", "Decline")}
                </button>
              </div>
            </>
          )}
        </section>
      ))}
      {creating && (
        <Dialog
          title={say("建立小组", "New group")}
          busy={busy}
          onClose={() => setCreating(false)}
        >
          <fieldset disabled={busy} className="ms-body ms-stack">
            <label className="ms-field">
              {say("小组名称", "Group name")}
              <input
                type="text"
                value={name}
                maxLength={40}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <p className="ms-hint">
              {say(
                "邀请好友加入，最多 20 人。",
                "Invite friends to join. Up to 20 members."
              )}
            </p>
            {data?.contacts.map((p) => (
              <label className="ms-check" key={p.id}>
                <input
                  type="checkbox"
                  checked={selected.includes(p.id)}
                  disabled={!selected.includes(p.id) && selected.length >= 19}
                  onChange={(e) =>
                    setSelected(
                      e.target.checked
                        ? [...selected, p.id]
                        : selected.filter((id) => id !== p.id)
                    )
                  }
                />
                {p.alias || p.name}
              </label>
            ))}
            {!data?.contacts.length && (
              <Link to="/contacts?tab=friends">
                {say("添加好友", "Add friends")}
              </Link>
            )}
            <button
              className="btn btn-primary"
              disabled={!name.trim()}
              onClick={() =>
                void act({
                  op: "groupCreate",
                  key: key.current,
                  name,
                  recipients: selected,
                })
              }
            >
              {say("创建并邀请", "Create and invite")}
            </button>
          </fieldset>
        </Dialog>
      )}
      {node}
    </div>
  );
}
function GroupRoom({ id }: { id: string }) {
  const { run, uid, data, refresh } = useSocial();
  const [group, setGroup] = useState<GroupDetail>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [meeting, setMeeting] = useState("");
  const [reply, setReply] = useState<GroupReply>("ack");
  const [link, setLink] = useState("");
  const history = useRef(false);
  const [hasEarlier, setHasEarlier] = useState(true);
  const [member, setMember] = useState<GroupDetail["members"][number]>();
  const { node, show } = useToast();
  const thread = useRef<HTMLElement>(null);
  const followLatest = useRef(true);
  useEffect(() => {
    if (followLatest.current && thread.current)
      thread.current.scrollTop = thread.current.scrollHeight;
  }, [group?.messages]);
  const key = useRef(crypto.randomUUID());
  const mounted = useRef(true);
  const load = useCallback(async () => {
    try {
      const result = await run({ op: "groupDetail", id });
      if (!mounted.current) return;
      setGroup((previous) => {
        if (!history.current || !previous || !result.group) return result.group;
        const messages = [
          ...new Map(
            [...previous.messages, ...result.group.messages].map((m) => [
              m.id,
              m,
            ])
          ).values(),
        ].sort((a, b) => a.id - b.id);
        return { ...result.group, messages };
      });
      setError("");
      const latest =
        result.group?.messages[result.group.messages.length - 1]?.id;
      if (latest) await run({ op: "groupSeen", id, message: latest });
    } catch (e) {
      if (mounted.current) {
        setError(reason(e));
        setGroup(undefined);
      }
    }
  }, [run, id]);
  useEffect(() => {
    mounted.current = true;
    void load();
    const sync = () => {
      if (!document.hidden && navigator.onLine) {
        void refresh();
        void load();
      }
    };
    const timer = setInterval(sync, 10000);
    window.addEventListener("meetspan.inbox", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      mounted.current = false;
      clearInterval(timer);
      window.removeEventListener("meetspan.inbox", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [load, refresh]);
  async function act(command: Command) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await run(command);
      if (command.op === "report") show(say("举报已提交", "Report submitted"));
      if (command.op === "block") setMember(undefined);
      if (command.op === "groupSend") {
        followLatest.current = true;
        key.current = crypto.randomUUID();
        setLink("");
      }
      if (!["groupLeave", "groupDelete", "block"].includes(command.op)) {
        await load();
      }
    } catch (e) {
      setError(reason(e));
    } finally {
      setBusy(false);
    }
  }
  async function older() {
    if (!group?.messages.length || busy) return;
    setBusy(true);
    followLatest.current = false;
    try {
      const result = await run({
        op: "groupDetail",
        id,
        before: group.messages[0].id,
      });
      history.current = true;
      setHasEarlier((result.group?.messages.length || 0) === 100);
      setGroup((current) =>
        current
          ? {
              ...current,
              messages: [
                ...new Map(
                  [...(result.group?.messages || []), ...current.messages].map(
                    (m) => [m.id, m]
                  )
                ).values(),
              ].sort((a, b) => a.id - b.id),
            }
          : current
      );
    } catch (e) {
      setError(reason(e));
    } finally {
      setBusy(false);
    }
  }
  const choices = [
    ...new Map(group?.messages.map((m) => [m.meeting, m.title])).entries(),
  ];
  const target = meeting || choices[choices.length - 1]?.[0] || "";
  return (
    <div className="ms-stack">
      <Link className="ios-back" to="/contacts">
        <Icon name="chevronLeft" />
        {say("小组", "Groups")}
      </Link>
      {error && (
        <div className="notice notice-warn" role="alert">
          {error}
          <button className="btn" onClick={() => void load()}>
            {say("重试", "Retry")}
          </button>
        </div>
      )}
      {!group && !error && <p role="status">{say("正在加载…", "Loading…")}</p>}
      {group && (
        <>
          <div className="ms-between">
            <h2>{group.name}</h2>
            <Link className="btn btn-primary" to={"/new?group=" + id}>
              <Icon name="plus" />
              {say("一起约时间", "Plan together")}
            </Link>
          </div>
          <details className="card ms-stack group-settings">
            <summary>
              {group.members.length}
              {say(" 位成员与设置", " members & settings")}
            </summary>
            <label className="ms-check">
              <input
                type="checkbox"
                checked={!!group.muted}
                disabled={busy}
                onChange={(e) =>
                  void act({ op: "groupMute", id, muted: e.target.checked })
                }
              />
              {say("小组静音", "Mute group")}
            </label>
            {group.members.map((p) => (
              <div className="ms-between" key={p.id}>
                <Identity person={p} />
                {p.id !== uid && (
                  <button
                    className="btn btn-sm"
                    disabled={busy}
                    aria-label={say("管理成员：", "Manage member: ") + p.name}
                    onClick={() => setMember(p)}
                  >
                    <Icon name="more" />
                  </button>
                )}
              </div>
            ))}
            {group.owner === uid && (
              <>
                <h3>{say("邀请好友", "Invite friends")}</h3>
                {data?.contacts
                  .filter(
                    (p) =>
                      ![...group.members, ...group.invitations].some(
                        (m) => m.id === p.id
                      )
                  )
                  .map((p) => (
                    <button
                      className="btn"
                      key={p.id}
                      disabled={busy}
                      onClick={() =>
                        void act({ op: "groupInvite", id, person: p.id })
                      }
                    >
                      {p.alias || p.name}
                      <Icon name="plus" />
                    </button>
                  ))}
                {group.invitations.map((p) => (
                  <div className="ms-between" key={p.id}>
                    <Identity person={p} sub={say("等待加入", "Invited")} />
                    <button
                      className="btn"
                      disabled={busy}
                      onClick={() =>
                        void act({ op: "groupRemove", id, person: p.id })
                      }
                    >
                      {say("撤回", "Withdraw")}
                    </button>
                  </div>
                ))}
              </>
            )}
            <button
              className="btn btn-danger-ghost"
              disabled={busy}
              onClick={() => {
                if (
                  confirm(
                    group.owner === uid
                      ? say(
                          "解散小组并删除群内交流？",
                          "Dissolve the group and delete its conversation?"
                        )
                      : say("退出小组？", "Leave this group?")
                  )
                )
                  void act({
                    op: group.owner === uid ? "groupDelete" : "groupLeave",
                    id,
                  });
              }}
            >
              {group.owner === uid
                ? say("解散小组", "Dissolve group")
                : say("退出小组", "Leave group")}
            </button>
          </details>
          <section
            ref={thread}
            className="card ms-stack group-thread"
            onScroll={() => {
              const el = thread.current;
              if (el)
                followLatest.current =
                  el.scrollHeight - el.scrollTop - el.clientHeight < 64;
            }}
            aria-label={say("排期交流", "Group conversation")}
          >
            {!group.messages.length && (
              <p className="ms-hint">
                {say(
                  "发起一场排期，在这里一起确认时间。",
                  "Start a poll to coordinate a time here."
                )}
              </p>
            )}
            {hasEarlier && group.messages.length >= 100 && (
              <button
                className="btn"
                disabled={busy}
                onClick={() => void older()}
              >
                {say("查看更早交流", "Earlier messages")}
              </button>
            )}
            {group.messages.map((m) => (
              <article
                className="group-message"
                data-self={m.sender === uid}
                key={m.id}
              >
                <small>
                  {m.name} · {localTime(m.created)}
                </small>
                <Link to={"/private/" + m.meeting}>{m.title}</Link>
                <p>{groupReplyLabel(m.reply)}</p>
                {m.link && (
                  <a href={m.link} target="_blank" rel="noopener noreferrer">
                    {m.link}
                  </a>
                )}
              </article>
            ))}
          </section>
          {!!choices.length && (
            <fieldset
              disabled={busy}
              className="card ms-stack ms-body group-compose"
            >
              <label className="ms-field">
                {say("关于哪场排期", "About this poll")}
                <select
                  value={target}
                  onChange={(e) => {
                    setMeeting(e.target.value);
                    key.current = crypto.randomUUID();
                  }}
                >
                  {choices.map(([value, title]) => (
                    <option key={value} value={value}>
                      {title}
                    </option>
                  ))}
                </select>
              </label>
              <div className="ms-actions">
                {(["ack", "works", "reschedule", "more", "link"] as const).map(
                  (r) => (
                    <button
                      className="btn btn-sm"
                      aria-pressed={reply === r}
                      key={r}
                      onClick={() => {
                        setReply(r);
                        key.current = crypto.randomUUID();
                      }}
                    >
                      {groupReplyLabel(r)}
                    </button>
                  )
                )}
              </div>
              {reply === "link" && (
                <label className="ms-field">
                  {say("会议链接", "Meeting link")}
                  <input
                    type="url"
                    value={link}
                    onChange={(e) => {
                      setLink(e.target.value);
                      key.current = crypto.randomUUID();
                    }}
                    placeholder="https://meet.google.com/…"
                  />
                </label>
              )}
              <button
                className="btn btn-primary"
                disabled={!target || (reply === "link" && !link.trim())}
                onClick={() =>
                  void act({
                    op: "groupSend",
                    id,
                    key: key.current,
                    meeting: target,
                    reply,
                    link: reply === "link" ? link.trim() : "",
                  })
                }
              >
                {say("发送", "Send")}
              </button>
            </fieldset>
          )}
        </>
      )}
      {member && group && (
        <Dialog
          title={member.name}
          busy={busy}
          onClose={() => setMember(undefined)}
        >
          <div className="ms-stack">
            {group.owner === uid && (
              <button
                className="btn"
                disabled={busy}
                onClick={() => {
                  if (confirm(say("移除这位成员？", "Remove this member?"))) {
                    void act({ op: "groupRemove", id, person: member.id });
                    setMember(undefined);
                  }
                }}
              >
                {say("移出小组", "Remove from group")}
              </button>
            )}
            <button
              className="btn"
              disabled={busy}
              onClick={() => {
                if (
                  confirm(
                    say(
                      "将此账号提交人工审核？",
                      "Report this account for review?"
                    )
                  )
                )
                  void act({ op: "report", peer: member.id });
              }}
            >
              {say("举报", "Report")}
            </button>
            <button
              className="btn btn-danger-ghost"
              disabled={busy}
              onClick={() => {
                if (
                  confirm(
                    say(
                      "屏蔽后将移除好友和双方互发的邀请，并退出共同小组。你创建的小组会移除对方。",
                      "Block this person, revoke mutual invitations and leave shared groups? They will be removed from groups you own."
                    )
                  )
                )
                  void act({ op: "block", peer: member.id });
              }}
            >
              {say("屏蔽", "Block")}
            </button>
          </div>
        </Dialog>
      )}
      {node}
    </div>
  );
}
