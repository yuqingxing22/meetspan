import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { say, useSocial, reason } from "../lib/social";
import type { Command, GroupDetail, GroupReply } from "../lib/socialTypes";
import { Identity } from "./PersonalSettings";
import Dialog from "./Dialog";
import Icon from "./Icon";
import { t } from "../lib/i18n";
import Toggle from "./Toggle";
import { Avatar, GroupAvatar } from "./Avatar";
import { meetingService } from "../lib/meetingLink";
import { localClock, localDay } from "./Inbox";
import { useToast } from "../lib/useToast";
import { ask } from "../lib/ask";
import { isNative } from "../lib/native";
import { nativeUI } from "../lib/nativeUI";

export const groupReplyLabel = (reply: string) =>
  ({
    ack: say("已收到", "Received"),
    works: say("时间合适", "That time works"),
    reschedule: say("希望改期", "Please reschedule"),
    more: say("请补充时段", "More times, please"),
    link: say("会议链接", "Meeting link"),
    poll: say("发起了投票", "Started a poll"),
  }[reply] || "");
export default function GroupSpace({ adding, setAdding }: { adding: boolean; setAdding: (v: boolean) => void }) {
  const { data, uid, run } = useSocial();
  const People = nativeUI.People;
  const [params, setParams] = useSearchParams();
  const id = params.get("group");
  const [creating, setCreating] = useState(false);
  useEffect(() => {
    if (!adding) return;
    setCreating(true);
    setAdding(false);
  }, [adding, setAdding]);
  const [name, setName] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const key = useRef(crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  // A toast would sit underneath the sheet.
  const [note, setNote] = useState("");
  const { node, show } = useToast();
  async function act(command: Command) {
    if (busy) return;
    setBusy(true);
    setNote("");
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
      if (People && creating) setNote(reason(e));
      else show(reason(e));
    } finally {
      setBusy(false);
    }
  }
  const group = data?.groups?.find((g) => g.id === id);
  const invited = data?.groups?.filter((g) => g.status === "invited") ?? [];
  const joined = data?.groups?.filter((g) => g.status === "active") ?? [];
  return (
    <div className="ms-stack">
      {!isNative && <div className="ms-between">
        <h2>{say("我的小组", "My groups")}</h2>
        <button className="btn btn-primary" onClick={() => setCreating(true)}>
          <Icon name="plus" />
          {say("建立小组", "New group")}
        </button>
      </div>}
      {id && !group && (
        <p role="status">
          {say(
            "邀请已失效或你已离开小组。",
            "This invitation expired or you left the group."
          )}
        </p>
      )}
      {!data?.groups?.length && (People ? (
        <People.Blank
          kind="groups"
          title={say("常约的人，放在一起", "Keep your regulars together")}
          text={data?.contacts.length
            ? say("建一个小组，下次选好日期就能一起约，不用逐个邀请。", "Make a group, and next time you invite everyone at once.")
            : say("小组由好友组成。先添加好友，再把常约的人放进一个小组。", "Groups are made of friends. Add a few, then put the ones you meet often in a group.")}
        >
          {data?.contacts.length ? (
            <button className="btn btn-primary" onClick={() => setCreating(true)}>{say("建立小组", "New group")}</button>
          ) : <>
            <Link className="btn btn-primary" to="/contacts?tab=friends&add=1">{say("添加好友", "Add friend")}</Link>
            <button className="ios-tutorial" onClick={() => setCreating(true)}>{say("先建好小组", "Make a group first")}</button>
          </>}
        </People.Blank>
      ) : (
        <section className="card ms-empty">
          <span className="ms-symbol"><Icon name="users" size={28} /></span>
          <h2>{say("常约的人，放在一起", "Keep your regulars together")}</h2>
          <p>
            {say(
              "建立小组，下次一起选时间。",
              "Create a group to plan your next meeting together."
            )}
          </p>
        </section>
      ))}
      {invited.map((g) => (
        <section className="card ms-stack" key={g.id}>
          <div className="ms-person">
            <GroupAvatar people={g.members.filter((p) => p.id !== uid)} />
            <span className="ms-item-text">
              <strong>{g.name}</strong>
              <small>{say("邀请你加入小组", "You’re invited to join")}</small>
            </span>
          </div>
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
        </section>
      ))}
      {joined.length > 0 && (
        <div className="card ms-list">
          {joined.map((g) => (
            <Link className="ms-item" key={g.id} to={"/contacts?group=" + g.id}>
              <GroupAvatar people={g.members.filter((p) => p.id !== uid)} />
              <span className="ms-item-text">
                <strong>{g.name}</strong>
                <small>
                  {g.members.length === 1
                    ? say("1 位成员", "1 member")
                    : g.members.length + say(" 位成员", " members")}
                  {g.muted ? say(" · 已静音", " · Muted") : ""}
                </small>
              </span>
              {g.unread > 0 && (
                <b className="group-count" aria-label={g.unread + say(" 条新回复", " new")}>{g.unread}</b>
              )}
              <Icon name="chevronRight" />
            </Link>
          ))}
        </div>
      )}
      {creating && People && (
        <People.NewGroup
          contacts={data?.contacts ?? []} name={name} setName={setName} chosen={selected} setChosen={setSelected} busy={busy} note={note}
          create={() => void act({ op: "groupCreate", key: key.current, name, recipients: selected })}
          onClose={() => { setCreating(false); setNote(""); }}
        />
      )}
      {creating && !People && (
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
                <Identity person={{ ...p, name: p.alias || p.name }} />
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
export function GroupRoom({ id, name }: { id: string; name: string }) {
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
  const [settings, setSettings] = useState(false);
  const [note, setNote] = useState("");
  const navigate = useNavigate();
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
    setNote("");
    try {
      await run(command);
      if (command.op === "report") setNote(say("举报已提交", "Report submitted"));
      if (["groupLeave", "groupDelete"].includes(command.op)) navigate("/contacts", { replace: true });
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
  const sheet = !!group && (settings || !!member);
  const problem = error && (
    <div className="notice notice-warn ms-between" role="alert">
      <span>{error}</span>
      {!sheet && (
        <button className="btn btn-sm" onClick={() => void load()}>
          {say("重试", "Retry")}
        </button>
      )}
    </div>
  );
  const owner = group?.owner === uid;
  const addable = (data?.contacts ?? []).filter(
    (p) => ![...(group?.members ?? []), ...(group?.invitations ?? [])].some((m) => m.id === p.id)
  );
  const replies = ["ack", "works", "reschedule", "more", "link"] as const;
  // A changed reply is a new one, not a retry of the last.
  function choose(change: () => void) {
    change();
    key.current = crypto.randomUUID();
  }
  const send = () =>
    void act({
      op: "groupSend",
      id,
      key: key.current,
      meeting: target,
      reply,
      link: reply === "link" ? link.trim() : "",
    });
  const conversation = group && (
    <>
              {hasEarlier && group.messages.length >= 100 && (
                <button className="btn" disabled={busy} onClick={() => void older()}>
                  {say("查看更早交流", "Earlier messages")}
                </button>
              )}
              {group.messages.map((m, i) => {
                const own = m.sender === uid;
                const day = localDay(m.created);
                const previous = group.messages[i - 1];
                // Replies in a row about one poll only need to name it once.
                const named = previous?.meeting === m.meeting;
                const poll = (
                  <Link className="group-poll" to={"/private/" + m.meeting}>
                    <Icon name="calendar" />
                    <span>{m.title}</span>
                    <Icon name="chevronRight" size={14} />
                  </Link>
                );
                return (
                  <Fragment key={m.id}>
                    {(!previous || day !== localDay(previous.created)) && (
                      <p className="group-day">{day}</p>
                    )}
                    {m.reply === "poll" ? (
                      <article className="group-event">
                        <p>
                          {own
                            ? say("你发起了投票", "You started a poll")
                            : m.name + say(" 发起了投票", " started a poll")}
                          <small>{localClock(m.created)}</small>
                        </p>
                        {poll}
                      </article>
                    ) : (
                      <article className="group-message" data-self={own}>
                        {!own && <Avatar person={{ id: m.sender, name: m.name }} />}
                        <div>
                          <small>
                            {own ? <span className="sr-only">{say("我", "You")} </span> : m.name + " · "}
                            {localClock(m.created)}
                          </small>
                          <p>{groupReplyLabel(m.reply)}</p>
                          {m.link && (
                            <a className="group-poll" href={m.link} target="_blank" rel="noopener noreferrer">
                              <Icon name="video" />
                              <span>{say("打开 ", "Open ") + t(meetingService(m.link))}</span>
                            </a>
                          )}
                          {!named && poll}
                        </div>
                      </article>
                    )}
                  </Fragment>
                );
              })}
    </>
  );
  const closeSheet = (shut: () => void) => () => {
    shut();
    setError("");
    setNote("");
  };
  async function leave() {
    if (await ask(owner ? {
      title: say("解散小组？", "Dissolve this group?"),
      body: say("小组和群内交流会一起删除，无法恢复。", "The group and its conversation will be deleted. This can’t be undone."),
      yes: say("解散", "Dissolve"),
      danger: true,
    } : {
      title: say("退出小组？", "Leave this group?"),
      yes: say("退出", "Leave"),
      danger: true,
    }))
      void act({ op: owner ? "groupDelete" : "groupLeave", id });
  }
  async function removeMember(person: string) {
    if (await ask({ title: say("移除这位成员？", "Remove this member?"), yes: say("移除", "Remove"), danger: true })) {
      void act({ op: "groupRemove", id, person });
      setMember(undefined);
    }
  }
  async function report(peer: string) {
    if (await ask({ title: say("举报这个账号？", "Report this account?"), body: say("我们会人工审核。", "We’ll review it."), yes: say("举报", "Report") }))
      void act({ op: "report", peer });
  }
  async function block(peer: string) {
    if (await ask({
      title: say("屏蔽这个人？", "Block this person?"),
      body: say(
        "屏蔽后将移除好友和双方互发的邀请，并退出共同小组。你创建的小组会移除对方。",
        "This removes the friendship and invitations between you, and you leave shared groups. They will be removed from groups you own.",
      ),
      yes: say("屏蔽", "Block"),
      danger: true,
    }))
      void act({ op: "block", peer });
  }
  const People = nativeUI.People;
  const dialogs = People && group ? (
    member ? (
      <People.Stranger
        person={member} busy={busy} note={error ? <span className="error-text" role="alert">{error}</span> : note} onClose={closeSheet(() => setMember(undefined))}
        remove={owner ? () => void removeMember(member.id) : undefined} report={() => void report(member.id)} block={() => void block(member.id)}
      />
    ) : settings && (
      <People.Members
        group={group} uid={uid} friends={!!data?.contacts.length} addable={addable} busy={busy}
        note={error ? <span className="error-text" role="alert">{error}</span> : note} onClose={closeSheet(() => setSettings(false))}
        mute={(muted) => act({ op: "groupMute", id, muted })} open={setMember} leave={() => void leave()}
        withdraw={(person) => void act({ op: "groupRemove", id, person })} invite={(person) => void act({ op: "groupInvite", id, person })}
      />
    )
  ) : (
    <>
      {settings && group && !member && (
        <Dialog
          title={say("成员与设置", "Members & settings")}
          busy={busy}
          onClose={closeSheet(() => setSettings(false))}
        >
          <fieldset disabled={busy} className="ms-body ms-stack">
            {problem}
            <Toggle
              label={say("小组静音", "Mute group")}
              hint={say("不再推送这个小组的回复", "Stop push notifications for replies here")}
              checked={!!group.muted}
              onChange={(muted) => act({ op: "groupMute", id, muted })}
            />
            <section className="ms-section">
              <h3>{say("成员", "Members")} · {group.members.length}</h3>
              {group.members.map((p) => (
                <div className="ms-person" key={p.id}>
                  <Identity
                    person={p}
                    sub={[p.id === uid && say("我", "You"), p.id === group.owner && say("组长", "Owner")]
                      .filter(Boolean)
                      .join(" · ")}
                  />
                  {p.id !== uid && (
                    <button
                      className="btn btn-ghost icon-only"
                      aria-label={say("管理成员：", "Manage member: ") + p.name}
                      onClick={() => setMember(p)}
                    >
                      <Icon name="more" size={20} />
                    </button>
                  )}
                </div>
              ))}
              {owner && group.invitations.map((p) => (
                <div className="ms-person" key={p.id}>
                  <Identity person={p} sub={say("等待加入", "Invited")} />
                  <button
                    className="btn btn-sm"
                    onClick={() => void act({ op: "groupRemove", id, person: p.id })}
                  >
                    {say("撤回", "Withdraw")}
                  </button>
                </div>
              ))}
            </section>
            {owner && (
              <section className="ms-section">
                <h3>{say("邀请好友", "Invite friends")}</h3>
                {addable.map((p) => (
                  <div className="ms-person" key={p.id}>
                    <Identity person={{ ...p, name: p.alias || p.name }} />
                    <button
                      className="btn btn-sm"
                      aria-label={say("邀请 ", "Invite ") + (p.alias || p.name)}
                      onClick={() => void act({ op: "groupInvite", id, person: p.id })}
                    >
                      {say("邀请", "Invite")}
                    </button>
                  </div>
                ))}
                {!addable.length && (
                  <p className="ms-hint">
                    {data?.contacts.length
                      ? say("好友都已在小组里。", "All your friends are already here.")
                      : say("还没有好友可以邀请。", "No friends to invite yet.")}{" "}
                    <Link to="/contacts?tab=friends">{say("添加好友", "Add friends")}</Link>
                  </p>
                )}
              </section>
            )}
            <div className="ms-menu">
              <button data-danger onClick={() => void leave()}>
                <Icon name={owner ? "trash" : "leave"} size={19} />
                {owner ? say("解散小组", "Dissolve group") : say("退出小组", "Leave group")}
              </button>
            </div>
          </fieldset>
        </Dialog>
      )}
      {member && group && (
        <Dialog
          title={member.name}
          busy={busy}
          onClose={closeSheet(() => setMember(undefined))}
        >
          <fieldset disabled={busy} className="ms-body ms-stack">
            {problem}
            {note && <p className="notice" role="status">{note}</p>}
            <div className="ms-menu">
              {owner && (
                <button onClick={() => void removeMember(member.id)}>
                  <Icon name="userMinus" size={19} />
                  {say("移出小组", "Remove from group")}
                </button>
              )}
              <button onClick={() => void report(member.id)}>
                <Icon name="flag" size={19} />
                {say("举报", "Report")}
              </button>
              <button data-danger onClick={() => void block(member.id)}>
                <Icon name="ban" size={19} />
                {say("屏蔽", "Block")}
              </button>
            </div>
          </fieldset>
        </Dialog>
      )}
    </>
  );
  if (nativeUI.Room) return (
    <nativeUI.Room view={{
      id, uid, name: group?.name ?? name, group, cards: data?.cards ?? [], problem: !sheet && problem,
      older: hasEarlier && (group?.messages.length ?? 0) >= 100 ? () => void older() : undefined, loading: !group && !error,
      polls: choices, target, setTarget: (v) => choose(() => setMeeting(v)),
      replies: replies.map((r) => ({ id: r, label: groupReplyLabel(r) })), reply, setReply: (r) => choose(() => setReply(r)),
      link, setLink: (v) => choose(() => setLink(v)), send, busy, openSettings: () => setSettings(true), followLatest, dialogs,
    }} />
  );
  return (
    <div className="ms-stack">
      {!sheet && problem}
      {!group && !error && <p role="status">{say("正在加载…", "Loading…")}</p>}
      {group && (
        <>
          <div className="ms-between group-head">
            <button className="group-members" onClick={() => setSettings(true)}>
              <span className="ms-avatars">
                {group.members.slice(0, 4).map((p) => (
                  <Avatar key={p.id} person={p} />
                ))}
              </span>
              <span>
                {group.members.length}
                {group.members.length === 1 ? say(" 位成员", " member") : say(" 位成员", " members")}
                <small>
                  {say("查看与设置", "Settings")}
                  {group.muted ? say(" · 已静音", " · Muted") : ""}
                </small>
              </span>
              <Icon name="chevronRight" />
            </button>
            <Link className="btn btn-primary" to={"/new?group=" + id}>
              <Icon name="plus" />
              {say("一起约时间", "Plan together")}
            </Link>
          </div>
          {!group.messages.length ? (
            <section className="card ms-quiet">
              <span className="ms-symbol"><Icon name="calendar" size={26} /></span>
              <p>{say("还没有投票", "No polls yet")}</p>
              <small>
                {say("发起一个投票，在这里一起确认时间。", "Start a poll to agree on a time here.")}
              </small>
            </section>
          ) : (
            <section
              ref={thread}
              className="card ms-stack group-thread"
              onScroll={() => {
                const el = thread.current;
                if (el) followLatest.current = el.scrollHeight - el.scrollTop - el.clientHeight < 64;
              }}
              aria-label={say("小组对话", "Group conversation")}
            >
              {conversation}
            </section>
          )}
          {!!choices.length && (
            <fieldset disabled={busy} className="ms-stack ms-body group-compose">
              {choices.length > 1 ? (
                <label className="ms-field">
                  {say("回复哪个投票", "Reply about")}
                  <select
                    value={target}
                    onChange={(e) => choose(() => setMeeting(e.target.value))}
                  >
                    {choices.map(([value, title]) => (
                      <option key={value} value={value}>
                        {title}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <p className="ms-hint">{say("回复：", "Reply about: ") + choices[0][1]}</p>
              )}
              <div className="group-replies" role="group" aria-label={say("选择回复", "Choose a reply")}>
                {replies.map((r) => (
                  <button
                    className="btn btn-sm"
                    aria-pressed={reply === r}
                    key={r}
                    onClick={() => choose(() => setReply(r))}
                  >
                    {groupReplyLabel(r)}
                  </button>
                ))}
              </div>
              {reply === "link" && (
                <label className="ms-field">
                  {say("会议链接", "Meeting link")}
                  <input
                    type="url"
                    value={link}
                    onChange={(e) => choose(() => setLink(e.target.value))}
                    placeholder="https://meet.google.com/…"
                  />
                </label>
              )}
              <button
                className="btn btn-primary"
                disabled={!target || (reply === "link" && !link.trim())}
                onClick={send}
              >
                {say("发送", "Send")}
              </button>
            </fieldset>
          )}
        </>
      )}
      {dialogs}
    </div>
  );
}
