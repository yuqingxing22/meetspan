import { useEffect, useMemo, useReducer, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { DateTime } from "luxon";
import { currentUid } from "../firebase";
import Confetti from "../components/Confetti";
import Dialog from "../components/Dialog";
import Icon from "../components/Icon";
import Toggle from "../components/Toggle";
import { avatarColor, initial } from "../lib/avatar";
import { firstName, loadMyName, saveMyName } from "../lib/adminStore";
import { busyTimes, nextMeeting } from "../lib/busy";
import { getLang } from "../lib/i18n";
import { addToCalendar, inviteLink, reducedMotion, shareLink, success, tap, tick } from "../lib/native";
import { scheduleCopy } from "../lib/offlineCopy";
import { usePrefs } from "../lib/prefs";
import { datesPassed } from "../lib/progress";
import type { TimeWindow } from "../lib/ranges";
import { device } from "../lib/release";
import { detectTz, localRange, tzInfo } from "../lib/slots";
import { say, useSocial } from "../lib/social";
import { byDay, freeTimes, nextHalfHour, startsIn, type TapCard, type TapPoll } from "../lib/tapCard";
import { TapSession, type TapFriends, type TapPlan, type TapState } from "../lib/tapSession";
import { useMySchedule } from "../lib/useMySchedule";
import { usePollCards } from "../lib/usePollCards";
import { useToast } from "../lib/useToast";
import { BottomBar, Group, NavBar, RowButton } from "./kit";
import { whereabouts } from "./People";
import { play, SPRING } from "./spring";
import { place } from "./system";
import { phone, remember, tapStage, type PhoneProblem } from "./tapPhone";

/** The last exchange, for someone who opened a poll from it and comes back. It is never written down. */
let kept: { session: TapSession; at: number; uid: string | null; page: string } | undefined;
const KEEP = 10 * 60_000;

/** A name within a sentence: Chinese text leaves a space beside Latin letters. */
const HAN = /[\u4e00-\u9fff]/, LATIN = /[A-Za-z0-9]/;
const called = (name: string, zh: string, en: string) => say(
  zh.replace(/(.?)\{n\}(.?)/u, (_, a: string, b: string) => a + (HAN.test(a) && LATIN.test(name[0]) ? " " : "") + name + (HAN.test(b) && LATIN.test(name.slice(-1)) ? " " : "") + b),
  en.replace("{n}", () => name));
const range = (w: TimeWindow, tz: string) => localRange(w.startMs, w.endMs, tz);
/** "洛杉矶", "Los Angeles": the city without its region. */
const cityOf = (tz: string) => {
  const parts = tzInfo(tz).city.split(" · ");
  return parts[getLang() === "zh" ? parts.length - 1 : 0];
};
const inCity = (w: TimeWindow, tz: string) => cityOf(tz) + " · " + range(w, tz);
const clock = (ms: number, tz: string) => DateTime.fromMillis(ms, { zone: tz }).toFormat("h:mm a");

/** Two phones, side by side: swap free times and polls, then settle on a time. */
export default function TapScreen() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const wanted = params.get("poll");
  const tz = usePrefs().tz || detectTz();
  const { data, uid: account, run, refresh } = useSocial();
  const { user, uid, schedule, failed } = useMySchedule();
  const { cards, older, more, showMore } = usePollCards();
  // Any confirmed meeting takes up time, not only those the home page has room for.
  useEffect(() => { if (more && cards.length < 60) showMore(); }, [more, cards.length]);
  const known = useMemo(() => {
    const shown = new Set(cards.map((c) => c.pollId));
    return [...cards, ...older.filter((p) => !shown.has(p.pollId)).map((p) => ({ pollId: p.pollId, title: p.title, meta: p.meta, participants: undefined }))];
  }, [cards, older]);
  const { show, node } = useToast();

  // ---- What this phone hands over ----
  const [typed, setTyped] = useState<string>();
  const name = (typed ?? (data?.me?.name || loadMyName() || (user && !user.isAnonymous ? firstName(user.displayName) : ""))).trim();
  const [share, setShare] = useState(true);
  const [picked, setPicked] = useState<string[]>(wanted ? [wanted] : []);
  const [choosing, setChoosing] = useState(false);
  const week = schedule ?? (uid && (failed || schedule === undefined) ? scheduleCopy(uid) : undefined);
  const hasWeek = !!week?.blocks.length;
  const polls = useMemo(() => known.flatMap((c): TapPoll[] => {
    if (!c.meta) return [];
    // The one this screen was opened for is handed over even when it is all over.
    const asked = c.pollId === wanted;
    const at = nextMeeting(c) ?? (asked ? nextMeeting(c, 0) : undefined);
    if (!at && !asked && (c.meta.finalized || c.meta.status !== "open" || datesPassed(c.meta))) return [];
    return [{ id: c.pollId, title: c.title, at: at && { ...at, ...(c.meta.dateMode === "weekly" ? { weekly: true } : {}) } }];
  }), [known, wanted]);
  const giving = useRef<() => TapCard>(() => ({ name: "", zone: tz, polls: [] }));
  giving.current = () => ({
    name, zone: tz, account: account && data?.me ? account : undefined,
    free: share && week && hasWeek ? freeTimes(week, busyTimes(known, data?.cards ?? [], uid)) : undefined,
    polls: polls.filter((p) => picked.includes(p.id)),
  });

  // ---- The conversation ----
  const friends = useRef<TapFriends>();
  friends.current = account && data?.me ? {
    code: async () => {
      const live = data.code;
      if (live && live.expires > Date.now() + 60_000) return live.code;
      await run({ op: "issue" });
      const { overview } = await run({ op: "overview" });
      if (!overview?.code) throw new Error("code");
      return overview.code.code;
    },
    // On a second try the first request may still be there, which is all that is needed.
    request: async (code) => void await run({ op: "request", code }).catch((e) => { if (e?.message !== "pending") throw e; }),
    accept: async (peer) => { await run({ op: "accept", peer }); },
  } : undefined;
  const page = useLocation().key;
  const [session] = useState(() => {
    // Opened with a poll to hand over, it starts anew, unless this is the way back to that same page.
    if (kept && kept.uid === currentUid() && Date.now() - kept.at < KEEP && (!wanted || kept.page === page)) return kept.session;
    return new TapSession(
      { send: (peer, text) => void phone.send({ peer, text }).catch(() => {}), keep: (peer) => void phone.keep({ peer }).catch(() => {}) },
      () => giving.current(),
      undefined,
      (what) => what === "done" || what === "plan" ? success() : tap(),
    );
  });
  // A kept session still holds on to the screen that made it.
  useEffect(() => session.use(() => giving.current(), {
    code: () => friends.current ? friends.current.code() : Promise.reject(new Error("login")),
    request: (code) => friends.current ? friends.current.request(code) : Promise.reject(new Error("login")),
    accept: (peer) => friends.current ? friends.current.accept(peer) : Promise.reject(new Error("login")),
  }), [session]);
  const [, draw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => session.subscribe(draw), [session]);
  const s = session.state;
  const done = s.phase === "done";

  const [begun, setBegun] = useState(() => tapStage() !== "");
  const [problem, setProblem] = useState<PhoneProblem>();
  const [visible, setVisible] = useState(!document.hidden);
  const [round, again] = useReducer((n: number) => n + 1, 0);
  // While a name is being typed nobody should see half of it.
  const [typing, setTyping] = useState(false);
  const on = begun && visible && !done && !!name && !typing;
  useEffect(() => {
    const look = () => setVisible(!document.hidden);
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, []);
  useEffect(() => {
    const handles = [
      phone.addListener("join", (e) => session.join(e.peer, e.name, e.measured)),
      phone.addListener("leave", (e) => session.leave(e.peer)),
      phone.addListener("met", (e) => session.met(e.peer)),
      phone.addListener("knocked", (e) => session.knocked(e.peer)),
      phone.addListener("distance", (e) => session.distance(e.peer, e.meters)),
      phone.addListener("message", (e) => session.hear(e.peer, e.text)),
      phone.addListener("problem", ({ what }) => setProblem((before) => what !== "fine" ? what : before === "network" ? undefined : before)),
      phone.addListener("paused", () => session.paused()),
    ];
    return () => handles.forEach((h) => void h.then((x) => x.remove()).catch(() => {}));
  }, [session]);
  const finished = useRef(done);
  finished.current = done;
  useEffect(() => {
    if (!on) return;
    setProblem(undefined);
    phone.start({ name }).catch(() => setProblem("failed"));
    return () => {
      // The line stays once the cards are swapped: a time can still be agreed on.
      if (finished.current) return;
      void phone.stop().catch(() => {});
      session.restart();
    };
  }, [on, name, round, session]);
  useEffect(() => () => {
    void phone.stop().catch(() => {});
    if (session.state.phase === "done") {
      session.paused();
      kept = { session, at: Date.now(), uid: currentUid(), page };
    } else session.restart();
  }, [session]);
  useEffect(() => {
    if (!done) return;
    remember("met");
    place(0);
  }, [done]);
  useEffect(() => { if (s.friend === "yes") void refresh(); }, [s.friend, refresh]);

  const close = () => {
    kept = undefined;
    session.restart();
    navigate("/", { replace: true });
  };
  const restart = () => {
    tap();
    kept = undefined;
    void phone.stop().catch(() => {});
    session.restart();
    place(0);
    again();
  };

  if (done) return <>
    <Result s={s} session={session} tz={tz} friend={!!friends.current && !!s.theirs?.account && s.theirs.account !== account && !data?.contacts.some((c) => c.id === s.theirs!.account)}
      close={close} restart={restart} show={show} />
    {node}
  </>;

  const first = name ? [name, tzInfo(tz).city].join(" · ") : "";
  return (
    <div className="tap-app">
      <NavBar title={say("贴一贴", "Tap phones")} kind="close" back="/" pinned />
      <Stage s={s} name={name} on={on} ask={(id) => { tick(); session.ask(id); }} cancel={() => session.cancel()} begun={begun} />
      {problem && problem !== "crowded" && <Problem what={problem} retry={again} />}
      {problem === "crowded" && !s.miss && <p className="tap-note" role="status">{say("好几台手机同时碰到了，点一下对方的名字。", "Several phones knocked at once. Tap the right name.")}</p>}
      <Group title={say("你会传给对方", "What you share")} note={(giving.current().account ? say("还有时区，以及用来加好友的账号编号。", "Your time zone goes along, and your account ID for adding friends. ") : say("还有时区。", "Your time zone goes along. "))
        + say("只在两台手机之间加密传送，不经过服务器，也不会保存。", "Sent straight to the other phone, encrypted. It never reaches a server and isn’t kept.")}>
        <label className="ios-line field-line">
          <span className="ios-line-label">{say("名字", "Name")}</span>
          <input type="text" maxLength={40} enterKeyHint="done" value={typed ?? name} placeholder={say("对方会看到", "Shown to them")}
            aria-describedby={first ? undefined : "tap-name"}
            onFocus={() => setTyping(true)}
            onChange={(e) => setTyped(e.target.value)}
            onBlur={() => { setTyping(false); if (name) saveMyName(name); }}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
        </label>
        {hasWeek || schedule === undefined && !failed ? (
          <Toggle label={say("空闲时间", "Free times")} hint={say("未来两周，只说有空，不说在忙什么", "For two weeks. Only when you’re free, not what you’re doing")}
            checked={share && hasWeek} disabled={!hasWeek} onChange={(v) => { tick(); setShare(v); }} />
        ) : (
          <Link className="ios-line" to="/settings?tab=schedule" onClick={tick}>
            <span className="ios-line-label">{say("空闲时间", "Free times")}<small>{say("先设置常用时间，才能找出你们都有空的时候", "Set your usual times to see when you’re both free")}</small></span>
            <span className="ios-line-value tap-link">{say("去设置", "Set up")}</span>
            <Icon name="chevronRight" size={16} className="ios-line-chevron" />
          </Link>
        )}
        {(polls.length > 0 || picked.length > 0) && (
          <RowButton label={say("投票", "Polls")} onClick={() => setChoosing(true)}
            value={giving.current().polls.length === 1 ? giving.current().polls[0].title || say("1 个", "1") : giving.current().polls.length ? giving.current().polls.length + say(" 个", "") : say("不传", "None")} />
        )}
      </Group>
      {begun && giving.current().polls.length === 1 && (
        <Group note={say("分享面板里的“隔空投送”可以直接发给旁边的人，微信、信息也可以。", "AirDrop in the share sheet reaches people nearby. Messages and other apps work too.")}>
          <RowButton icon="share" chevron={false} label={say("对方没装几时见？发链接", "They don’t have MeetSpan? Send a link")} onClick={() => {
            const [p] = giving.current().polls;
            tap();
            void shareLink({ title: p.title, text: p.at ? "" : say("选一下你有空的时间，不用注册。", "Choose the times you’re free. No sign-up needed."), url: inviteLink(p.id) });
          }} />
        </Group>
      )}
      {!begun && (
        <BottomBar note={<span>{say("iPhone 会询问“本地网络”和“附近互动”，都请允许", "iPhone asks about your local network and nearby devices. Allow both")}</span>}>
          <button type="button" className="btn btn-primary" disabled={!name} onClick={() => { tap(); remember("asked"); setBegun(true); }}>{say("开始", "Start")}</button>
        </BottomBar>
      )}
      {s.phase === "asked" && s.peer && (
        <Dialog title={called(s.peer.name, "和{n}互传？", "Swap with {n}?")} alert className="modal-narrow" onClose={() => session.answer(false)}>
          <p className="modal-text">{gives(giving.current())}</p>
          <div className="btn-row modal-actions">
            <button type="button" className="btn btn-ghost" onClick={() => session.answer(false)}>{say("不了", "Not now")}</button>
            <button type="button" className="btn btn-primary" onClick={() => session.answer(true)}>{say("互传", "Swap")}</button>
          </div>
        </Dialog>
      )}
      {choosing && (
        <Dialog title={say("传哪些投票", "Polls to share")} onClose={() => setChoosing(false)}>
          <Group note={say("对方会得到邀请链接，可以打开查看和填写。", "They get the invite link, to look at it and answer.")}>
            {polls.map((p) => (
              <label className="ios-line person-line" key={p.id}>
                <span className="ios-line-label">{p.title || say("未命名投票", "Untitled poll")}<small>{p.at ? range(p.at, tz) : say("正在收集时间", "Collecting times")}</small></span>
                <input type="checkbox" checked={picked.includes(p.id)} disabled={!picked.includes(p.id) && picked.length >= 10}
                  onChange={() => { tick(); setPicked(picked.includes(p.id) ? picked.filter((x) => x !== p.id) : [...picked, p.id]); }} />
              </label>
            ))}
          </Group>
          <div className="btn-row modal-actions">
            <button type="button" className="btn btn-primary" onClick={() => setChoosing(false)}>{say("完成", "Done")}</button>
          </div>
        </Dialog>
      )}
      {node}
    </div>
  );
}

/** You are the app's own color; the other person gets a clearly different one, so the two stay apart. */
const color = (id?: string) => {
  if (id === undefined) return "var(--accent-base)";
  const own = avatarColor(id);
  return ["#4F46E5", "#1D4ED8", "#7C3AED"].includes(own) ? "#B45309" : own;
};
function Face({ name, id }: { name: string; id?: string }) {
  return <span className="ms-avatar" aria-hidden="true" style={{ backgroundColor: color(id) }}>{initial(name)}</span>;
}

/** Said before someone agrees: exactly what leaves this phone. */
function gives(c: TapCard): string {
  const parts = [say("名字", "name"), say("时区", "time zone"), c.account && say("用来加好友的账号编号", "account ID for adding friends"), c.free && say("未来两周的空闲时间", "free times for two weeks"),
    c.polls.length > 0 && say(c.polls.length + " 个投票的链接", c.polls.length === 1 ? "a link to one poll" : "links to " + c.polls.length + " polls")].filter(Boolean) as string[];
  return say("对方会收到你的" + parts.join("、") + "。", "They get your " + parts.join(", ").replace(/, ([^,]*)$/, " and $1") + ".");
}

function Problem({ what, retry }: { what: PhoneProblem; retry: () => void }) {
  const [title, text] = what === "network" ? [say("没有“本地网络”权限", "Local Network is off"), say("打开后才能找到旁边的手机。", "Turn it on to find the phone next to you.")]
    : what === "nearby" ? [say("没有“附近互动”权限", "Nearby Interaction is off"), say("仍然可以轻碰手机，或点对方的名字。", "You can still knock the phones together, or tap a name.")]
    : [say("暂时无法开始", "Can’t start right now"), say("请确认 Wi-Fi 和蓝牙已打开。", "Check that Wi-Fi and Bluetooth are on.")];
  return (
    <div className="offline-note tap-problem" role="alert">
      <span><b>{title}</b>{text}</span>
      <button type="button" onClick={() => { tick(); if (what === "failed") retry(); else void device.openSettings().catch(() => {}); }}>{what === "failed" ? say("重试", "Retry") : say("设置", "Settings")}</button>
    </div>
  );
}

/** The two phones on the screen move as the real ones do. */
function Stage({ s, name, on, begun, ask, cancel }: { s: TapState; name: string; on: boolean; begun: boolean; ask: (id: string) => void; cancel: () => void }) {
  const nearest = [...s.peers].sort((a, b) => (a.meters ?? 9) - (b.meters ?? 9))[0];
  const other = s.peer ?? nearest;
  const together = s.phase === "swapping";
  const near = together ? 1 : other?.meters === undefined ? 0 : Math.max(0, Math.min(1, (1.3 - other.meters) / 1.15));
  // The closer, the more often it ticks.
  const step = Math.floor(near * 5);
  const before = useRef(0);
  useEffect(() => {
    if (step > before.current && !together) tick();
    before.current = step;
  }, [step, together]);
  // Nobody yet: say what usually helps.
  const [long, setLong] = useState(false);
  const alone = on && !s.peers.length;
  useEffect(() => {
    setLong(false);
    if (!alone) return;
    const timer = setTimeout(() => setLong(true), 12_000);
    return () => clearTimeout(timer);
  }, [alone]);

  const who = other?.name ?? "";
  const [title, text] = s.phase === "swapping" ? [called(who, "正在和{n}互传…", "Swapping with {n}…"), ""]
    : s.phase === "asking" ? [called(who, "等{n}同意…", "Waiting for {n}…"), say("对方的手机上会出现询问", "They’re being asked on their phone")]
    : s.miss ? [s.miss.why === "declined" ? called(s.miss.name, "{n}这次没有互传", "{n} said not now")
        : s.miss.why === "left" ? called(s.miss.name, "和{n}的连接断开了", "Lost {n}") : say("没有传成", "That didn’t work"),
        say("再贴近一次，或点对方的名字", "Bring the phones together again, or tap the name")]
    : !begun ? [say("贴一下，互传空闲时间", "Tap phones, swap free times"), say("两台 iPhone 靠在一起，马上看到你们都有空的时间。不用网络，也不用加好友。", "Hold two iPhones together and see at once when you’re both free. No internet or account needed.")]
    : !name ? [say("先写上名字", "Add your name first"), say("对方要知道是谁传来的", "So they know who it’s from")]
    : !other ? [say("把两台 iPhone 贴近", "Hold the two iPhones together"), long
        ? say("没找到？两台手机都要打开 Wi-Fi 和蓝牙（不用连上网络），并停在“贴一贴”这一页。", "Nobody there? Both phones need Wi-Fi and Bluetooth on (not connected to anything), and this screen open.")
        : say("对方也要打开“贴一贴”", "They need this screen open too")]
    : s.peers.length > 1 && !s.peers.some((p) => p.measured) ? [say("附近有 " + s.peers.length + " 个人", s.peers.length + " people nearby"), say("轻碰一下手机，或点对方的名字", "Knock the phones together, or tap a name")]
    : near > .55 ? [say("再近一点", "A little closer"), ""]
    : [called(who, "找到{n}了", "Found {n}"), other.measured ? say("背面相对，靠近到一掌以内", "Back to back, within a hand’s width") : say("轻碰一下手机，或点对方的名字", "Knock the phones together, or tap the name")];
  return (
    <section className="tap-stage" data-phase={s.phase} data-on={on || undefined} data-found={!!other || undefined} style={{ "--near": near } as CSSProperties}>
      <div className="tap-scene" aria-hidden="true">
        <i /><i /><i />
        <Phone mine name={name} id={name} />
        <Phone name={who} id={other?.id ?? ""} />
        <b className="tap-spark" />
      </div>
      <div role="status" aria-live="polite">
        <h1>{title}</h1>
        {text && <p>{text}</p>}
      </div>
      {s.phase === "asking" ? <button type="button" className="btn btn-sm" onClick={cancel}>{say("取消", "Cancel")}</button>
        : s.phase === "waiting" && s.peers.length > 0 && (
          <div className="tap-people" role="group" aria-label={say("附近的人", "People nearby")}>
            {s.peers.map((p) => (
              <button type="button" key={p.id} onClick={() => ask(p.id)} aria-label={called(p.name, "和{n}互传", "Swap with {n}")}>
                <Face {...p} /><span>{p.name}</span>
              </button>
            ))}
          </div>
        )}
    </section>
  );
}

function Phone({ mine, name, id }: { mine?: boolean; name: string; id: string }) {
  return (
    <span className="tap-phone" data-mine={mine || undefined} data-ghost={!name || undefined}>
      <em style={name ? { backgroundColor: color(mine ? undefined : id) } : undefined}>{name && initial(name)}</em>
      <span className="tap-week">{Array.from({ length: 15 }, (_, i) => <u key={i} data-on={(mine ? [1, 2, 5, 7, 8, 11, 13] : [0, 2, 4, 7, 8, 10, 14]).includes(i) || undefined} />)}</span>
    </span>
  );
}

/** What came out of it: when both are free first, then everything else that arrived. */
function Result({ s, session, tz, friend, close, restart, show }: {
  s: TapState; session: TapSession; tz: string; friend: boolean; close: () => void; restart: () => void; show: (m: string) => void;
}) {
  const theirs = s.theirs!, name = theirs.name;
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const shared = session.shared(now);
  // Without this phone's own times, theirs are still worth seeing.
  const windows = shared?.length ? shared : theirs.free?.filter((w) => w.endMs > nextHalfHour(now))
    .map((w) => ({ ...w, startMs: Math.max(w.startMs, nextHalfHour(now)) })) ?? [];
  const days = byDay(windows, tz);
  const [all, setAll] = useState(false);
  const [chosen, setChosen] = useState<TimeWindow>();
  const head = useRef<HTMLElement>(null);
  // What was just agreed stands at the top.
  const agreed = useRef(s.plans.length);
  useEffect(() => {
    if (s.plans.length > agreed.current) window.scrollTo({ top: 0, behavior: reducedMotion() ? "auto" : "smooth" });
    agreed.current = s.plans.length;
  }, [s.plans.length]);
  // Arrives once, when the cards have just been swapped.
  const fresh = useRef(s.linked);
  useEffect(() => {
    if (!fresh.current) return;
    for (const [n, el] of [...head.current?.parentElement?.querySelectorAll(":scope > :not(.ios-nav, .ios-nav-mark)") ?? []].entries())
      play(el, [{ opacity: 0, transform: "translateY(26px)" }, { opacity: 1, transform: "none" }], { duration: 520, delay: 120 + n * 70, easing: SPRING, fill: "backwards" });
  }, []);
  const theirZone = DateTime.fromMillis(now, { zone: theirs.zone }).offset !== DateTime.fromMillis(now, { zone: tz }).offset ? theirs.zone : undefined;
  const why = shared?.length ? undefined
    : shared ? called(name, "未来两周没有重合的时间。下面是{n}有空的时候。", "No overlap in the next two weeks. These are the times {n} is free.")
    : theirs.free ? called(name, "你没有传空闲时间，所以这里只有{n}的。", "You didn’t share your free times, so these are only {n}’s.") : undefined;
  return (
    <div className="tap-app tap-result">
      <NavBar title={name} kind="close" onBack={close} />
      <header className="tap-pair" ref={head}>
        {fresh.current && <Confetti />}
        <span aria-hidden="true"><Face name={s.mine?.name ?? ""} /><Face id={s.peer?.id ?? ""} name={name} /></span>
        <h1 className="page-title">{called(name, "和{n}传好了", "You and {n}")}</h1>
        {theirZone && <p className="page-sub">{whereabouts(theirs.zone)}</p>}
      </header>
      {s.plans.map((p) => <Plan key={p.id} plan={p} name={name} tz={tz} zone={theirZone} show={show} />)}
      {s.unsure && (
        <div className="offline-note tap-problem" role="alert">
          <span><b>{say("还不确定约好了没有", "Not sure it’s set")}</b>{range(s.unsure, tz)}{say("：", ". ")}{called(name, "没有收到{n}手机的确认，当面问一下。", "{n}’s phone didn’t confirm. Ask in person.")}</span>
        </div>
      )}
      {theirs.polls.length > 0 && (
        <Group title={called(name, "{n}传来的投票", "Polls from {n}")}>
          {theirs.polls.map((p) => (
            <Link className="ios-line" key={p.id} to={"/p/" + p.id} onClick={tick}>
              <Icon name={p.at ? "calendar" : "clock"} size={20} className="ios-line-icon" />
              <span className="ios-line-label">{p.title || say("未命名投票", "Untitled poll")}<small>{p.at ? range(p.at, tz) + (p.at.weekly ? say(" · 每周", " · weekly") : "") : say("填写你有空的时间", "Add the times you’re free")}</small></span>
              <Icon name="chevronRight" size={16} className="ios-line-chevron" />
            </Link>
          ))}
        </Group>
      )}
      {windows.length > 0 ? (
        <section className="ios-section tap-times">
          <h2>{shared?.length ? say("你们都有空", "You’re both free") : called(name, "{n}有空", "When {n} is free")}</h2>
          <p className="ios-footnote" role="status">{why && <>{why}<br /></>}{s.refused ? called(name, "{n}说这个时间不行，换一个试试。", "{n} can’t make that one. Try another.")
            : s.linked ? called(name, "点一个时间，{n}同意后就约好了。", "Tap a time. Once {n} agrees, it’s set.")
            : say("连接已断开。想约时间，再贴一次就行。", "You’re no longer connected. Tap phones again to agree on a time.")}</p>
          <div className="ios-rows">
            {(all ? days : days.slice(0, 5)).map((d) => (
              <div className="tap-day" key={d.day}>
                <DayName iso={d.day} tz={tz} />
                <div>
                  {d.windows.map((w) => (
                    <button type="button" key={w.startMs} disabled={!s.linked || !!s.sent} onClick={() => { tick(); setChosen(w); }}
                      aria-label={range(w, tz)}>{clock(w.startMs, tz)} – {clock(w.endMs, tz)}</button>
                  ))}
                </div>
              </div>
            ))}
            {!all && days.length > 5 && <RowButton chevron={false} label={say("再看 " + (days.length - 5) + " 天", "Show " + (days.length - 5) + " more days")} onClick={() => { tick(); setAll(true); }} />}
          </div>
        </section>
      ) : !s.plans.length && (
        <section className="tap-none">
          {s.mine?.free?.length && s.linked ? <>
            <h2>{called(name, "{n}可以挑一个时间", "{n} can pick a time")}</h2>
            <p>{called(name, "{n}没有传空闲时间，但能看到你的，可以直接选一个发给你。", "{n} didn’t share free times, but sees yours and can suggest one of them.")}</p>
          </> : <>
            <h2>{say("还看不到共同的空闲时间", "No free times to compare")}</h2>
            <p>{called(name, "{n}没有传空闲时间。双方都设置“常用时间”后再贴一次，就能看到。", "{n} didn’t share any. Once you both set your usual times, tap phones again.")}</p>
          </>}
        </section>
      )}
      {s.sent && (
        <div className="tap-sent" role="status">
          <span className="spinner" aria-hidden="true" />
          <span>{called(name, "等{n}同意", "Waiting for {n}")}<small>{range(s.sent, tz)}</small></span>
          <button type="button" className="btn btn-sm" onClick={() => { tick(); session.withdraw(); }}>{say("撤回", "Cancel")}</button>
        </div>
      )}
      {(friend || s.friend === "yes") && <Friend s={s} name={name} add={() => { tap(); session.befriend(); }} />}
      <BottomBar>
        <div className="bar-pair">
          <button type="button" className="btn" onClick={restart}><Icon name="tap" size={19} /> {say("再贴一位", "Tap another")}</button>
          <button type="button" className="btn btn-primary" onClick={() => { tap(); close(); }}>{say("完成", "Done")}</button>
        </div>
      </BottomBar>
      {chosen && !s.asks && <Propose window={chosen} name={name} tz={tz} zone={theirZone} now={now} onClose={() => setChosen(undefined)}
        send={(start, minutes, title) => { tap(); setChosen(undefined); session.propose(start, minutes, title); }} />}
      {s.asks && (
        <Dialog title={called(name, "{n}想约你", "{n} suggests a time")} alert className="modal-narrow tap-ask" onClose={() => session.reply(false)}>
          <strong>{range(s.asks, tz)}</strong>
          <p className="modal-text">{[s.asks.title, theirZone && inCity(s.asks, theirZone)].filter(Boolean).map((x) => <span key={String(x)}>{x}</span>)}</p>
          <div className="btn-row modal-actions">
            <button type="button" className="btn btn-ghost" onClick={() => session.reply(false)}>{say("不行", "Can’t")}</button>
            <button type="button" className="btn btn-primary" onClick={() => session.reply(true)}>{say("好", "Yes")}</button>
          </div>
        </Dialog>
      )}
      {s.friend === "asked" && !s.asks && (
        <Dialog title={called(name, "{n}想加你为好友", "{n} wants to be friends")} alert className="modal-narrow" onClose={() => session.welcome(false)}>
          <p className="modal-text">{say("成为好友后，可以直接互相约时间。", "Friends can invite each other directly.")}</p>
          <div className="btn-row modal-actions">
            <button type="button" className="btn btn-ghost" onClick={() => session.welcome(false)}>{say("不了", "Not now")}</button>
            <button type="button" className="btn btn-primary" onClick={() => session.welcome(true)}>{say("同意", "Accept")}</button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

function DayName({ iso, tz }: { iso: string; tz: string }) {
  const day = DateTime.fromISO(iso, { zone: tz }), today = DateTime.now().setZone(tz).startOf("day");
  const away = Math.round(day.diff(today, "days").days);
  return <h3>{away === 0 ? say("今天", "Today") : away === 1 ? say("明天", "Tomorrow") : day.toFormat("ccc")}<small>{day.toFormat(getLang() === "zh" ? "M月d日" : "LLL d")}</small></h3>;
}

/** Agreed on both phones. */
function Plan({ plan, name, tz, zone, show }: { plan: TapPlan; name: string; tz: string; zone?: string; show: (m: string) => void }) {
  const [added, setAdded] = useState(false);
  const title = plan.title || called(name, "和{n}见面", "Meet {n}");
  return (
    <section className="poll-set tap-plan">
      <Confetti />
      <small>{say("约好了", "It’s set")}</small>
      <strong>{range(plan, tz)}</strong>
      <span>{[title, zone && inCity(plan, zone)].filter(Boolean).map((x) => <span key={String(x)}>{x}</span>)}</span>
      <button type="button" className="btn" disabled={added} onClick={async () => {
        tap();
        try {
          if (await addToCalendar([{ title, startMs: plan.startMs, endMs: plan.endMs }])) setAdded(true);
        } catch { show(say("没能打开日历，请检查日历权限。", "Couldn’t open the calendar. Check its permission.")); }
      }}><Icon name={added ? "check" : "calendar"} size={18} /> {added ? say("已加入日历", "Added to calendar") : say("添加到日历", "Add to calendar")}</button>
    </section>
  );
}

const LENGTHS = [30, 60, 90, 120];
function Propose({ window: w, name, tz, zone, now, send, onClose }: {
  window: TimeWindow; name: string; tz: string; zone?: string; now: number; send: (start: number, minutes: number, title: string) => void; onClose: () => void;
}) {
  const fits = LENGTHS.filter((m) => startsIn(w, m).length);
  const [minutes, setMinutes] = useState(fits.includes(60) ? 60 : fits[fits.length - 1] ?? 30);
  const starts = startsIn(w, minutes).filter((at) => at > now);
  const [start, setStart] = useState<number>();
  const at = start !== undefined && starts.includes(start) ? start : starts[0];
  const [title, setTitle] = useState("");
  const usual = called(name, "和{n}见面", "Meet {n}");
  const plan = { startMs: at, endMs: at + minutes * 60_000 };
  const pick = (on: boolean, go: () => void, label: ReactNode, key: number) =>
    <button type="button" key={key} aria-pressed={on} onClick={() => { tick(); go(); }}>{label}</button>;
  return (
    <Dialog title={called(name, "约{n}", "Ask {n}")} className="tap-propose" onClose={onClose}>
      {at !== undefined && <div className="tap-when" role="status"><strong>{range(plan, tz)}</strong>{zone && <small>{inCity(plan, zone)}</small>}</div>}
      <h3>{say("多久", "How long")}</h3>
      <div className="flow-chips" role="group" aria-label={say("会面时长", "Length")}>{fits.map((m) => pick(m === minutes, () => setMinutes(m), m < 60 ? m + say(" 分钟", " min") : m / 60 + say(" 小时", " h"), m))}</div>
      <h3>{say("几点开始", "Starts at")}</h3>
      <div className="flow-chips tap-starts" role="group" aria-label={say("开始时间", "Start time")}>{starts.map((x) => pick(x === at, () => setStart(x), clock(x, tz), x))}</div>
      <Group>
        <label className="ios-line field-line">
          <span className="ios-line-label">{say("名称", "Title")}</span>
          <input type="text" maxLength={80} enterKeyHint="done" value={title} placeholder={usual} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
        </label>
      </Group>
      <div className="btn-row modal-actions">
        <button type="button" className="btn btn-primary" disabled={at === undefined} onClick={() => send(at, minutes, title.trim())}>{called(name, "问{n}行不行", "Ask {n}")}</button>
      </div>
    </Dialog>
  );
}

function Friend({ s, name, add }: { s: TapState; name: string; add: () => void }) {
  const text = { no: "", failed: say("没有加上，请检查网络后再试。", "That didn’t work. Check your connection and try again."), asking: called(name, "等{n}同意…", "Waiting for {n}…"),
    asked: "", adding: say("正在添加…", "Adding…"), yes: say("以后不用贴手机，也能直接约时间。", "From now on you can invite each other from anywhere.") }[s.friend];
  return (
    <Group note={text && <span role="status">{text}</span>}>
      {s.friend === "yes" ? (
        <div className="ios-line"><Icon name="userCheck" size={20} className="ios-line-icon" /><span className="ios-line-label">{called(name, "你和{n}已是好友", "You and {n} are friends")}</span></div>
      ) : (
        <button type="button" className="ios-line" disabled={!s.linked || !["no", "failed"].includes(s.friend)} onClick={add}>
          <Icon name="userPlus" size={20} className="ios-line-icon" /><span className="ios-line-label">{called(name, "加{n}为好友", "Add {n} as a friend")}</span>
        </button>
      )}
    </Group>
  );
}
