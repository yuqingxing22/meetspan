import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import GroupSpace, { GroupRoom } from "../components/GroupSpace";
import Dialog from "../components/Dialog";
import Icon from "../components/Icon";
import Toggle from "../components/Toggle";
import { QRCodeSVG } from "qrcode.react";
import { Gate, Identity } from "../components/PersonalSettings";
import { useSocial, say, reason } from "../lib/social";
import { getLang, uses24h } from "../lib/i18n";
import { copyText, useToast } from "../lib/useToast";
import { canShare, isNative, shareLink, SITE_URL, tick } from "../lib/native";
import { ask } from "../lib/ask";
import { nativeUI } from "../lib/nativeUI";
import type { Command, Contact, Person } from "../lib/socialTypes";

export default function Contacts() {
  const [params] = useSearchParams();
  const { data, uid } = useSocial();
  const friends = params.get("tab") === "friends" || params.has("code") || params.has("requests");
  const count = data?.requests.filter((r) => r.incoming).length || 0;
  const [adding, setAdding] = useState(false);
  const room = friends ? undefined : data?.groups?.find((g) => g.id === params.get("group") && g.status === "active");
  if (room && nativeUI.Room) return <GroupRoom key={uid + room.id} id={room.id} name={room.name} />;
  if (room)
    return (
      <Gate title={room.name} back={{ to: "/contacts", label: say("小组", "Groups") }}>
        <GroupRoom key={uid + room.id} id={room.id} name={room.name} />
      </Gate>
    );
  const requests = (
    <Link
      className={isNative ? "bar-btn request-icon" : "btn request-icon"}
      to="/contacts?tab=friends&requests=1"
      title={say("好友申请", "Friend requests")}
      aria-label={say("好友申请", "Friend requests") + (count ? " · " + count : "")}
    >
      <Icon name="userCheck" size={isNative ? 22 : 20} />
      {count > 0 && <b className="group-count">{count}</b>}
    </Link>
  );
  return (
    <Gate
      title={say("一起", "Together")}
      actions={isNative && <>
        {requests}
        <button
          type="button"
          className="bar-btn bar-add"
          aria-label={friends ? say("添加好友", "Add friend") : say("建立小组", "New group")}
          onClick={() => { tick(); setAdding(true); }}
        >
          <Icon name="plus" size={22} />
        </button>
      </>}
    >
      <nav className="ms-between together-nav" aria-label={say("一起", "Together")}>
        <div className="ms-switch">
          <Link aria-current={!friends ? "page" : undefined} to="/contacts" replace={isNative}>
            {say("小组", "Groups")}
          </Link>
          <Link aria-current={friends ? "page" : undefined} to="/contacts?tab=friends" replace={isNative}>
            {say("好友", "Friends")}
          </Link>
          {nativeUI.Thumb && <nativeUI.Thumb />}
        </div>
        {!isNative && requests}
      </nav>
      {friends ? <Directory key={uid} adding={adding} setAdding={setAdding} /> : <GroupSpace key={uid} adding={adding} setAdding={setAdding} />}
    </Gate>
  );
}
function Directory({ adding, setAdding }: { adding: boolean; setAdding: (v: boolean) => void }) {
  const { run, data, refresh } = useSocial(),
    { node, show } = useToast();
  const People = nativeUI.People;
  const [params, setParams] = useSearchParams();
  const incomingCode = params.get("code") || "";
  const [code, setCode] = useState(incomingCode);
  const [sheet, setSheet] = useState<"add" | { friend: string } | { request: string } | undefined>(
    incomingCode ? "add" : undefined,
  );
  useEffect(() => {
    if (!adding) return;
    setSheet("add");
    setAdding(false);
  }, [adding, setAdding]);
  // Other screens lead straight to adding someone.
  const invited = params.has("add");
  useEffect(() => {
    if (invited) setSheet("add");
  }, [invited]);
  // Toasts sit under an open sheet, so messages for it appear inside it.
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false),
    [peer, setPeer] = useState<Person>();
  const [group, setGroup] = useState("");
  const own = data!.code,
    contacts = data!.contacts;
  const url = SITE_URL + "#/contacts?code=" + own?.code;
  const groups = Array.from(new Set(contacts.map((c) => c.groupName).filter(Boolean)));
  const friend = typeof sheet === "object" && "friend" in sheet ? contacts.find((c) => c.id === sheet.friend) : undefined;
  const applicant =
    typeof sheet === "object" && "request" in sheet ? data!.requests.find((p) => p.id === sheet.request) : undefined;
  useEffect(() => {
    if (!own) return;
    const timer = setTimeout(() => void refresh(), Math.max(0, own.expires - Date.now() + 100));
    return () => clearTimeout(timer);
  }, [own, refresh]);
  async function act(c: Command) {
    if (busy) return false;
    setBusy(true);
    setNote("");
    try {
      const r = await run(c);
      if (c.op === "lookup") setPeer(r.peer);
      return true;
    } catch (e) {
      if (sheet || params.has("requests") || c.op === "lookup") setNote(reason(e));
      else show(reason(e));
      return false;
    } finally {
      setBusy(false);
    }
  }
  // The app looks a code up while it is still being typed in, so the field stays as it is.
  const [looking, setLooking] = useState("");
  const typed = useRef("");
  typed.current = code;
  async function lookup(next: string) {
    setLooking(next);
    setNote("");
    try {
      const { peer } = await run({ op: "lookup", code: next });
      if (typed.current === next) setPeer(peer);
    } catch (e) {
      if (typed.current === next) setNote(reason(e));
    } finally {
      setLooking((c) => (c === next ? "" : c));
    }
  }
  const looked = useRef("");
  useEffect(() => {
    if (!incomingCode) return;
    setCode(incomingCode);
    setPeer(undefined);
    setSheet("add");
    // Opening an invitation link already says whose code to look up.
    if (/^[A-Z2-9]{10}$/.test(incomingCode) && looked.current !== incomingCode) {
      looked.current = incomingCode;
      void act({ op: "lookup", code: incomingCode });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incomingCode]);
  function close() {
    setSheet(undefined);
    setNote("");
    setPeer(undefined);
    setCode("");
    if (incomingCode || invited) setParams({ tab: "friends" }, { replace: true });
  }
  async function finish(c: Command, message: string) {
    if (!(await act(c))) return;
    close();
    if (params.has("requests")) setNote(message);
    else show(message);
  }
  async function report(p: Person) {
    if ((await ask({ title: say("举报这个账号？", "Report this account?"), body: say("我们会人工审核。", "We’ll review it."), yes: say("举报", "Report") })) && (await act({ op: "report", peer: p.id })))
      setNote(say("举报已提交", "Report submitted"));
  }
  async function block(p: Person) {
    if (await ask({
      title: say("屏蔽这个人？", "Block this person?"),
      body: say(
        "屏蔽后将移除好友和双方互发的邀请，并退出共同小组。你创建的小组会移除对方。",
        "This removes the friendship and invitations between you, and you leave shared groups. They will be removed from groups you own.",
      ),
      yes: say("屏蔽", "Block"),
      danger: true,
    }))
      void finish({ op: "block", peer: p.id }, say("已屏蔽", "Blocked"));
  }
  async function unfriend(p: Person) {
    if (await ask({
      title: say("移除好友？", "Remove friend?"),
      body: say("已有的投票邀请仍然有效。", "Existing invitations stay valid."),
      yes: say("移除", "Remove"),
      danger: true,
    }))
      void finish({ op: "remove", peer: p.id }, say("已移除好友", "Friend removed"));
  }
  const closeRequests = () => {
    setNote("");
    setParams({ tab: "friends" });
  };
  const share = useCallback(() => void shareLink({
    title: "MeetSpan",
    text: isNative ? say("在几时见加我为好友，一起约时间。邀请码 ", "Add me on MeetSpan so we can find a time. My code: ") + own?.code : own!.code,
    url,
  }), [own, url]);
  const copyCode = async () =>
    setNote(
      (await copyText(own!.code))
        ? say("邀请码已复制", "Code copied")
        : say("请长按邀请码复制", "Touch and hold the code to copy"),
    );
  function safety(p: Person) {
    return (
      <>
        <button type="button" onClick={() => void report(p)}>
          <Icon name="flag" size={19} />
          {say("举报", "Report")}
        </button>
        <button type="button" data-danger onClick={() => void block(p)}>
          <Icon name="ban" size={19} />
          {say("屏蔽", "Block")}
        </button>
      </>
    );
  }
  const message = note && (
    <p className="notice" role="status">
      {note}
    </p>
  );
  return (
    <fieldset className="ms-stack ms-body" disabled={busy}>
      {People ? <>
        {params.has("requests") && !applicant && (
          <People.Requests
            requests={data!.requests} busy={busy} note={note} onClose={closeRequests}
            accept={async (p) => {
              if (await act({ op: "accept", peer: p.id })) setNote(say("已和 " + p.name + " 成为好友", "You and " + p.name + " are now friends"));
            }}
            reject={(p) => void act({ op: "reject", peer: p.id })}
            more={(p) => { setNote(""); setSheet({ request: p.id }); }}
            invite={() => { setNote(""); setParams({ tab: "friends", add: "1" }, { replace: true }); }}
          />
        )}
        {applicant && <People.Stranger person={applicant} busy={busy} note={note} onClose={close} report={() => void report(applicant)} block={() => void block(applicant)} />}
        {friend && (
          <People.Friend
            key={friend.id} person={friend} labels={groups} busy={busy} note={note} onClose={close} failed={show}
            save={(labels) => run({ op: "label", peer: friend.id, ...labels }).then(() => "", reason)}
            remove={() => void unfriend(friend)} report={() => void report(friend)} block={() => void block(friend)}
          />
        )}
        {sheet === "add" && !params.has("requests") && (
          <People.AddFriend
            own={own} url={url} start={incomingCode ? "theirs" : "mine"} busy={busy} note={note} onClose={close}
            code={code} setCode={(next) => { setCode(next); setPeer(undefined); setNote(""); }}
            lookup={(next) => void lookup(next)} looking={!!looking} peer={peer}
            request={() => void finish({ op: "request", code }, say("已发送申请，等待对方确认", "Request sent"))}
            issue={() => act({ op: "issue" })} expire={() => void act({ op: "expire" })} copy={() => void copyCode()} share={share}
          />
        )}
      </> : <>
        {params.has("requests") && !applicant && (
          <Dialog
            title={say("好友申请", "Friend requests")}
            busy={busy}
            onClose={closeRequests}
          >
            <div className="ms-stack">
              {message}
              {!data!.requests.length && (
                <div className="ms-quiet">
                  <span className="ms-symbol"><Icon name="userCheck" size={26} /></span>
                  <p>{say("暂无新申请", "No requests yet")}</p>
                  <small>
                    {say("对方用你的邀请码申请后，会出现在这里。", "Requests made with your code appear here.")}
                  </small>
                </div>
              )}
              {data!.requests.map((p) => (
                <div key={p.id} className="ms-person">
                  <Identity
                    person={p}
                    sub={p.incoming ? say("申请添加你", "Wants to connect") : say("等待对方确认", "Waiting for approval")}
                  />
                  <span className="ms-trailing">
                  {!!p.incoming && (
                    <button
                      aria-label={say("接受申请：", "Accept request: ") + p.name}
                      title={say("接受申请", "Accept request")}
                      className="btn btn-primary icon-only"
                      onClick={() => void act({ op: "accept", peer: p.id })}
                    >
                      <Icon name="check" size={18} />
                    </button>
                  )}
                  <button
                    aria-label={
                      (p.incoming ? say("忽略申请：", "Decline request: ") : say("撤回申请：", "Withdraw request: ")) + p.name
                    }
                    title={p.incoming ? say("忽略申请", "Decline request") : say("撤回申请", "Withdraw request")}
                    className="btn icon-only"
                    onClick={() => void act({ op: "reject", peer: p.id })}
                  >
                    <Icon name="x" size={18} />
                  </button>
                  <button
                    aria-label={say("更多操作：", "More options: ") + p.name}
                    className="btn btn-ghost icon-only"
                    onClick={() => setSheet({ request: p.id })}
                  >
                    <Icon name="more" size={20} />
                  </button>
                  </span>
                </div>
              ))}
            </div>
          </Dialog>
        )}
        {applicant && (
          <Dialog title={applicant.name} busy={busy} onClose={close}>
            <div className="ms-stack">
              {message}
              <div className="ms-menu">{safety(applicant)}</div>
            </div>
          </Dialog>
        )}
        {friend && (
          <Dialog title={friend.alias || friend.name} busy={busy} onClose={close}>
            <div className="ms-stack">
              {message}
              <Labels
                key={JSON.stringify(friend)}
                person={friend}
                save={(c) => void finish(c, say("已保存", "Saved"))}
              />
              <div className="ms-menu">
                <button type="button" onClick={() => void unfriend(friend)}>
                  <Icon name="userMinus" size={19} />
                  {say("移除好友", "Remove friend")}
                </button>
                {safety(friend)}
              </div>
            </div>
          </Dialog>
        )}
        {sheet === "add" && !params.has("requests") && (
          <Dialog title={say("添加好友", "Add friend")} busy={busy} onClose={close}>
            <div className="ms-stack">
              <section className="ms-section">
                <h3>{say("输入对方的邀请码", "Enter their code")}</h3>
                <div className="ms-code">
                  <input
                    type="text"
                    value={code}
                    aria-label={say("对方的邀请码", "Their invitation code")}
                    maxLength={14}
                    placeholder={say("10 位邀请码", "10-character code")}
                    autoCorrect="off"
                    autoCapitalize="characters"
                    onChange={(e) => {
                      setCode(e.target.value.toUpperCase().replace(/[\s-]/g, ""));
                      setPeer(undefined);
                      setNote("");
                    }}
                  />
                  <button
                    className={peer ? "btn" : "btn btn-primary"}
                    disabled={code.length !== 10}
                    onClick={() => void act({ op: "lookup", code })}
                  >
                    {say("查看", "Look up")}
                  </button>
                </div>
                {message}
                {peer && (
                  <div className="ms-person">
                    <Identity person={peer} />
                    <button
                      className="btn btn-primary"
                      onClick={() =>
                        void finish({ op: "request", code }, say("已发送申请，等待对方确认", "Request sent"))
                      }
                    >
                      {say("发送申请", "Send request")}
                    </button>
                  </div>
                )}
              </section>
              <section className="ms-section">
                <h3>{say("我的邀请码", "My code")}</h3>
                {!own ? (
                  <button className="btn" onClick={() => void act({ op: "issue" })}>
                    <Icon name="qr" size={18} />
                    {say("生成我的邀请码", "Create my code")}
                  </button>
                ) : (
                  <div className="ms-stack ms-qr">
                    <QRCodeSVG size={148} value={url} marginSize={3} title={say("扫描邀请码", "Scan invitation")} />
                    <strong>{own.code.slice(0, 5) + " " + own.code.slice(5)}</strong>
                    <small>
                      {say("有效至 ", "Expires ")}
                      {new Date(own.expires).toLocaleString(getLang() === "zh" ? "zh-CN" : "en", {
                        dateStyle: "medium",
                        timeStyle: "short",
                        hour12: !uses24h(),
                      })}
                    </small>
                    <div className="ms-actions">
                      {canShare && (
                        <button
                          className="btn btn-sm btn-primary"
                          onClick={share}
                        >
                          <Icon name="share" />
                          {say("分享", "Share")}
                        </button>
                      )}
                      <button
                        className="btn btn-sm"
                        onClick={() => void copyCode()}
                      >
                        <Icon name="copy" />
                        {say("复制", "Copy")}
                      </button>
                      <button className="btn btn-sm" onClick={() => void act({ op: "expire" })}>
                        {say("撤销", "Revoke")}
                      </button>
                    </div>
                  </div>
                )}
                <p className="ms-hint">
                  {say(
                    "邀请码 24 小时内有效，限用一次。双方确认后才能互发投票邀请。",
                    "Codes expire in 24 hours and work once. Both people must agree before sharing polls.",
                  )}
                </p>
              </section>
            </div>
          </Dialog>
        )}
      </>}
      {!isNative && <div className="ms-between">
        <h2>
          {say("我的好友", "My friends")}
          {contacts.length > 0 && " · " + contacts.length}
        </h2>
        <button className="btn btn-primary" onClick={() => setSheet("add")}>
          <Icon name="userPlus" size={18} />
          {say("添加好友", "Add friend")}
        </button>
      </div>}
      {isNative && groups.length > 0 && (
        <div className="flow-chips" role="group" aria-label={say("分组", "Label")}>
          {["", ...groups].map((g) => (
            <button type="button" key={g} aria-pressed={(groups.includes(group) ? group : "") === g} onClick={() => { tick(); setGroup(g); }}>
              {g || say("全部", "All")}
            </button>
          ))}
        </div>
      )}
      {!isNative && groups.length > 0 && (
        <select aria-label={say("分组", "Label")} value={group} onChange={(e) => setGroup(e.target.value)}>
          <option value="">{say("所有分组", "All labels")}</option>
          {groups.map((g) => (
            <option key={g}>{g}</option>
          ))}
        </select>
      )}
      {!contacts.length && People ? (
        <People.Blank
          kind="friends"
          title={say("先添加一位好友", "Add your first friend")}
          text={say("把邀请发给认识的人。成为好友后，不用发链接就能直接约时间。", "Invite someone you know. Once you’re friends, you can plan without sending links.")}
        >
          <button className="btn btn-primary" onClick={() => setSheet("add")}>{say("添加好友", "Add friend")}</button>
        </People.Blank>
      ) : !contacts.length ? (
        <section className="card ms-empty">
          <span className="ms-symbol"><Icon name="userPlus" size={28} /></span>
          <h2>{say("先添加一位好友", "Add your first friend")}</h2>
          <p>
            {say(
              "把邀请码发给认识的人。收到申请后，点右上角的图标确认。",
              "Share a code with someone you know, then approve their request from the icon above.",
            )}
          </p>
        </section>
      ) : (
        <div className="card ms-list">
          {contacts
            .filter((c) => !groups.includes(group) || c.groupName === group)
            .map((c) => (
              <div key={c.id} className="ms-item ms-person">
                {isNative && (
                  <button
                    type="button"
                    className="row-cover"
                    aria-label={say("管理好友：", "Manage friend: ") + (c.alias || c.name)}
                    onClick={() => setSheet({ friend: c.id })}
                  />
                )}
                <Identity
                  person={{ ...c, name: (c.favorite ? "★ " : "") + (c.alias || c.name) }}
                  sub={[
                    c.alias ? c.name : "",
                    c.groupName,
                    c.zone &&
                      (isNative ? say("当地 ", "Local time ") : "") + new Date().toLocaleTimeString(getLang() === "zh" ? "zh-CN" : "en", {
                        hour12: !uses24h(),
                        timeZone: c.zone,
                        hour: "2-digit",
                        minute: "2-digit",
                      }),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                />
                <span className="ms-trailing">
                <Link className="btn btn-sm" to={"/new?to=" + encodeURIComponent(c.id)}>
                  {say("约时间", "Invite")}
                </Link>
                {!isNative && <button
                  className="btn btn-ghost icon-only"
                  aria-label={say("管理好友：", "Manage friend: ") + (c.alias || c.name)}
                  onClick={() => setSheet({ friend: c.id })}
                >
                  <Icon name="more" size={20} />
                </button>}
                </span>
              </div>
            ))}
        </div>
      )}
      {data!.blocked.length > 0 && (
        <section className="ms-section">
          <h3>{say("已屏蔽", "Blocked")}</h3>
          <div className="card ms-list">
            {data!.blocked.map((p) => (
              <div key={p.id} className="ms-item ms-person">
                <Identity person={p} />
                <button className="btn btn-sm" onClick={() => void act({ op: "unblock", peer: p.id })}>
                  {say("解除屏蔽", "Unblock")}
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
      {!isNative && <div className="card ms-list">
        <Link className="ms-item" to="/support">
          <span className="ms-glyph"><Icon name="help" size={20} /></span>
          <span className="ms-item-text">{say("联系支持团队", "Contact support")}</span>
          <Icon name="chevronRight" />
        </Link>
      </div>}
      {node}
    </fieldset>
  );
}
function Labels({ person, save }: { person: Contact; save: (c: Command) => void }) {
  const [alias, setAlias] = useState(person.alias),
    [groupName, setGroup] = useState(person.groupName),
    [favorite, setFavorite] = useState(!!person.favorite);
  return (
    <div className="ms-stack">
      <label className="ms-field">
        {say("备注名（仅自己可见）", "Nickname (only you see it)")}
        <input type="text" maxLength={32} value={alias} placeholder={person.name} onChange={(e) => setAlias(e.target.value)} />
      </label>
      <label className="ms-field">
        {say("分组（仅自己可见）", "Label (only you see it)")}
        <input
          type="text"
          maxLength={24}
          value={groupName}
          placeholder={say("例如：同学", "e.g. Classmates")}
          onChange={(e) => setGroup(e.target.value)}
        />
      </label>
      <Toggle
        label={say("常约好友", "Favorite")}
        hint={say("排在好友列表前面", "Listed first")}
        checked={favorite}
        onChange={setFavorite}
      />
      <button
        className={isNative ? "btn" : "btn btn-primary"}
        onClick={() => save({ op: "label", peer: person.id, alias, groupName, favorite })}
      >
        {say("保存", "Save")}
      </button>
    </div>
  );
}
