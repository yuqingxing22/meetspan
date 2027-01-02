import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import { DateTime } from "luxon";
import { Avatar } from "../components/Avatar";
import Dialog from "../components/Dialog";
import Icon from "../components/Icon";
import Toggle from "../components/Toggle";
import { avatarColor, initial } from "../lib/avatar";
import { success, tick } from "../lib/native";
import { detectTz, tzInfo } from "../lib/slots";
import { getPrefs } from "../lib/prefs";
import { say } from "../lib/social";
import type { Contact, GroupDetail, Overview, Person } from "../lib/socialTypes";
import { Group, RowButton, Segments } from "./kit";
import { Scene } from "./Sky";
import { useAirDrop } from "./tapPhone";

/** What every sheet here needs. Messages appear inside it: a toast would sit underneath. */
interface SheetProps {
  busy: boolean;
  note?: ReactNode;
  onClose: () => void;
}

export const ADD_FRIEND = "/contacts?tab=friends&add=1";

const Note = ({ children }: { children?: ReactNode }) => <div className="sheet-note" role="status">{children}</div>;

/** "Los Angeles · 2:32 PM there · 3 h behind you", for friends who share their time zone. */
export function whereabouts(zone: string, now = Date.now()): string {
  if (!zone) return "";
  const there = DateTime.fromMillis(now, { zone }), here = DateTime.fromMillis(now, { zone: getPrefs().tz || detectTz() });
  if (!there.isValid) return "";
  const gap = (there.offset - here.offset) / 60;
  const hours = Math.abs(gap);
  return [
    tzInfo(zone, there).city,
    say("当地 ", "") + there.toFormat("h:mm a") + say("", " there"),
    gap && say((gap > 0 ? "比你早 " : "比你晚 ") + hours + " 小时", hours + " h " + (gap > 0 ? "ahead of you" : "behind you")),
  ].filter(Boolean).join(" · ");
}

/** Who the sheet is about, large enough to recognize at once. The sheet's title says the name too. */
function Head({ id, name, sub }: { id: string; name: string; sub?: ReactNode }) {
  return (
    <header className="face-head">
      <span className="face" aria-hidden="true" style={{ backgroundColor: avatarColor(id) }}>{initial(name)}</span>
      <strong aria-hidden="true">{name}</strong>
      {sub && <p>{sub}</p>}
    </header>
  );
}

function PersonLine({ person, sub, children }: { person: Pick<Person, "id" | "name">; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="ios-line person-line">
      <Avatar person={person} />
      <span className="ios-line-label">{person.name}{sub && <small>{sub}</small>}</span>
      {children}
    </div>
  );
}

/** Report and block, the same wherever a person can be opened. */
function Safety({ report, block }: { report: () => void; block: () => void }) {
  return <>
    <RowButton icon="flag" chevron={false} label={say("举报", "Report")} onClick={report} />
    <RowButton icon="ban" chevron={false} danger label={say("屏蔽", "Block")} onClick={block} />
  </>;
}

type Labels = Pick<Contact, "alias" | "groupName"> & { favorite: boolean };

/** One friend. What is typed is kept as soon as the field is left. */
export function Friend({ person: p, labels, save, failed, remove, report, block, busy, note, onClose }: SheetProps & {
  person: Contact;
  /** Labels already in use, offered as one tap. */
  labels: string[];
  /** Resolves to what went wrong, or "". */
  save: (labels: Labels) => Promise<string>;
  /** Says what went wrong once the sheet is gone. */
  failed: (problem: string) => void;
  remove: () => void;
  report: () => void;
  block: () => void;
}) {
  const [alias, setAlias] = useState(p.alias), [groupName, setGroup] = useState(p.groupName), [favorite, setFavorite] = useState(!!p.favorite);
  const [state, setState] = useState<{ saved?: boolean; problem?: string }>({});
  const latest = useRef({ alias, groupName, favorite, save, failed });
  latest.current = { alias, groupName, favorite, save, failed };
  const kept = useRef(JSON.stringify([p.alias, p.groupName, !!p.favorite]));
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const open = useRef(true);
  // Every save sends all three, so they go one after another.
  function keep(change: Partial<Labels> = {}) {
    const next = { alias: latest.current.alias.trim(), groupName: latest.current.groupName.trim(), favorite: latest.current.favorite, ...change };
    const key = JSON.stringify([next.alias, next.groupName, next.favorite]);
    if (key === kept.current) return;
    const before = kept.current;
    kept.current = key;
    if (open.current) setState({});
    queue.current = queue.current.then(async () => {
      const problem = await latest.current.save(next);
      if (problem && kept.current === key) kept.current = before;
      if (!open.current) return problem && latest.current.failed(problem);
      if (problem && "favorite" in change) setFavorite(!change.favorite);
      setState(problem ? { problem } : { saved: true });
    });
  }
  const leaving = useRef(keep);
  leaving.current = keep;
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
      leaving.current();
    };
  }, []);
  // Saving first keeps a name that was being typed when this was tapped.
  const after = (go: () => void) => () => { keep(); go(); };
  const done = (e: { key: string; currentTarget: HTMLInputElement }) => void (e.key === "Enter" && e.currentTarget.blur());
  const name = alias.trim() || p.name;
  return (
    <Dialog title={name} className="face-sheet" busy={busy} onClose={onClose}>
      <Head id={p.id} name={name} sub={[alias.trim() && p.name, whereabouts(p.zone)].filter(Boolean).join(" · ")} />
      <Link className="btn btn-primary btn-block" to={"/new?to=" + encodeURIComponent(p.id)}>
        <Icon name="calendar" size={18} /> {say("约时间", "Find a time")}
      </Link>
      <Note>{note}</Note>
      <Group note={<span role="status">{state.problem
        ? <span className="error-text">{say("没有保存。", "Not saved. ") + state.problem}</span>
        : (state.saved ? say("已保存。", "Saved. ") : "") + say("只有你自己能看到。", "Only you see this.")}</span>}>
        <label className="ios-line field-line">
          <span className="ios-line-label">{say("备注名", "Nickname")}</span>
          <input type="text" maxLength={32} enterKeyHint="done" value={alias} placeholder={p.name}
            onChange={(e) => setAlias(e.target.value)} onBlur={() => keep()} onKeyDown={done} />
        </label>
        <Toggle label={say("常约好友", "Favorite")} hint={say("排在好友列表前面", "Listed first")} checked={favorite}
          onChange={(on) => { tick(); setFavorite(on); keep({ favorite: on }); }} />
        <label className="ios-line field-line">
          <span className="ios-line-label">{say("分组", "Label")}</span>
          <input type="text" maxLength={24} enterKeyHint="done" value={groupName} placeholder={say("例如：同学", "e.g. Classmates")}
            onChange={(e) => setGroup(e.target.value)} onBlur={() => keep()} onKeyDown={done} />
        </label>
        {labels.length > 0 && (
          <div className="flow-chips label-chips" role="group" aria-label={say("已有分组", "Labels in use")}>
            {labels.map((g) => (
              <button type="button" key={g} aria-pressed={g === groupName.trim()} onClick={() => {
                tick();
                const next = g === groupName.trim() ? "" : g;
                setGroup(next);
                keep({ groupName: next });
              }}>{g}</button>
            ))}
          </div>
        )}
      </Group>
      <Group>
        <RowButton icon="userMinus" chevron={false} label={say("移除好友", "Remove friend")} onClick={after(remove)} />
        <Safety report={after(report)} block={after(block)} />
      </Group>
    </Dialog>
  );
}

/** A code out of whatever was typed or pasted, including a whole invitation link. */
export function readCode(text: string): string {
  const link = /[?&]code=([a-z0-9]{10})\b/i.exec(text);
  return (link ? link[1] : text).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10);
}

/** Becoming friends: hand out a code, or use one. */
export function AddFriend({ own, url, start, code, setCode, lookup, looking, peer, request, issue, expire, copy, share, busy, note, onClose }: SheetProps & {
  own: Overview["code"];
  url: string;
  start: "mine" | "theirs";
  code: string;
  setCode: (code: string) => void;
  lookup: (code: string) => void;
  looking: boolean;
  peer?: Person;
  request: () => void;
  issue: () => Promise<boolean>;
  expire: () => void;
  copy: () => void;
  share: () => void;
}) {
  const [tab, setTab] = useState(start);
  useEffect(() => setTab(start), [start]);
  useAirDrop(own && tab === "mine" ? url : undefined, say("加我为好友", "Add me as a friend"));
  const field = useRef<HTMLInputElement>(null);
  const typing = useRef(false);
  const turn = (next: typeof start) => {
    setTab(next);
    // The keyboard only comes up while the tap is still being handled.
    typing.current = next === "theirs";
  };
  useLayoutEffect(() => {
    if (!typing.current) return;
    typing.current = false;
    field.current?.focus({ preventScroll: true });
  }, [tab]);
  // The code arrives with the next update, and only then can it be shared.
  const [sharing, setSharing] = useState(false);
  useEffect(() => {
    if (!sharing || !own) return;
    setSharing(false);
    share();
  }, [sharing, own, share]);
  const until = own && DateTime.fromMillis(own.expires, { zone: getPrefs().tz || detectTz() });
  return (
    <Dialog title={say("添加好友", "Add friend")} className="add-sheet" busy={busy} onClose={onClose}>
      <Segments label={say("添加方式", "How to add")} value={tab} onChange={turn} options={[
        { id: "mine", label: say("我的邀请码", "My code") },
        { id: "theirs", label: say("输入邀请码", "Enter a code") },
      ]} />
      {tab === "mine" ? (own ? <>
        <div className="code-card">
          <span><QRCodeSVG size={176} value={url} title={say("扫描邀请码", "Scan invitation")} /></span>
          <strong>{own.code.slice(0, 5) + " " + own.code.slice(5)}</strong>
          <small>{say(until!.toFormat("LLL d") + " " + until!.toFormat("h:mm a") + " 前有效，限用一次", "Until " + until!.toFormat("LLL d, h:mm a") + " · works once")}</small>
        </div>
        <button type="button" className="btn btn-primary btn-block" disabled={busy} onClick={share}>
          <Icon name="share" size={18} /> {say("分享邀请", "Share invitation")}
        </button>
        <Note>{note}</Note>
        <Group note={say("对方发来申请后，你确认一下就成为好友。", "They send you a request. Accept it, and you’re friends.")}>
          <RowButton icon="copy" chevron={false} label={say("复制邀请码", "Copy code")} onClick={copy} />
          <RowButton icon="x" chevron={false} danger label={say("撤销邀请码", "Revoke code")} onClick={expire} />
        </Group>
      </> : (
        <div className="code-none">
          <Scene kind="friends" />
          <h3>{say("把邀请发给认识的人", "Invite someone you know")}</h3>
          <p>{say("对方打开链接或扫码后，会向你发来申请。你确认后，就能直接互相约时间。", "They open the link or scan the code and send you a request. Accept it, and you can invite each other directly.")}</p>
          <button type="button" className="btn btn-primary btn-block" disabled={busy} onClick={() => void issue().then(setSharing)}>
            <Icon name="share" size={18} /> {say("分享邀请", "Share invitation")}
          </button>
          <button type="button" className="btn btn-block" disabled={busy} onClick={() => void issue()}>
            <Icon name="qr" size={18} /> {say("显示二维码", "Show QR code")}
          </button>
          <Note>{note}</Note>
        </div>
      )) : <>
        <input ref={field} type="text" className="code-input" value={code} aria-label={say("对方的邀请码", "Their invitation code")}
          placeholder={say("10 位邀请码", "10-character code")} autoCorrect="off" autoCapitalize="characters" autoComplete="off" spellCheck={false} enterKeyHint="done"
          onChange={(e) => {
            const next = readCode(e.target.value);
            setCode(next);
            if (next.length === 10) {
              // The person found takes the keyboard's place.
              e.target.blur();
              lookup(next);
            }
          }} />
        <Note>{looking ? say("正在查找…", "Looking it up…") : note && <span className="error-text">{note}</span>}</Note>
        {peer ? <>
          <Head id={peer.id} name={peer.name} sub={whereabouts(peer.zone)} />
          <button type="button" className="btn btn-primary btn-block" disabled={busy} onClick={request}>{say("发送申请", "Send request")}</button>
        </> : !note && !looking && (
          <p className="ios-footnote">{say("输满 10 位会自动查找，也可以把对方发来的整条链接粘贴进来。", "It’s looked up once all 10 characters are in. You can also paste the whole link they sent.")}</p>
        )}
      </>}
    </Dialog>
  );
}

/** Who wants to connect, and who still has to answer. */
export function Requests({ requests, accept, reject, more, invite, busy, note, onClose }: SheetProps & {
  requests: Overview["requests"];
  accept: (p: Person) => void;
  reject: (p: Person) => void;
  more: (p: Person) => void;
  invite: () => void;
}) {
  const incoming = requests.filter((p) => p.incoming), sent = requests.filter((p) => !p.incoming);
  return (
    <Dialog title={say("好友申请", "Friend requests")} busy={busy} onClose={onClose}>
      <Note>{note}</Note>
      {incoming.length > 0 && <Group>
        {incoming.map((p) => (
          <div key={p.id} className="ask-card">
            <PersonLine person={p} sub={whereabouts(p.zone) || say("申请添加你", "Wants to connect")}>
              <button type="button" className="ask-more" aria-label={say("更多操作：", "More options: ") + p.name} onClick={() => more(p)}><Icon name="more" size={20} /></button>
            </PersonLine>
            <div className="bar-pair">
              <button type="button" className="btn ask-no" disabled={busy} aria-label={say("忽略申请：", "Decline request: ") + p.name} onClick={() => reject(p)}>{say("忽略", "Decline")}</button>
              <button type="button" className="btn btn-primary" disabled={busy} aria-label={say("接受申请：", "Accept request: ") + p.name} onClick={() => { success(); accept(p); }}>{say("接受", "Accept")}</button>
            </div>
          </div>
        ))}
      </Group>}
      {sent.length > 0 && <Group title={say("等对方确认", "Waiting for them")}>
        {sent.map((p) => (
          <PersonLine key={p.id} person={p}>
            <button type="button" className="btn btn-sm" disabled={busy} aria-label={say("撤回申请：", "Withdraw request: ") + p.name} onClick={() => reject(p)}>{say("撤回", "Withdraw")}</button>
          </PersonLine>
        ))}
      </Group>}
      {!requests.length && !note && (
        <div className="code-none">
          <Scene kind="friends" />
          <h3>{say("暂无新申请", "No requests yet")}</h3>
          <p>{say("对方用你的邀请码申请后，会出现在这里。", "Requests made with your code appear here.")}</p>
          <button type="button" className="btn btn-primary btn-block" onClick={invite}>{say("邀请好友", "Invite a friend")}</button>
        </div>
      )}
    </Dialog>
  );
}

/** Someone who is not a friend (yet): only what protects you. */
export function Stranger({ person, remove, report, block, busy, note, onClose }: SheetProps & {
  person: Person;
  /** Takes them out of a group you own. */
  remove?: () => void;
  report: () => void;
  block: () => void;
}) {
  return (
    <Dialog title={person.name} className="face-sheet" busy={busy} onClose={onClose}>
      <Head id={person.id} name={person.name} sub={whereabouts(person.zone)} />
      <Note>{note}</Note>
      <Group>
        {remove && <RowButton icon="userMinus" chevron={false} label={say("移出小组", "Remove from group")} onClick={remove} />}
        <Safety report={report} block={block} />
      </Group>
    </Dialog>
  );
}

/** As many as fit a group next to the person who makes it. */
const ROOM = 19;

export function NewGroup({ contacts, name, setName, chosen, setChosen, create, busy, note, onClose }: SheetProps & {
  contacts: Contact[];
  name: string;
  setName: (name: string) => void;
  chosen: string[];
  setChosen: (ids: string[]) => void;
  create: () => void;
}) {
  const people = contacts.filter((p) => chosen.includes(p.id));
  return (
    <Dialog title={say("建立小组", "New group")} className="group-sheet" busy={busy} onClose={onClose}>
      <div className="group-faces" aria-hidden="true">
        {people.length ? people.slice(0, 5).map((p) => <Avatar key={p.id} person={{ ...p, name: p.alias || p.name }} />)
          : <span className="ms-avatar"><Icon name="users" size={28} /></span>}
        {people.length > 5 && <span className="ms-avatar">+{people.length - 5}</span>}
      </div>
      <input type="text" className="name-input" value={name} maxLength={40} enterKeyHint="done" aria-label={say("小组名称", "Group name")} placeholder={say("小组名称", "Group name")}
        onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
      <Note>{note}</Note>
      {contacts.length > 0 ? (
        <Group title={say("邀请好友", "Invite friends")} note={chosen.length >= ROOM ? say("已选满，小组最多 20 人。", "That’s everyone who fits: a group has up to 20 people.")
          : say("对方同意后才会加入。小组最多 20 人。", "They join once they accept. Up to 20 people.")}>
          {contacts.map((p) => {
            const on = chosen.includes(p.id);
            return (
              <label className="ios-line person-line" key={p.id}>
                <Avatar person={{ ...p, name: p.alias || p.name }} />
                <span className="ios-line-label">{p.alias || p.name}</span>
                <input type="checkbox" checked={on} disabled={!on && chosen.length >= ROOM}
                  onChange={() => { tick(); setChosen(on ? chosen.filter((id) => id !== p.id) : [...chosen, p.id]); }} />
              </label>
            );
          })}
        </Group>
      ) : (
        <Group note={say("小组里的人要先成为好友。也可以先建好小组，之后再邀请。", "People in a group are friends first. You can also make the group now and invite them later.")}>
          <Link className="ios-line" to={ADD_FRIEND}>
            <Icon name="userPlus" size={20} className="ios-line-icon" />
            <span className="ios-line-label">{say("先添加好友", "Add friends first")}</span>
            <Icon name="chevronRight" size={16} className="ios-line-chevron" />
          </Link>
        </Group>
      )}
      <div className="btn-row modal-actions">
        <button type="button" className="btn btn-primary" disabled={busy || !name.trim()} onClick={create}>
          {chosen.length ? say("创建并邀请 " + chosen.length + " 人", "Create and invite " + chosen.length) : say("创建小组", "Create group")}
        </button>
      </div>
    </Dialog>
  );
}

/** A group's people first, then its settings. */
export function Members({ group, uid, friends, addable, mute, open, withdraw, invite, leave, busy, note, onClose }: SheetProps & {
  group: GroupDetail;
  uid: string;
  /** Whether there is anyone to invite at all. */
  friends: boolean;
  /** Friends who are neither in it nor invited. */
  addable: Contact[];
  mute: (on: boolean) => unknown;
  open: (p: GroupDetail["members"][number]) => void;
  withdraw: (id: string) => void;
  invite: (id: string) => void;
  leave: () => void;
}) {
  const owner = group.owner === uid;
  return (
    <Dialog title={say("成员与设置", "Members & settings")} busy={busy} onClose={onClose}>
      <Note>{note}</Note>
      <Group title={say("成员", "Members") + " · " + group.members.length}>
        {group.members.map((p) => {
          const role = [p.id === uid && say("我", "You"), p.id === group.owner && say("组长", "Owner")].filter(Boolean).join(" · ");
          return p.id === uid ? <PersonLine key={p.id} person={p} sub={role} /> : (
            <button type="button" className="ios-line person-line" key={p.id} aria-label={say("管理成员：", "Manage member: ") + p.name} onClick={() => open(p)}>
              <Avatar person={p} />
              <span className="ios-line-label">{p.name}{role && <small>{role}</small>}</span>
              <Icon name="chevronRight" size={16} className="ios-line-chevron" />
            </button>
          );
        })}
        {owner && group.invitations.map((p) => (
          <PersonLine key={p.id} person={p} sub={say("等待加入", "Invited")}>
            <button type="button" className="btn btn-sm" disabled={busy} aria-label={say("撤回邀请：", "Withdraw invitation: ") + p.name} onClick={() => withdraw(p.id)}>{say("撤回", "Withdraw")}</button>
          </PersonLine>
        ))}
      </Group>
      {owner && (
        <Group title={say("邀请好友", "Invite friends")} note={!addable.length && (friends ? say("好友都已在小组里。", "All your friends are already here.") : say("还没有好友可以邀请。", "No friends to invite yet."))}>
          {addable.map((p) => (
            <PersonLine key={p.id} person={{ ...p, name: p.alias || p.name }}>
              <button type="button" className="btn btn-sm" disabled={busy} aria-label={say("邀请 ", "Invite ") + (p.alias || p.name)} onClick={() => invite(p.id)}>{say("邀请", "Invite")}</button>
            </PersonLine>
          ))}
          {!addable.length && (
            <Link className="ios-line" to={ADD_FRIEND}>
              <Icon name="userPlus" size={20} className="ios-line-icon" />
              <span className="ios-line-label">{say("添加好友", "Add friends")}</span>
              <Icon name="chevronRight" size={16} className="ios-line-chevron" />
            </Link>
          )}
        </Group>
      )}
      <Group>
        <Toggle label={say("小组静音", "Mute group")} hint={say("不再推送这个小组的回复", "Stop push notifications for replies here")} checked={!!group.muted} onChange={mute} />
      </Group>
      <Group>
        <RowButton icon={owner ? "trash" : "leave"} chevron={false} danger label={owner ? say("解散小组", "Dissolve group") : say("退出小组", "Leave group")} onClick={leave} />
      </Group>
    </Dialog>
  );
}

/** An empty list: what belongs here, and the one thing to do about it. */
export function Blank({ kind, title, text, children }: { kind: "friends" | "groups" | "notices"; title: string; text?: string; children?: ReactNode }) {
  return (
    <section className="ios-empty">
      <Scene kind={kind} />
      <h2>{title}</h2>
      {text && <p>{text}</p>}
      {children}
    </section>
  );
}

const People = { Friend, AddFriend, Requests, Stranger, NewGroup, Members, Blank };
export default People;
