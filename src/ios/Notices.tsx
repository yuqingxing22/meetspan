import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Avatar } from "../components/Avatar";
import Icon, { type IconName } from "../components/Icon";
import { postponed } from "../components/Inbox";
import { currentUid } from "../firebase";
import { saveSeenReplies } from "../lib/adminStore";
import { success, tick } from "../lib/native";
import { copyOwner, keepPrivate, privateCopy } from "../lib/offlineCopy";
import { usePrefs } from "../lib/prefs";
import { detectTz } from "../lib/slots";
import { reason, say, useSocial } from "../lib/social";
import type { Card } from "../lib/socialTypes";
import { usePollCards } from "../lib/usePollCards";
import { useToast } from "../lib/useToast";
import { ago, buildFeed, mark, names, type Notice } from "./feed";
import { Blank } from "./People";
import { useRefresh } from "./system";
import { useRowMotion } from "./useRowMotion";

const SIGNS: Record<Notice["kind"], IconName> = {
  friend: "userPlus", group: "users", invite: "mail", reply: "check", set: "calendar", cancelled: "x", ready: "sparkles",
};

/** Who it was, with a small sign for what they did. */
function Face({ n }: { n: Notice }) {
  const icon = <Icon name={SIGNS[n.kind]} size={n.who.length ? 12 : 21} strokeWidth={n.who.length ? 2.6 : undefined} />;
  return (
    <span className="feed-face" data-kind={n.kind} data-count={Math.min(n.who.length, 2)} aria-hidden="true">
      {n.who.slice(0, 2).map((p) => <Avatar key={p.id} person={p} />)}
      <i>{icon}</i>
    </span>
  );
}

function Row({ n, now, zone, busy, answer }: { n: Notice; now: number; zone: string; busy: boolean; answer: (n: Notice) => void }) {
  const { ask } = n;
  // A group is named by itself; a poll by who did something to it.
  const who = n.kind === "group" ? "" : names(n.who);
  return (
    <div className="feed-row" data-row={n.key} data-fresh={n.fresh || undefined}>
      <Link className="feed-main" to={n.to} onClick={tick}>
        <Face n={n} />
        <span className="feed-text">
          <span className="feed-line">
            {n.fresh && <span className="sr-only">{say("未读：", "Unread: ")}</span>}
            {who && <b>{who} </b>}{n.text}
          </span>
          {n.title && <strong>{n.title}</strong>}
          {n.detail && <small>{n.detail}</small>}
        </span>
        {ask ? "open" in ask && <span className="feed-go">{ask.open}</span>
          : n.count ? <b className="feed-count" aria-hidden="true">{n.count > 99 ? "99+" : n.count}</b>
          : <time dateTime={new Date(n.at).toISOString()}>{ago(n.at, now, zone)}</time>}
      </Link>
      {ask && !("open" in ask) && (
        <button type="button" className="feed-go" disabled={busy} aria-label={"ack" in ask ? say("收到：", "Got it: ") + n.title : say("加入 ", "Join ") + n.title} onClick={() => answer(n)}>
          {"ack" in ask ? say("收到", "Got it") : say("加入", "Join")}
        </button>
      )}
    </div>
  );
}

/** The app's alerts tab: what to do first, then who replied and what was decided. */
export default function Notices() {
  const { data, uid, run, refresh } = useSocial();
  const polls = usePollCards();
  const zone = usePrefs().tz || detectTz();
  const navigate = useNavigate();
  const { show, node } = useToast();
  const [busy, setBusy] = useState(false);
  const [read, setRead] = useState<ReadonlySet<string>>(() => new Set());
  // Pulling the list down waits until the polls have loaded again.
  const loaded = useRef<() => void>();
  useEffect(() => {
    if (!polls.loading) loaded.current?.();
  }, [polls.loading]);
  useRefresh(() => new Promise<void>((done) => {
    loaded.current = done;
    polls.refresh();
  }));
  const now = Date.now();
  const owner = uid || copyOwner();
  const kept = (c: Card) => {
    const m = privateCopy(c.id, owner);
    return m?.changed === c.changed ? m : undefined;
  };
  // The list only counts replies. Who sent the new ones is in the poll itself.
  const [, fetched] = useState(0);
  const unnamed = (data?.cards ?? []).filter((c) => c.status === "host" && c.changed > c.seen && !kept(c)).slice(0, 5).map((c) => c.id + "." + c.changed).join();
  useEffect(() => {
    if (!uid || !unnamed) return;
    let here = true;
    void (async () => {
      for (const one of unnamed.split(",")) {
        const { meeting } = await run({ op: "detail", id: one.slice(0, one.lastIndexOf(".")) });
        if (!here) return;
        if (meeting) keepPrivate(uid, meeting);
      }
      fetched((n) => n + 1);
    })().catch(() => {});
    return () => void (here = false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, unnamed]);
  const feed = buildFeed({
    data, polls: polls.cards, uid: uid || currentUid() || "", now, zone,
    kept, later: postponed, read: (m) => read.has(m),
  });
  const shown = [...feed.todo, ...feed.days.flatMap((d) => d.items)];
  const box = useRowMotion<HTMLDivElement>(shown.map((n) => n.key).join());

  async function answer(n: Notice) {
    if (!n.ask || "open" in n.ask || busy) return;
    setBusy(true);
    try {
      if ("ack" in n.ask) {
        await run({ op: "reply", id: n.ask.ack.id, revision: n.ask.ack.revision, reply: "ack", selection: [] });
        success();
      } else {
        await run({ op: "groupAccept", id: n.ask.join.id });
        success();
        navigate("/contacts?group=" + n.ask.join.id);
      }
    } catch (e) {
      show(reason(e));
      void refresh();
    } finally {
      setBusy(false);
    }
  }
  async function readAll() {
    tick();
    setRead(new Set([...read, ...shown.filter((n) => n.fresh).map(mark)]));
    for (const c of polls.cards) if (c.fresh && c.participants) saveSeenReplies(c.pollId, c.participants.length);
    try {
      for (const c of data?.cards ?? []) if (c.changed > c.seen) await run({ op: "seen", id: c.id });
    } catch (e) {
      show(reason(e));
    }
  }

  const row = (n: Notice) => <Row key={n.key} n={n} now={now} zone={zone} busy={busy} answer={(x) => void answer(x)} />;
  const clear = feed.fresh > 0 && <button type="button" onClick={() => void readAll()}>{say("全部标为已读", "Mark all as read")}</button>;
  if (!shown.length) return polls.loading
    ? <p role="status" className="ios-footnote">{say("正在同步…", "Syncing…")}</p>
    : <><Blank kind="notices" title={say("还没有新动态", "Nothing new yet")} text={say("有人回复、改期或定了时间，都会出现在这里。", "Replies, changes and confirmed times appear here.")} />{node}</>;
  return (
    <div className="feed" ref={box}>
      {feed.todo.length > 0 && (
        <section className="ios-section feed-todo">
          <header><h2>{say("待处理", "To do")}</h2>{!feed.days.length && clear}</header>
          <div className="ios-rows">{feed.todo.map(row)}</div>
        </section>
      )}
      {feed.days.length > 0 && (
        <div className="feed-news">
          {feed.days.map((d, i) => (
            <section className="ios-section" key={d.label}>
              <header><h2>{d.label}</h2>{!i && clear}</header>
              <div className="ios-rows">{d.items.map(row)}</div>
            </section>
          ))}
        </div>
      )}
      {node}
    </div>
  );
}
