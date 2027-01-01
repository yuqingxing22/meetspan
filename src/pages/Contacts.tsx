import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import GroupSpace from "../components/GroupSpace";
import Dialog from "../components/Dialog";
import Icon from "../components/Icon";
import { QRCodeSVG } from "qrcode.react";
import { Gate, Identity } from "../components/PersonalSettings";
import { useSocial, say, reason } from "../lib/social";
import { getLang, uses24h } from "../lib/i18n";
import { copyText, useToast } from "../lib/useToast";
import { canShare, shareLink, SITE_URL } from "../lib/native";
import type { Command, Contact, Person } from "../lib/socialTypes";

export default function Contacts() {
  const [params] = useSearchParams();
  const { data, uid } = useSocial();
  const friends = params.get("tab") === "friends" || params.has("code") || params.has("requests");
  const count = data?.requests.filter(r => r.incoming).length || 0;
  return <Gate title={say("一起", "Together")}>
    <nav className="ms-between together-nav" aria-label={say("一起", "Together")}>
      <div className="ms-switch"><Link aria-current={!friends ? "page" : undefined} to="/contacts">{say("小组", "Groups")}</Link><Link aria-current={friends ? "page" : undefined} to="/contacts?tab=friends">{say("好友", "Friends")}</Link></div>
      <Link className="btn request-icon" to="/contacts?tab=friends&requests=1" aria-label={say("好友申请", "Friend requests") + (count ? " · " + count : "")}><Icon name="users" /><Icon name="plus" size={13} />{count > 0 && <b className="group-count">{count}</b>}</Link>
    </nav>
    {friends ? <Directory key={uid} /> : <GroupSpace key={uid} />}
  </Gate>;
}
function Directory() {
  const { run, data, refresh } = useSocial(),
    { node, show } = useToast();
  const [params, setParams] = useSearchParams();
  const [code, setCode] = useState(params.get("code") || "");
  const incomingCode = params.get("code") || "";
  const [inviteOpen, setInviteOpen] = useState(!!incomingCode);
  const inviteForm = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (incomingCode) {
      setCode(incomingCode);
      setPeer(undefined);
      setInviteOpen(true);
      inviteForm.current?.scrollIntoView({ block: "start" });
    }
  }, [incomingCode]);
  const [busy, setBusy] = useState(false),
    [peer, setPeer] = useState<Person>();
  const [group, setGroup] = useState("");
  const own = data!.code,
    contacts = data!.contacts;
  const url = SITE_URL + "#/contacts?code=" + own?.code;
  const groups = Array.from(new Set(contacts.map((c) => c.groupName).filter(Boolean)));
  useEffect(() => {
    if (!own) return;
    const timer = setTimeout(() => void refresh(), Math.max(0, own.expires - Date.now() + 100));
    return () => clearTimeout(timer);
  }, [own, refresh]);
  async function act(c: Command, message = "") {
    if (busy) return;
    setBusy(true);
    try {
      const r = await run(c);
      if (c.op === "lookup") setPeer(r.peer);
      if (c.op === "request") {
        setPeer(undefined);
        setCode("");
        setParams({ tab: "friends" }, { replace: true });
        setInviteOpen(false);
      }
      if (message) show(message);
    } catch (e) {
      show(reason(e));
    } finally {
      setBusy(false);
    }
  }
  function safety(p: Person) {
    return (
      <>
        <button
          className="btn btn-sm"
          onClick={() => {
            if (window.confirm(say("将此账号提交人工审核？", "Report this account for review?")))
              void act({ op: "report", peer: p.id }, say("举报已提交", "Report submitted"));
          }}
        >
          {say("举报", "Report")}
        </button>
        <button
          className="btn btn-sm btn-danger-ghost"
          onClick={() => {
            if (
              window.confirm(
                say(
                  "屏蔽后将移除好友和双方互发的邀请，并退出共同小组。你创建的小组会移除对方。",
                  "Block this person, revoke mutual invitations and leave shared groups? They will be removed from groups you own.",
                ),
              )
            )
              void act({ op: "block", peer: p.id });
          }}
        >
          {say("屏蔽", "Block")}
        </button>
      </>
    );
  }
  return (
    <fieldset className="ms-stack ms-body" disabled={busy}>
      {params.has("requests") && (
        <Dialog title={say("好友申请", "Friend requests")} busy={busy} onClose={() => setParams({ tab: "friends" })}>
          {!data!.requests.length && <p>{say("暂无新申请", "No requests yet")}</p>}
          {data!.requests.map((p) => (
            <div key={p.id} className="ms-row ms-stack">
              <Identity
                person={p}
                sub={
                  p.incoming ? say("申请添加你", "Wants to connect") : say("等待对方确认", "Waiting for approval")
                }
              />
              <div className="ms-actions">
                {!!p.incoming && (
                  <button
                    aria-label={say("接受申请", "Accept request")} title={say("接受申请", "Accept request")} className="btn btn-sm btn-primary"
                    onClick={() => void act({ op: "accept", peer: p.id })}
                  >
                    <Icon name="check" />
                  </button>
                )}
                <button aria-label={p.incoming ? say("忽略申请", "Decline request") : say("撤回申请", "Withdraw request")} className="btn btn-sm" onClick={() => void act({ op: "reject", peer: p.id })}>
                  <Icon name="x" />
                </button>
                <details className="ms-safety">
                  <summary>{say("更多操作", "More options")}</summary>
                  <div className="ms-actions">{safety(p)}</div>
                </details>
              </div>
            </div>
          ))}
        </Dialog>
      )}
      <section className="card ms-stack">
        <div className="ms-between">
          <h2>
            {say("我的好友", "My friends")} · {contacts.length}
          </h2>
          <button className="btn btn-sm" onClick={() => {
            setInviteOpen(true);
            requestAnimationFrame(() => {
              inviteForm.current?.querySelector("summary")?.focus({ preventScroll: true });
              inviteForm.current?.scrollIntoView({ block: "start" });
            });
          }}>{say("添加好友", "Add friend")}</button>
        </div>
        {groups.length > 0 && (
            <select aria-label={say("分组", "Group")} value={group} onChange={(e) => setGroup(e.target.value)}>
              <option value="">{say("所有分组", "All groups")}</option>
              {groups.map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
        )}
        {!contacts.length && (
          <p className="ms-hint">
            {say(
              "把邀请码发给认识的人。收到申请后，在这里确认。",
              "Share a code with someone you know. Approve their request here.",
            )}
          </p>
        )}
        {contacts
          .filter((c) => !groups.includes(group) || c.groupName === group)
          .map((c) => (
            <div key={c.id} className="ms-row ms-stack">
              <div className="ms-between">
                <Identity
                  person={{ ...c, name: (c.favorite ? "★ " : "") + (c.alias || c.name) }}
                  sub={[
                    c.alias ? c.name : "",
                    c.groupName,
                    c.zone &&
                      new Date().toLocaleTimeString(getLang()==="zh"?"zh-CN":"en", {
                        hour12: !uses24h(),
                        timeZone: c.zone,
                        hour: "2-digit",
                        minute: "2-digit",
                      }),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                />
                <Link className="btn btn-sm btn-primary" to={"/new?to=" + encodeURIComponent(c.id)}>
                  {say("约时间", "Invite")}
                </Link>
              </div>
              <details>
                <summary>{say("管理好友", "Manage friend")}</summary>
                <Labels key={JSON.stringify(c)} person={c} act={act} />
                <div className="ms-actions">
                  <button
                    className="btn btn-sm"
                    onClick={() => {
                      if (
                        window.confirm(
                          say(
                            "移除好友？已有的排期邀请仍然有效。",
                            "Remove contact? Existing invitations stay valid.",
                          ),
                        )
                      )
                        void act({ op: "remove", peer: c.id });
                    }}
                  >
                    {say("移除", "Remove")}
                  </button>
                  {safety(c)}
                </div>
              </details>
            </div>
          ))}
      </section>
      <details ref={inviteForm} className="card ms-invite" open={inviteOpen} onToggle={e => setInviteOpen(e.currentTarget.open)}>
        <summary>{say("通过邀请码添加好友", "Add a contact by code")}</summary>
        <div className="ms-stack">
          <div className="ms-code">
            <input
              value={code}
              aria-label={say("邀请码", "Invitation code")}
              maxLength={14}
              placeholder={say("输入 10 位邀请码", "10-character code")}
              autoCorrect="off"
              autoCapitalize="characters"
              onChange={(e) => {
                setCode(e.target.value.toUpperCase().replace(/[\s-]/g, ""));
                setPeer(undefined);
              }}
            />
            <button
              className="btn btn-primary"
              disabled={code.length !== 10}
              onClick={() => void act({ op: "lookup", code })}
            >
              {say("查看", "Look up")}
            </button>
          </div>
          {peer && (
            <div className="ms-between">
              <Identity person={peer} />
              <button
                className="btn"
                onClick={() => void act({ op: "request", code }, say("已发送申请，等待对方确认", "Request sent"))}
              >
                {say("发送申请", "Send request")}
              </button>
            </div>
          )}
          <p className="ms-hint">
            {say(
              "邀请码 24 小时内有效，限用一次。双方确认后才能互发排期。",
              "Codes expire in 24 hours and work once. Both people must agree before sharing polls.",
            )}
          </p>
          {!own ? (
            <button className="btn" onClick={() => void act({ op: "issue" })}>
              {say("生成我的邀请码", "Create my code")}
            </button>
          ) : (
            <div className="ms-stack ms-qr">
              <QRCodeSVG size={148} value={url} marginSize={3} title={say("扫描邀请码", "Scan invitation")} />
              <strong>{own.code.slice(0, 5) + " " + own.code.slice(5)}</strong>
              <small>
                {say("有效至 ", "Expires ")}
                {new Date(own.expires).toLocaleString(getLang()==="zh"?"zh-CN":"en", {hour12:!uses24h()})}
              </small>
              <div className="ms-actions">
                <button
                  className="btn btn-sm"
                  onClick={async () =>
                    show(
                      (await copyText(own.code))
                        ? say("已复制", "Copied")
                        : say("请长按复制", "Touch and hold to copy"),
                    )
                  }
                >
                  {say("复制", "Copy")}
                </button>
                {canShare && (
                  <button
                    className="btn btn-sm"
                    onClick={() => void shareLink({ title: "MeetSpan", text: own.code, url })}
                  >
                    {say("分享", "Share")}
                  </button>
                )}
                <button className="btn btn-sm" onClick={() => void act({ op: "expire" })}>
                  {say("撤销", "Revoke")}
                </button>
              </div>
            </div>
          )}
        </div>
      </details>
      {data!.blocked.length > 0 && (
        <section className="card ms-stack">
          <h2>{say("已屏蔽", "Blocked")}</h2>
          {data!.blocked.map((p) => (
            <div key={p.id} className="ms-between">
              <Identity person={p} />
              <button className="btn btn-sm" onClick={() => void act({ op: "unblock", peer: p.id })}>
                {say("解除屏蔽", "Unblock")}
              </button>
            </div>
          ))}
        </section>
      )}
      <Link to="/support">{say("联系支持团队", "Contact support")}</Link>
      {node}
    </fieldset>
  );
}
function Labels({ person, act }: { person: Contact; act: (c: Command, msg: string) => Promise<void> }) {
  const [alias, setAlias] = useState(person.alias),
    [groupName, setGroup] = useState(person.groupName),
    [favorite, setFavorite] = useState(!!person.favorite);
  return (
    <div className="ms-stack ms-labels">
      <label className="ms-field">
        {say("备注名 · 仅自己可见", "Private nickname")}
        <input maxLength={32} value={alias} onChange={(e) => setAlias(e.target.value)} />
      </label>
      <label className="ms-field">
        {say("分组", "Group")}
        <input maxLength={24} value={groupName} onChange={(e) => setGroup(e.target.value)} />
      </label>
      <label className="ms-check">
        <input type="checkbox" checked={favorite} onChange={(e) => setFavorite(e.target.checked)} />
        {say("常约好友", "Favorite")}
      </label>
      <button
        className="btn"
        onClick={() =>
          void act({ op: "label", peer: person.id, alias, groupName, favorite }, say("已保存", "Saved"))
        }
      >
        {say("保存", "Save")}
      </button>
    </div>
  );
}
